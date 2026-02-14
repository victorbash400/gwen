import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { ArrowUp, Clock, Plus } from 'lucide-react'

interface ChatInputProps {
  onSend: (message: string) => void
  disabled?: boolean
}

export function ChatInput({ onSend, disabled = false }: ChatInputProps) {
  const [value, setValue] = useState('')
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  const handleSubmit = (): void => {
    const trimmed = value.trim()
    if (!trimmed || disabled) {
      return
    }
    onSend(trimmed)
    setValue('')
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto'
    }
  }

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSubmit()
    }
  }

  useEffect(() => {
    if (!textareaRef.current) {
      return
    }
    textareaRef.current.style.height = 'auto'
    textareaRef.current.style.height = `${textareaRef.current.scrollHeight}px`
  }, [value])

  return (
    <div className="chat-input-shell">
      <div className="chat-input-composer">
        <textarea
          ref={textareaRef}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Ask GWEN..."
          className="chat-input-textarea"
          rows={1}
          disabled={disabled}
        />

        <div className="chat-input-row">
          <div className="chat-input-actions-left">
            <button type="button" className="icon-btn" aria-label="add" disabled={disabled}>
              <Plus className="w-4 h-4" />
            </button>
            <button type="button" className="icon-btn" aria-label="history" disabled={disabled}>
              <Clock className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={handleSubmit}
            className={`send-btn ${value.trim() && !disabled ? 'send-btn-active' : ''}`}
            disabled={!value.trim() || disabled}
          >
            <ArrowUp className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  )
}
