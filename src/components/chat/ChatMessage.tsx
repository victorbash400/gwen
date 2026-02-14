import { useState } from 'react'
import ReactMarkdown from 'react-markdown'
import { CheckCircle, ChevronRight, Loader2, XCircle } from 'lucide-react'

export type MessagePart =
  | { type: 'text'; content: string }
  | { type: 'tool_call'; toolUseId: string; name: string }
  | { type: 'tool_result'; toolUseId: string; name: string; status: 'success' | 'error'; text: string }
  | { type: 'transfer'; from: string; to: string }

export interface ChatMessageData {
  id: string
  role: 'user' | 'assistant' | 'system'
  content?: string
  parts?: MessagePart[]
  author?: string
}

interface ChatMessageProps {
  message: ChatMessageData
}

export function ChatMessage({ message }: ChatMessageProps) {
  if (message.role === 'user') {
    return (
      <div className="msg-row-user">
        <div className="msg-bubble-user">
          <p>{message.content ?? ''}</p>
        </div>
      </div>
    )
  }

  if (message.role === 'system') {
    return (
      <div className="msg-row-system">
        <div className="msg-bubble-system">
          <p>{message.content ?? ''}</p>
        </div>
      </div>
    )
  }

  return (
    <div className="msg-row-assistant">
      <div className="msg-assistant-container">
        {message.author ? <div className="assistant-author">|{message.author}|</div> : null}
        <AssistantParts parts={message.parts ?? []} />
      </div>
    </div>
  )
}

function AssistantParts({ parts }: { parts: MessagePart[] }) {
  const items: React.ReactElement[] = []
  let i = 0

  while (i < parts.length) {
    const part = parts[i]
    const next = parts[i + 1]
    if (!part) break

    if (part.type === 'tool_call') {
      const isTransferTool = part.name === 'transfer_to_agent'
      if (next && next.type === 'tool_result' && next.toolUseId === part.toolUseId) {
        // For transfer tool calls, keep UI minimal: show only the tool call row.
        if (isTransferTool) {
          items.push(<ToolRow key={`tool-${i}`} name={part.name} status="running" />)
        } else {
          items.push(<ToolRow key={`tool-${i}`} name={part.name} status={next.status} result={next.text} />)
        }
        i += 2
        continue
      }

      items.push(<ToolRow key={`tool-${i}`} name={part.name} status="running" />)
      i += 1
      continue
    }

    if (part.type === 'tool_result') {
      // Transfer result/status is intentionally hidden to reduce noise.
      if (part.name === 'transfer_to_agent') {
        i += 1
        continue
      }
      items.push(<ToolRow key={`tool-${i}`} name={part.name} status={part.status} result={part.text} />)
      i += 1
      continue
    }

    if (part.type === 'transfer') {
      // Hide explicit transfer direction row; transfer tool call row is sufficient.
      i += 1
      continue
    }

    items.push(
      <div key={`text-${i}`} className="prose-like assistant-text">
        <ReactMarkdown>{part.content}</ReactMarkdown>
      </div>
    )
    i += 1
  }

  return <div className="assistant-stack">{items}</div>
}

function ToolRow({
  name,
  status,
  result,
}: {
  name: string
  status: 'running' | 'success' | 'error'
  result?: string
}) {
  const [expanded, setExpanded] = useState(false)
  const isRunning = status === 'running'
  const isError = status === 'error'

  return (
    <div className="tool-wrapper">
      <button
        type="button"
        className={`tool-row ${isRunning ? '' : 'done'} ${isError ? 'error' : ''}`}
        onClick={() => {
          if (!isRunning) setExpanded((v) => !v)
        }}
      >
        {isRunning ? (
          <Loader2 className="tool-icon icon-spin" />
        ) : isError ? (
          <XCircle className="tool-icon icon-error" />
        ) : (
          <CheckCircle className="tool-icon icon-success" />
        )}
        <span className="tool-name">{name}</span>
        {!isRunning ? <ChevronRight className={`tool-chevron ${expanded ? 'expanded' : ''}`} /> : null}
      </button>

      {expanded && result ? (
        <div className="tool-details">
          <div className="tool-json-block">
            <span className="tool-label">RESULT</span>
            <pre className="tool-code">{result}</pre>
          </div>
        </div>
      ) : null}
    </div>
  )
}
