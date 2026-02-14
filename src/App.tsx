import { useMemo, useRef, useState } from 'react'
import { ChatInput } from './components/ChatInput'
import { ChatContainer, type ChatMessageData, type MessagePart } from './components/chat'
import { useEffect } from 'react'

const SESSION_KEY = 'gwen_session_id'

function getSessionId(): string {
  const existing = localStorage.getItem(SESSION_KEY)
  if (existing) {
    return existing
  }
  const created = crypto.randomUUID()
  localStorage.setItem(SESSION_KEY, created)
  return created
}

function App() {
  const sessionIdRef = useRef<string>('')
  const [messages, setMessages] = useState<ChatMessageData[]>([])
  const [isStreaming, setIsStreaming] = useState(false)

  const isEmpty = messages.length === 0
  const title = useMemo(() => (isEmpty ? 'GWEN' : 'GWEN Chat'), [isEmpty])

  useEffect(() => {
    if (!sessionIdRef.current) {
      sessionIdRef.current = getSessionId()
    }
  }, [])

  const appendEvent = (text: string): void => {
    console.log(`[GWEN] ${text}`)
  }

  const beginAssistantTurn = (): void => {
    setMessages((prev) => [...prev, { id: crypto.randomUUID(), role: 'assistant', parts: [] }])
  }

  const addAssistantPart = (part: MessagePart): void => {
    setMessages((prev) => {
      const copy = [...prev]
      const last = copy[copy.length - 1]

      if (last && last.role === 'assistant') {
        const parts = [...(last.parts || [])]
        parts.push(part)
        copy[copy.length - 1] = { ...last, parts }
        return copy
      }

      copy.push({
        id: crypto.randomUUID(),
        role: 'assistant',
        parts: [part],
      })
      return copy
    })
  }

  const handleNewSession = (): void => {
    const nextSessionId = crypto.randomUUID()
    localStorage.setItem(SESSION_KEY, nextSessionId)
    sessionIdRef.current = nextSessionId
    setMessages([])
    console.log(`[GWEN] New session: ${nextSessionId}`)
  }

  const updateAssistantStream = (delta: string, author: string): void => {
    setMessages((prev) => {
      const copy = [...prev]
      const last = copy[copy.length - 1]
      if (last && last.role === 'assistant' && (last.author === author || (!last.author && (last.parts?.length ?? 0) === 0))) {
        const parts = [...(last.parts || [])]
        const lastPartIndex = parts.length - 1
        const lastPart = parts[lastPartIndex]

        if (lastPart && lastPart.type === 'text') {
          parts[lastPartIndex] = {
            ...lastPart,
            content: (lastPart.content || '') + delta,
          }
        } else {
          parts.push({ type: 'text', content: delta })
        }

        copy[copy.length - 1] = {
          ...last,
          author,
          parts,
        }
        return copy
      }
      copy.push({
        id: crypto.randomUUID(),
        role: 'assistant',
        author,
        parts: [{ type: 'text', content: delta }],
      })
      return copy
    })
  }

  const finalizeAssistantTurn = (): void => {
    setMessages((prev) => {
      const copy = [...prev]
      const last = copy[copy.length - 1]
      if (!last || last.role !== 'assistant') {
        return prev
      }
      if ((last.parts?.length ?? 0) > 0) {
        return prev
      }
      copy.pop()
      return copy
    })
  }

  const handleSend = async (content: string): Promise<void> => {
    if (!content.trim() || isStreaming) {
      return
    }

    setIsStreaming(true)
    setMessages((prev) => [...prev, { id: crypto.randomUUID(), role: 'user', content }])
    beginAssistantTurn()

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: sessionIdRef.current,
          message: content,
        }),
      })

      if (!response.ok || !response.body) {
        throw new Error(`Request failed (${response.status})`)
      }

      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''

      while (true) {
        const { value, done } = await reader.read()
        if (done) {
          break
        }

        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() ?? ''

        for (const line of lines) {
          const trimmed = line.trim()
          if (!trimmed) {
            continue
          }

          const payload = JSON.parse(trimmed) as Record<string, unknown>
          const type = String(payload.type ?? '')

          if (type === 'text-delta') {
            updateAssistantStream(String(payload.text ?? ''), String(payload.author ?? 'main_agent'))
            continue
          }

          if (type === 'tool-use') {
            const toolName = String(payload.name ?? 'tool')
            const author = String(payload.author ?? 'main_agent')
            setMessages((prev) => {
              const copy = [...prev]
              const last = copy[copy.length - 1]
              if (!(last && last.role === 'assistant' && (last.author === author || (!last.author && (last.parts?.length ?? 0) === 0)))) {
                copy.push({ id: crypto.randomUUID(), role: 'assistant', author, parts: [] })
              }
              return copy
            })
            addAssistantPart({
              type: 'tool_call',
              toolUseId: String(payload.toolUseId ?? crypto.randomUUID()),
              name: toolName,
            })
            continue
          }

          if (type === 'tool-result') {
            const toolName = String(payload.name ?? 'tool')
            const status = String(payload.status ?? '')
            const resultText = String(payload.text ?? '')
            const author = String(payload.author ?? 'main_agent')
            setMessages((prev) => {
              const copy = [...prev]
              const last = copy[copy.length - 1]
              if (!(last && last.role === 'assistant' && (last.author === author || (!last.author && (last.parts?.length ?? 0) === 0)))) {
                copy.push({ id: crypto.randomUUID(), role: 'assistant', author, parts: [] })
              }
              return copy
            })

            addAssistantPart({
              type: 'tool_result',
              toolUseId: String(payload.toolUseId ?? crypto.randomUUID()),
              name: toolName,
              status: status === 'success' ? 'success' : 'error',
              text: resultText,
            })
            continue
          }

          if (type === 'transfer') {
            const from = String(payload.from ?? '?')
            const to = String(payload.to ?? '?')
            addAssistantPart({
              type: 'transfer',
              from,
              to,
            })
            continue
          }

          if (type === 'error') {
            const text = `Error: ${String(payload.message ?? 'unknown error')}`
            appendEvent(text)
            setMessages((prev) => [...prev, { id: crypto.randomUUID(), role: 'system', content: text }])
            continue
          }

          if (type === 'done') {
            finalizeAssistantTurn()
            continue
          }
        }
      }
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error)
      appendEvent(`Error: ${text}`)
      setMessages((prev) => [...prev, { id: crypto.randomUUID(), role: 'system', content: `Error: ${text}` }])
    } finally {
      finalizeAssistantTurn()
      setIsStreaming(false)
    }
  }

  return (
    <section className="page-shell">
      <main className="workspace-shell">
        <header className="workspace-header">
          <div>
            <h1>{title}</h1>
            <p>main_agent + math_specialist handoff playground</p>
          </div>
          <button type="button" className="new-session-btn" onClick={handleNewSession} disabled={isStreaming}>
            New Session
          </button>
        </header>

        {isEmpty ? (
          <div className="empty-state">
            <div className="empty-wordmark">GWEN</div>
            <p className="empty-subtitle">Ask about time, test plans, or math to trigger transfer.</p>
          </div>
        ) : (
          <ChatContainer messages={messages} />
        )}

        <ChatInput onSend={handleSend} disabled={isStreaming} />
      </main>
    </section>
  )
}

export default App
