import { createMainAgent } from '@/agents'
import type { Agent, AgentStreamEvent } from '@strands-agents/sdk'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type Session = {
  root: Agent
}

const sessions = new Map<string, Session>()

export async function POST(request: Request): Promise<Response> {
  try {
    const body = (await request.json()) as { sessionId?: string; message?: string }

    if (!body.sessionId || typeof body.sessionId !== 'string') {
      return new Response(JSON.stringify({ error: 'sessionId is required' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (!body.message || typeof body.message !== 'string') {
      return new Response(JSON.stringify({ error: 'message is required' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    const encoder = new TextEncoder()
    const requestId = crypto.randomUUID().slice(0, 8)
    const stream = new ReadableStream({
      async start(controller) {
        let controllerClosed = false
        const write = (payload: unknown): void => {
          if (controllerClosed) {
            return
          }
          try {
            controller.enqueue(encoder.encode(`${JSON.stringify(payload)}\n`))
          } catch {
            // Client disconnected; stop writing further chunks.
            controllerClosed = true
          }
        }

        try {
          const startedAt = Date.now()
          let firstTextDeltaAt: number | null = null
          let firstToolUseAt: number | null = null
          const toolUseStartedAt = new Map<string, number>()
          const toolDurations: Array<{ toolUseId: string; name: string; ms: number; status: string }> = []
          const session = getOrCreateSession(body.sessionId as string)
          const streamState = {
            currentAuthor: getStartingAuthor(session.root),
          }
          const toolUseNameById = new Map<string, string>()
          const counters = {
            totalEvents: 0,
            textDeltas: 0,
            synthesizedTextFromMessageAdded: 0,
            toolUses: 0,
            toolResults: 0,
            transfers: 0,
          }
          const keyEventCounts = new Map<string, number>()

          console.log(
            `[GWEN][${requestId}] start session=${body.sessionId} messages_before=${session.root.messages.length} input=${JSON.stringify(
              (body.message as string).slice(0, 120)
            )}`
          )

          for await (const event of session.root.stream(body.message as string)) {
            counters.totalEvents++
            const eventType = (event as { type: string }).type
            if (
              eventType === 'beforeTransferEvent' ||
              eventType === 'toolUseBlock' ||
              eventType === 'toolResultBlock' ||
              eventType === 'messageAddedEvent' ||
              eventType === 'modelMessageStopEvent'
            ) {
              keyEventCounts.set(eventType, (keyEventCounts.get(eventType) ?? 0) + 1)
            }
            handleEvent(
              event,
              write,
              () => {
                if (firstTextDeltaAt === null) {
                  firstTextDeltaAt = Date.now()
                }
                counters.textDeltas++
              },
              () => {
                counters.synthesizedTextFromMessageAdded++
              },
              () => {
                if (firstToolUseAt === null) {
                  firstToolUseAt = Date.now()
                }
              },
              toolUseStartedAt,
              toolDurations,
              streamState,
              toolUseNameById,
              counters
            )
          }

          console.log(
            `[GWEN][${requestId}] done events=${counters.totalEvents} deltas=${counters.textDeltas} synthesized=${counters.synthesizedTextFromMessageAdded} tool_uses=${counters.toolUses} tool_results=${counters.toolResults} transfers=${counters.transfers} messages_after=${session.root.messages.length}`
          )
          const finishedAt = Date.now()
          const firstTextMs = firstTextDeltaAt === null ? 'none' : String(firstTextDeltaAt - startedAt)
          const firstToolMs = firstToolUseAt === null ? 'none' : String(firstToolUseAt - startedAt)
          const toolDurationsText =
            toolDurations.length === 0
              ? 'none'
              : toolDurations.map((t) => `${t.name}(${t.toolUseId})=${t.ms}ms:${t.status}`).join(',')
          console.log(
            `[GWEN][${requestId}] latency total_ms=${finishedAt - startedAt} first_text_ms=${firstTextMs} first_tool_use_ms=${firstToolMs} tool_durations=${toolDurationsText}`
          )
          const keyEventSummary =
            keyEventCounts.size === 0
              ? 'none'
              : [...keyEventCounts.entries()]
                  .map(([name, count]) => `${name}:${count}`)
                  .join(',')
          console.log(`[GWEN][${requestId}] key_events=${keyEventSummary}`)
          const lastMessage = session.root.messages[session.root.messages.length - 1]
          if (lastMessage) {
            const blockTypes = lastMessage.content.map((block) => block.type).join(',')
            const textLength = lastMessage.content
              .map((block) => (block.type === 'textBlock' ? block.text.length : 0))
              .reduce((a, b) => a + b, 0)
            console.log(
              `[GWEN][${requestId}] last_message role=${lastMessage.role} author=${getMessageAuthor(lastMessage) ?? 'none'} blocks=${blockTypes || 'none'} text_len=${textLength}`
            )
          }
          write({ type: 'done' })
          if (!controllerClosed) {
            controller.close()
            controllerClosed = true
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          console.error(`[GWEN][${requestId}] error`, error)
          write({ type: 'error', message })
          if (!controllerClosed) {
            controller.close()
            controllerClosed = true
          }
        }
      },
      cancel() {
        // No-op. start() write path already handles closed controller state.
      },
    })

    return new Response(stream, {
      headers: {
        'Content-Type': 'application/x-ndjson; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      },
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Internal server error'
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    })
  }
}

function handleEvent(
  event: AgentStreamEvent,
  write: (payload: unknown) => void,
  onTextDelta: (delta: string) => void,
  onSynthesizedText: () => void,
  onFirstToolUseSeen: () => void,
  toolUseStartedAt: Map<string, number>,
  toolDurations: Array<{ toolUseId: string; name: string; ms: number; status: string }>,
  streamState: { currentAuthor: string },
  toolUseNameById: Map<string, string>,
  counters: {
    totalEvents: number
    textDeltas: number
    synthesizedTextFromMessageAdded: number
    toolUses: number
    toolResults: number
    transfers: number
  }
): void {
  const eventType = (event as { type: string }).type
  if (eventType === 'beforeTransferEvent') {
    const transferEvent = event as unknown as { fromAgentName: string; toAgentName: string }
    counters.transfers++
    write({
      type: 'transfer',
      from: transferEvent.fromAgentName,
      to: transferEvent.toAgentName,
    })
    streamState.currentAuthor = transferEvent.toAgentName
    return
  }

  switch (event.type) {
    case 'modelContentBlockDeltaEvent': {
      if (event.delta.type === 'textDelta') {
        onTextDelta(event.delta.text)
        write({ type: 'text-delta', text: event.delta.text, author: streamState.currentAuthor })
      }
      return
    }

    case 'toolUseBlock': {
      toolUseNameById.set(event.toolUseId, event.name)
      onFirstToolUseSeen()
      toolUseStartedAt.set(event.toolUseId, Date.now())
      counters.toolUses++
      write({
        type: 'tool-use',
        toolUseId: event.toolUseId,
        name: event.name,
        author: streamState.currentAuthor,
      })
      return
    }

    case 'toolResultBlock': {
      counters.toolResults++
      const startedAt = toolUseStartedAt.get(event.toolUseId)
      if (startedAt !== undefined) {
        toolDurations.push({
          toolUseId: event.toolUseId,
          name: toolUseNameById.get(event.toolUseId) ?? 'unknown_tool',
          ms: Date.now() - startedAt,
          status: event.status,
        })
      }
      const text = event.content
        .map((content) => {
          if (content.type === 'textBlock') {
            return content.text
          }
          if (content.type === 'jsonBlock') {
            return JSON.stringify(content.json)
          }
          return ''
        })
        .join('\n')

      write({
        type: 'tool-result',
        toolUseId: event.toolUseId,
        name: toolUseNameById.get(event.toolUseId) ?? 'unknown_tool',
        status: event.status,
        text,
        author: streamState.currentAuthor,
      })
      return
    }

    case 'messageAddedEvent': {
      if (event.message.role !== 'assistant' || counters.textDeltas > 0) {
        return
      }

      const text = event.message.content
        .map((content) => (content.type === 'textBlock' ? content.text : ''))
        .join('\n')
        .trim()

      if (!text) {
        return
      }

      onSynthesizedText()
      write({ type: 'text-delta', text, author: getMessageAuthor(event.message) ?? streamState.currentAuthor })
      return
    }

    default:
      return
  }
}

function getStartingAuthor(root: Agent): string {
  for (let i = root.messages.length - 1; i >= 0; i -= 1) {
    const message = root.messages[i]
    const author = message ? getMessageAuthor(message) : undefined
    if (message?.role === 'assistant' && author) {
      return author
    }
  }
  return 'main_agent'
}

function getMessageAuthor(message: unknown): string | undefined {
  if (message && typeof message === 'object' && 'author' in message) {
    const author = (message as { author?: unknown }).author
    return typeof author === 'string' ? author : undefined
  }
  return undefined
}

function getOrCreateSession(sessionId: string): Session {
  const existing = sessions.get(sessionId)
  if (existing) {
    return existing
  }

  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is required in .env.local')
  }

  const created = {
    root: createMainAgent(apiKey),
  }

  sessions.set(sessionId, created)
  return created
}
