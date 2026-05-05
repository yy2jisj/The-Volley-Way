export interface StoredAssistantAction {
  type: 'create_session' | 'create_announcement'
  label: string
  description: string
  payload: Record<string, unknown>
  confirmation: string
}

export interface StoredAssistantMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  createdAt: string
  response?: Record<string, unknown>
  actions?: StoredAssistantAction[]
}

const ASSISTANT_CHAT_KEY_PREFIX = 'volley-way-assistant-chat:v1'
const MAX_STORED_MESSAGES = 60

export function getAssistantChatStorageKey(userId: number | string | null | undefined) {
  return `${ASSISTANT_CHAT_KEY_PREFIX}:${userId ?? 'guest'}`
}

export function loadAssistantChat(userId: number | string | null | undefined): StoredAssistantMessage[] {
  if (typeof window === 'undefined') {
    return []
  }

  const raw = window.localStorage.getItem(getAssistantChatStorageKey(userId))
  if (!raw) {
    return []
  }

  try {
    const parsed = JSON.parse(raw) as StoredAssistantMessage[]
    if (!Array.isArray(parsed)) {
      return []
    }

    return parsed.filter(isStoredAssistantMessage)
  } catch {
    window.localStorage.removeItem(getAssistantChatStorageKey(userId))
    return []
  }
}

export function saveAssistantChat(
  userId: number | string | null | undefined,
  messages: StoredAssistantMessage[]
) {
  if (typeof window === 'undefined') {
    return
  }

  const trimmedMessages = messages.slice(-MAX_STORED_MESSAGES)
  window.localStorage.setItem(getAssistantChatStorageKey(userId), JSON.stringify(trimmedMessages))
}

export function clearAssistantChat(userId: number | string | null | undefined) {
  if (typeof window === 'undefined') {
    return
  }

  window.localStorage.removeItem(getAssistantChatStorageKey(userId))
}

function isStoredAssistantMessage(value: unknown): value is StoredAssistantMessage {
  if (typeof value !== 'object' || value === null) {
    return false
  }

  const message = value as StoredAssistantMessage
  return (
    typeof message.id === 'string' &&
    (message.role === 'user' || message.role === 'assistant') &&
    typeof message.content === 'string' &&
    typeof message.createdAt === 'string'
  )
}
