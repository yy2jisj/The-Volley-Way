'use client'

import { useEffect, useRef, useState } from 'react'
import type { FormEvent, PointerEvent } from 'react'
import { Bot, GripVertical, Loader2, MessageCircle, Minus, Send } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { useUserRole } from '@/hooks/use-user-role'
import { apiRequest, ApiError } from '@/lib/api'
import {
  loadAssistantChat,
  saveAssistantChat,
  type StoredAssistantMessage,
} from '@/lib/assistant-chat-storage'
import { cn } from '@/lib/utils'

const STORAGE_KEY = 'volley-way-floating-ai-position'
const EDGE_GAP = 24
const CLOSED_SIZE = { width: 58, height: 58 }
const OPEN_SIZE = { width: 360, height: 460 }

interface Position {
  x: number
  y: number
}

interface AssistantAction {
  type: 'create_session' | 'create_announcement'
  label: string
  description: string
  payload: Record<string, unknown>
  confirmation: string
}

interface AssistantResponse {
  answer: string
  actions?: AssistantAction[]
}

interface MiniMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  createdAt: Date
  actions?: AssistantAction[]
}

const starterPrompts = [
  'What is my next session?',
  'Book practice tomorrow at 6pm in the main gym.',
  'Announce that practice starts 15 minutes early.',
]

export default function FloatingAiButton() {
  const { token, role, user } = useUserRole()
  const [position, setPosition] = useState<Position | null>(null)
  const [isOpen, setIsOpen] = useState(false)
  const [question, setQuestion] = useState('')
  const [messages, setMessages] = useState<MiniMessage[]>(() => getDefaultMiniMessages())
  const [isChatLoaded, setIsChatLoaded] = useState(false)
  const [isSending, setIsSending] = useState(false)
  const [runningActionId, setRunningActionId] = useState<string | null>(null)
  const [completedActionIds, setCompletedActionIds] = useState<Set<string>>(() => new Set())
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef({
    pointerId: 0,
    startX: 0,
    startY: 0,
    originX: 0,
    originY: 0,
    dragged: false,
  })
  const widgetSize = isOpen ? OPEN_SIZE : CLOSED_SIZE

  useEffect(() => {
    if (!user?.id) {
      setMessages(getDefaultMiniMessages())
      setIsChatLoaded(false)
      return
    }

    const savedMessages = loadAssistantChat(user.id).map(storedMessageToMiniMessage)
    setMessages(savedMessages.length > 0 ? savedMessages : getDefaultMiniMessages())
    setIsChatLoaded(true)
  }, [user?.id])

  useEffect(() => {
    if (!user?.id || !isChatLoaded) {
      return
    }

    saveAssistantChat(user.id, messages.filter(isPersistableMiniMessage).map(miniMessageToStoredMessage))
  }, [isChatLoaded, messages, user?.id])

  useEffect(() => {
    const initialSize = CLOSED_SIZE
    const stored = window.localStorage.getItem(STORAGE_KEY)
    if (stored) {
      try {
        const parsed = JSON.parse(stored) as Position
        setPosition(clampPosition(parsed, initialSize))
        return
      } catch {
        window.localStorage.removeItem(STORAGE_KEY)
      }
    }

    setPosition({
      x: window.innerWidth - initialSize.width - EDGE_GAP,
      y: window.innerHeight - initialSize.height - EDGE_GAP,
    })
  }, [])

  useEffect(() => {
    const handleResize = () => {
      setPosition((current) => {
        if (!current) {
          return current
        }
        const next = clampPosition(current, widgetSize)
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
        return next
      })
    }

    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [widgetSize])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages, isSending, isOpen])

  function startDrag(event: PointerEvent<HTMLElement>) {
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: position?.x ?? EDGE_GAP,
      originY: position?.y ?? EDGE_GAP,
      dragged: false,
    }
  }

  function moveDrag(event: PointerEvent<HTMLElement>) {
    const drag = dragRef.current
    if (drag.pointerId !== event.pointerId) {
      return
    }

    const deltaX = event.clientX - drag.startX
    const deltaY = event.clientY - drag.startY
    if (Math.abs(deltaX) > 3 || Math.abs(deltaY) > 3) {
      drag.dragged = true
    }

    setPosition(clampPosition({ x: drag.originX + deltaX, y: drag.originY + deltaY }, widgetSize))
  }

  function endDrag(event: PointerEvent<HTMLElement>, onClick?: () => void) {
    const drag = dragRef.current
    if (drag.pointerId !== event.pointerId) {
      return
    }

    event.currentTarget.releasePointerCapture(event.pointerId)
    const next = clampPosition(
      {
        x: drag.originX + event.clientX - drag.startX,
        y: drag.originY + event.clientY - drag.startY,
      },
      widgetSize
    )
    setPosition(next)
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    dragRef.current.pointerId = 0

    if (!drag.dragged) {
      onClick?.()
    }
  }

  function setOpenState(nextIsOpen: boolean) {
    const currentSize = isOpen ? OPEN_SIZE : CLOSED_SIZE
    const nextSize = nextIsOpen ? OPEN_SIZE : CLOSED_SIZE

    setPosition((current) => {
      if (!current) {
        return current
      }

      const next = clampPosition(resizeWithStableAnchor(current, currentSize, nextSize), nextSize)
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
      return next
    })
    setIsOpen(nextIsOpen)
  }

  async function sendQuestion(event?: FormEvent<HTMLFormElement>, prompt?: string) {
    event?.preventDefault()
    const nextQuestion = (prompt ?? question).trim()
    if (!nextQuestion || !token || isSending) {
      return
    }

    setMessages((current) => [
      ...current,
      {
        id: `user-${Date.now()}`,
        role: 'user',
        content: nextQuestion,
        createdAt: new Date(),
      },
    ])
    setQuestion('')
    setIsSending(true)

    try {
      const response = await apiRequest<AssistantResponse>('/assistant/query/', {
        method: 'POST',
        token,
        body: { question: nextQuestion },
      })
      setMessages((current) => [
        ...current,
        {
          id: `assistant-${Date.now()}`,
          role: 'assistant',
          content: response.answer,
          createdAt: new Date(),
          actions: response.actions ?? [],
        },
      ])
    } catch (error) {
      const message = error instanceof ApiError ? error.message : 'Unable to reach the assistant.'
      setMessages((current) => [
        ...current,
        {
          id: `assistant-error-${Date.now()}`,
          role: 'assistant',
          content: message,
          createdAt: new Date(),
        },
      ])
    } finally {
      setIsSending(false)
    }
  }

  async function executeAction(action: AssistantAction, actionId: string) {
    if (!token || runningActionId) {
      return
    }

    const confirmed = window.confirm(action.confirmation)
    if (!confirmed) {
      return
    }

    setRunningActionId(actionId)
    try {
      const endpoint = action.type === 'create_session' ? '/sessions/' : '/announcements/'
      const response = await apiRequest<{ detail: string }>(endpoint, {
        method: 'POST',
        token,
        body: action.payload,
      })

      setCompletedActionIds((current) => new Set(current).add(actionId))
      setMessages((current) => [
        ...current,
        {
          id: `assistant-action-${Date.now()}`,
          role: 'assistant',
          content: response.detail,
          createdAt: new Date(),
        },
      ])
    } catch (error) {
      const message = error instanceof ApiError ? error.message : 'Unable to complete that action.'
      setMessages((current) => [
        ...current,
        {
          id: `assistant-action-error-${Date.now()}`,
          role: 'assistant',
          content: message,
          createdAt: new Date(),
        },
      ])
    } finally {
      setRunningActionId(null)
    }
  }

  if (!position || !token || !role) {
    return null
  }

  if (!isOpen) {
    return (
      <button
        type="button"
        aria-label="Open mini AI chat"
        title="AI chat"
        className="fixed z-50 flex h-[58px] w-[58px] touch-none items-center justify-center rounded-full border border-blue-200 bg-blue-600 text-white shadow-lg shadow-blue-900/20 transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-300"
        style={{
          left: position.x,
          top: position.y,
        }}
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={(event) => endDrag(event, () => setOpenState(true))}
      >
        <MessageCircle className="h-6 w-6" />
        <span className="absolute -right-1 -top-1 rounded-full border border-blue-200 bg-white px-1.5 py-0.5 text-[10px] font-bold text-blue-700">
          AI
        </span>
      </button>
    )
  }

  return (
    <section
      aria-label="Mini AI chat"
      className="fixed z-50 flex h-[460px] w-[min(360px,calc(100vw-32px))] flex-col overflow-hidden rounded-lg border border-blue-200 bg-card text-card-foreground shadow-2xl shadow-blue-950/20"
      style={{
        left: position.x,
        top: position.y,
      }}
    >
      <header
        className="flex touch-none items-center gap-2 border-b border-border bg-blue-600 px-3 py-2 text-white"
      >
        <div
          className="flex min-w-0 flex-1 touch-none items-center gap-2"
          onPointerDown={startDrag}
          onPointerMove={moveDrag}
          onPointerUp={(event) => endDrag(event)}
        >
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-white/15">
            <Bot className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">AI Assistant</p>
            <p className="text-[11px] text-blue-100">Drag this header to move</p>
          </div>
          <GripVertical className="h-4 w-4 shrink-0 text-blue-100" />
        </div>
        <button
          type="button"
          aria-label="Minimize mini AI chat"
          className="shrink-0 rounded-md p-1 transition-colors hover:bg-white/15"
          onClick={() => setOpenState(false)}
        >
          <Minus className="h-4 w-4" />
        </button>
      </header>

      <div className="flex-1 space-y-3 overflow-y-auto bg-muted/20 p-3">
        {messages.map((message) => (
          <div
            key={message.id}
            className={cn('flex', message.role === 'user' ? 'justify-end' : 'justify-start')}
          >
            <div
              className={cn(
                'max-w-[86%] rounded-md border px-3 py-2 text-sm shadow-sm',
                message.role === 'user'
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-border bg-card text-foreground'
              )}
            >
              <p className="whitespace-pre-wrap leading-5">{message.content}</p>
              {message.actions?.length ? (
                <div className="mt-2 space-y-2">
                  {message.actions.map((action, index) => {
                    const actionId = `${message.id}:${index}`
                    return (
                      <div key={actionId} className="rounded-md border border-blue-200 bg-blue-50 p-2 text-blue-950">
                        <p className="text-xs font-semibold">{action.label}</p>
                        <p className="mt-1 text-xs leading-4 text-blue-900">{action.description}</p>
                        <Button
                          type="button"
                          size="sm"
                          className="mt-2 h-7 gap-2"
                          disabled={runningActionId === actionId || completedActionIds.has(actionId)}
                          onClick={() => executeAction(action, actionId)}
                        >
                          {runningActionId === actionId ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                          {completedActionIds.has(actionId) ? 'Done' : 'Confirm'}
                        </Button>
                      </div>
                    )
                  })}
                </div>
              ) : null}
            </div>
          </div>
        ))}
        {isSending ? (
          <div className="flex justify-start">
            <div className="flex items-center gap-2 rounded-md border border-border bg-card px-3 py-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Checking...
            </div>
          </div>
        ) : null}
        <div ref={messagesEndRef} />
      </div>

      <div className="border-t border-border bg-card p-3">
        <div className="mb-2 flex gap-2 overflow-x-auto pb-1">
          {starterPrompts.map((prompt) => (
            <button
              key={prompt}
              type="button"
              className="shrink-0 rounded-md border border-border bg-background px-2 py-1 text-xs font-medium text-foreground transition-colors hover:border-blue-300 hover:bg-blue-50"
              disabled={isSending}
              onClick={() => sendQuestion(undefined, prompt)}
            >
              {prompt.split(' ').slice(0, 3).join(' ')}
            </button>
          ))}
        </div>
        <form onSubmit={sendQuestion} className="flex items-center gap-2">
          <input
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder="Ask or request an action..."
            className="min-w-0 flex-1 rounded-md border border-input bg-background px-3 py-2 text-sm outline-none transition-shadow focus-visible:ring-2 focus-visible:ring-blue-300"
          />
          <Button type="submit" size="icon" disabled={isSending || !question.trim()} aria-label="Send mini chat message">
            {isSending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </Button>
        </form>
      </div>
    </section>
  )
}

function clampPosition(position: Position, size: { width: number; height: number }): Position {
  if (typeof window === 'undefined') {
    return position
  }

  const maxX = Math.max(EDGE_GAP, window.innerWidth - size.width - EDGE_GAP)
  const maxY = Math.max(EDGE_GAP, window.innerHeight - size.height - EDGE_GAP)

  return {
    x: Math.min(maxX, Math.max(EDGE_GAP, position.x)),
    y: Math.min(maxY, Math.max(EDGE_GAP, position.y)),
  }
}

function resizeWithStableAnchor(
  position: Position,
  previousSize: { width: number; height: number },
  nextSize: { width: number; height: number }
): Position {
  if (typeof window === 'undefined') {
    return position
  }

  const rightGap = window.innerWidth - position.x - previousSize.width
  const bottomGap = window.innerHeight - position.y - previousSize.height
  const anchorRight = rightGap < position.x
  const anchorBottom = bottomGap < position.y

  return {
    x: anchorRight ? window.innerWidth - rightGap - nextSize.width : position.x,
    y: anchorBottom ? window.innerHeight - bottomGap - nextSize.height : position.y,
  }
}

function getDefaultMiniMessages(): MiniMessage[] {
  return [
    {
      id: 'assistant-welcome',
      role: 'assistant',
      content: 'Ask me about sessions, attendance, registrations, or draft a calendar booking or announcement.',
      createdAt: new Date(),
    },
  ]
}

function storedMessageToMiniMessage(message: StoredAssistantMessage): MiniMessage {
  const createdAt = new Date(message.createdAt)

  return {
    id: message.id,
    role: message.role,
    content: message.content,
    createdAt: Number.isNaN(createdAt.getTime()) ? new Date() : createdAt,
    actions: message.actions ?? getStoredResponseActions(message.response),
  }
}

function miniMessageToStoredMessage(message: MiniMessage): StoredAssistantMessage {
  return {
    id: message.id,
    role: message.role,
    content: message.content,
    createdAt: message.createdAt.toISOString(),
    actions: message.actions,
  }
}

function isPersistableMiniMessage(message: MiniMessage) {
  return message.id !== 'assistant-welcome'
}

function getStoredResponseActions(response: StoredAssistantMessage['response']): AssistantAction[] | undefined {
  if (!response || !Array.isArray(response.actions)) {
    return undefined
  }

  return response.actions as AssistantAction[]
}
