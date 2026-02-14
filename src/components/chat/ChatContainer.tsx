import { useEffect, useRef, type ReactNode } from 'react'
import { ChatMessage, type ChatMessageData } from './ChatMessage'

interface ChatContainerProps {
  messages: ChatMessageData[]
  renderAfterMessage?: (message: ChatMessageData) => ReactNode
}

export function ChatContainer({ messages, renderAfterMessage }: ChatContainerProps) {
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  if (messages.length === 0) {
    return null
  }

  return (
    <div className="chat-scroll">
      <div className="chat-width">
        {messages.map((message) => (
          <div key={message.id}>
            <ChatMessage message={message} />
            {renderAfterMessage?.(message)}
          </div>
        ))}
        <div ref={bottomRef} />
      </div>
    </div>
  )
}
