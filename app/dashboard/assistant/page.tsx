'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent, KeyboardEvent } from 'react'
import Link from 'next/link'
import {
  ArrowLeft,
  Bot,
  CalendarPlus,
  Clock3,
  Loader2,
  MapPin,
  Megaphone,
  RotateCcw,
  Send,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  UserRound,
  UsersRound,
} from 'lucide-react'

import DashboardSidebar from '@/components/dashboard-sidebar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Separator } from '@/components/ui/separator'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useUserRole, type UserRole } from '@/hooks/use-user-role'
import { apiRequest, ApiError } from '@/lib/api'
import {
  clearAssistantChat,
  loadAssistantChat,
  saveAssistantChat,
  type StoredAssistantMessage,
} from '@/lib/assistant-chat-storage'
import { cn } from '@/lib/utils'

type AssistantIntent =
  | 'general_help'
  | 'upcoming_sessions'
  | 'session_logistics'
  | 'absence_threshold'
  | 'club_sessions'
  | 'attendance_history'
  | 'attendance_trends'
  | 'coach_lookup'
  | 'coach_assignments'
  | 'registration_followup'
  | 'player_registration_status'
  | 'announcement_lookup'
  | 'formation_status'
  | 'create_session'
  | 'create_announcement'

type IntentSelection = 'auto' | AssistantIntent

interface TeamOption {
  id: number
  display_name: string
}

interface CoachOption {
  id: number
  display_name: string
  role: UserRole
}

interface AssistantResponse {
  intent: AssistantIntent
  answer: string
  summary: Record<string, unknown>
  items: Array<Record<string, unknown>>
  actions?: AssistantAction[]
  warnings: string[]
  parser?: {
    source: string
    model?: string | null
  }
}

interface AssistantAction {
  type: 'create_session' | 'create_announcement'
  label: string
  description: string
  payload: Record<string, unknown>
  confirmation: string
}

interface Message {
  id: string
  role: 'user' | 'assistant'
  content: string
  createdAt: Date
  response?: AssistantResponse
}

interface QuickPrompt {
  label: string
  prompt: string
  intent: AssistantIntent
}

const intentLabels: Record<AssistantIntent, string> = {
  general_help: 'General help',
  upcoming_sessions: 'Upcoming sessions',
  session_logistics: 'Session logistics',
  absence_threshold: 'Absence threshold',
  club_sessions: 'Club sessions',
  attendance_history: 'Attendance history',
  attendance_trends: 'Attendance trends',
  coach_lookup: 'Coach lookup',
  coach_assignments: 'Coach teams',
  registration_followup: 'Registration follow-up',
  player_registration_status: 'My registration',
  announcement_lookup: 'Announcements',
  formation_status: 'Team formation',
  create_session: 'Book session',
  create_announcement: 'Make announcement',
}

const intentOptions: Array<{ value: IntentSelection; label: string }> = [
  { value: 'auto', label: 'Auto detect' },
  { value: 'upcoming_sessions', label: intentLabels.upcoming_sessions },
  { value: 'session_logistics', label: intentLabels.session_logistics },
  { value: 'absence_threshold', label: intentLabels.absence_threshold },
  { value: 'club_sessions', label: intentLabels.club_sessions },
  { value: 'attendance_history', label: intentLabels.attendance_history },
  { value: 'attendance_trends', label: intentLabels.attendance_trends },
  { value: 'coach_lookup', label: intentLabels.coach_lookup },
  { value: 'coach_assignments', label: intentLabels.coach_assignments },
  { value: 'registration_followup', label: intentLabels.registration_followup },
  { value: 'player_registration_status', label: intentLabels.player_registration_status },
  { value: 'announcement_lookup', label: intentLabels.announcement_lookup },
  { value: 'formation_status', label: intentLabels.formation_status },
  { value: 'create_session', label: intentLabels.create_session },
  { value: 'create_announcement', label: intentLabels.create_announcement },
]

const promptsByRole: Record<UserRole, QuickPrompt[]> = {
  player: [
    {
      label: 'Next session',
      prompt: 'What is my next session?',
      intent: 'upcoming_sessions',
    },
    {
      label: 'Attendance history',
      prompt: 'Show my attendance history.',
      intent: 'attendance_history',
    },
    {
      label: 'Registration status',
      prompt: 'What is my registration status?',
      intent: 'player_registration_status',
    },
    {
      label: 'Formation note',
      prompt: 'Do I have a formation note?',
      intent: 'formation_status',
    },
    {
      label: 'Upcoming sessions',
      prompt: 'Show my upcoming sessions.',
      intent: 'upcoming_sessions',
    },
  ],
  coach: [
    {
      label: 'Weekly attendance',
      prompt: 'Show my weekly attendance summary.',
      intent: 'attendance_trends',
    },
    {
      label: 'Attendance rate',
      prompt: 'What is my team attendance rate this week?',
      intent: 'attendance_trends',
    },
    {
      label: 'Pending registrations',
      prompt: 'Show players with pending registration.',
      intent: 'registration_followup',
    },
    {
      label: 'Formation status',
      prompt: 'Show my team formation status.',
      intent: 'formation_status',
    },
    {
      label: 'Next week',
      prompt: 'What sessions do I have next week?',
      intent: 'upcoming_sessions',
    },
    {
      label: 'Book session',
      prompt: 'Book a practice for my team tomorrow at 6pm in the main gym.',
      intent: 'create_session',
    },
    {
      label: 'Announce update',
      prompt: 'Announce to my team that practice starts 15 minutes early.',
      intent: 'create_announcement',
    },
  ],
  admin: [
    {
      label: 'Sessions by team',
      prompt: 'Show upcoming sessions by team.',
      intent: 'club_sessions',
    },
    {
      label: 'Attendance rates',
      prompt: 'Show attendance rates this month.',
      intent: 'attendance_trends',
    },
    {
      label: 'Incomplete registrations',
      prompt: 'Show incomplete registrations.',
      intent: 'registration_followup',
    },
    {
      label: 'Coach accounts',
      prompt: 'Which users are coaches?',
      intent: 'coach_lookup',
    },
    {
      label: 'Announcements',
      prompt: 'Show recent announcements.',
      intent: 'announcement_lookup',
    },
    {
      label: 'Book session',
      prompt: 'Book AUB Men Varsity practice tomorrow at 6pm in the main gym.',
      intent: 'create_session',
    },
    {
      label: 'Announcement',
      prompt: 'Announce that athletes should complete registration packets before Friday.',
      intent: 'create_announcement',
    },
  ],
}

export default function AssistantPage() {
  const { role, token, user, isLoading } = useUserRole()
  const [messages, setMessages] = useState<Message[]>([])
  const [isChatLoaded, setIsChatLoaded] = useState(false)
  const [teams, setTeams] = useState<TeamOption[]>([])
  const [coaches, setCoaches] = useState<CoachOption[]>([])
  const [question, setQuestion] = useState('')
  const [selectedIntent, setSelectedIntent] = useState<IntentSelection>('auto')
  const [teamId, setTeamId] = useState('all')
  const [coachId, setCoachId] = useState('all')
  const [location, setLocation] = useState('')
  const [threshold, setThreshold] = useState('2')
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [isSending, setIsSending] = useState(false)
  const [runningActionId, setRunningActionId] = useState<string | null>(null)
  const [completedActionIds, setCompletedActionIds] = useState<Set<string>>(() => new Set())
  const messagesEndRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!user?.id) {
      setMessages([])
      setIsChatLoaded(false)
      return
    }

    setMessages(loadAssistantChat(user.id).map(storedMessageToMessage))
    setIsChatLoaded(true)
  }, [user?.id])

  useEffect(() => {
    if (!user?.id || !isChatLoaded) {
      return
    }

    saveAssistantChat(user.id, messages.map(messageToStoredMessage))
  }, [isChatLoaded, messages, user?.id])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages, isSending])

  useEffect(() => {
    if (!token || !role) {
      return
    }

    let cancelled = false

    async function loadFilters() {
      try {
        const [teamsResponse, usersResponse] = await Promise.all([
          apiRequest<{ results: TeamOption[] }>('/teams/', { token }),
          role === 'admin'
            ? apiRequest<{ results: CoachOption[] }>('/admin/users/', { token })
            : Promise.resolve({ results: [] }),
        ])

        if (!cancelled) {
          setTeams(teamsResponse.results)
          setCoaches(usersResponse.results.filter((user) => user.role === 'coach'))
        }
      } catch {
        if (!cancelled) {
          setTeams([])
          setCoaches([])
        }
      }
    }

    void loadFilters()

    return () => {
      cancelled = true
    }
  }, [role, token])

  const prompts = useMemo(() => (role ? promptsByRole[role] : []), [role])

  const activeFilters = useMemo(() => {
    const chips: string[] = []
    const selectedTeam = teams.find((team) => String(team.id) === teamId)
    const selectedCoach = coaches.find((coach) => String(coach.id) === coachId)

    if (selectedIntent !== 'auto') chips.push(intentLabels[selectedIntent])
    if (selectedTeam) chips.push(selectedTeam.display_name)
    if (selectedCoach) chips.push(selectedCoach.display_name)
    if (location.trim()) chips.push(location.trim())
    if (threshold.trim() && threshold !== '2') chips.push(`${threshold}+ absences`)
    if (start || end) chips.push(`${start || 'Any start'} to ${end || 'Any end'}`)

    return chips
  }, [coachId, coaches, end, location, selectedIntent, start, teamId, teams, threshold])

  const hasFilters =
    selectedIntent !== 'auto' ||
    teamId !== 'all' ||
    coachId !== 'all' ||
    Boolean(location.trim()) ||
    threshold !== '2' ||
    Boolean(start) ||
    Boolean(end)

  function resetFilters() {
    setSelectedIntent('auto')
    setTeamId('all')
    setCoachId('all')
    setLocation('')
    setThreshold('2')
    setStart('')
    setEnd('')
  }

  function clearChat() {
    if (user?.id) {
      clearAssistantChat(user.id)
    }
    setMessages([])
    setError(null)
    setCompletedActionIds(new Set())
  }

  function buildFilters() {
    const filters: Record<string, string | number> = {}
    const parsedThreshold = Number(threshold)

    if (teamId !== 'all') filters.team_id = teamId
    if (coachId !== 'all') filters.coach_id = coachId
    if (location.trim()) filters.location = location.trim()
    if (Number.isFinite(parsedThreshold) && parsedThreshold > 0) filters.threshold = parsedThreshold
    if (start) filters.start = start
    if (end) filters.end = end

    return filters
  }

  async function submitQuestion(
    event?: FormEvent<HTMLFormElement>,
    prompt?: string,
    intentOverride?: AssistantIntent
  ) {
    event?.preventDefault()
    const nextQuestion = (prompt ?? question).trim()
    if (!nextQuestion || !token) {
      return
    }

    const userMessage: Message = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: nextQuestion,
      createdAt: new Date(),
    }
    setMessages((current) => [...current, userMessage])
    setQuestion('')
    setIsSending(true)
    setError(null)

    try {
      const response = await apiRequest<AssistantResponse>('/assistant/query/', {
        method: 'POST',
        token,
        body: {
          question: nextQuestion,
          intent: intentOverride ?? (selectedIntent === 'auto' ? undefined : selectedIntent),
          filters: buildFilters(),
        },
      })

      setMessages((current) => [
        ...current,
        {
          id: `assistant-${Date.now()}`,
          role: 'assistant',
          content: response.answer,
          createdAt: new Date(),
          response,
        },
      ])
    } catch (sendError) {
      const message = sendError instanceof ApiError ? sendError.message : 'Unable to ask the assistant.'
      setError(message)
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

  function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      void submitQuestion()
    }
  }

  async function executeAssistantAction(action: AssistantAction, actionId: string) {
    if (!token || runningActionId) {
      return
    }

    const confirmed = window.confirm(action.confirmation)
    if (!confirmed) {
      return
    }

    setRunningActionId(actionId)
    setError(null)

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
    } catch (actionError) {
      const message = actionError instanceof ApiError ? actionError.message : 'Unable to complete assistant action.'
      setError(message)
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

  if (isLoading) {
    return (
      <div className="flex min-h-screen bg-background">
        <DashboardSidebar />
        <main className="flex flex-1 items-center justify-center">
          <p className="text-sm text-muted-foreground">{"Loading assistant..."}</p>
        </main>
      </div>
    )
  }

  return (
    <div className="flex min-h-screen bg-background">
      <DashboardSidebar />

      <main className="min-w-0 flex-1">
        <div className="sticky top-0 z-40 border-b border-border bg-card/95 backdrop-blur">
          <div className="flex flex-col gap-3 px-5 py-3 lg:flex-row lg:items-center lg:justify-between lg:px-6">
            <div className="flex items-center gap-4">
              <Link href="/dashboard" className="rounded-md p-2 transition-colors hover:bg-muted">
                <ArrowLeft className="h-5 w-5 text-muted-foreground" />
              </Link>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-2xl font-semibold tracking-normal text-foreground">{"Assistant"}</h1>
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {messages.length > 0 ? (
                <Button type="button" variant="outline" size="sm" className="gap-2" onClick={clearChat}>
                  <Trash2 className="h-4 w-4" />
                  {"Clear chat"}
                </Button>
              ) : null}
              <Badge variant="secondary" className="rounded-md capitalize">
                {role ?? 'User'} view
              </Badge>
            </div>
          </div>
        </div>

        <div className="px-4 py-3 sm:px-5 lg:px-6">
          <Card className="flex min-h-[calc(100vh-7.5rem)] flex-col overflow-hidden border border-border bg-card shadow-sm">
            <ScrollArea className="h-[calc(100vh-19rem)] min-h-[360px]">
              <div className="space-y-3 p-3 sm:p-4">
                {messages.length === 0 ? (
                  <AssistantEmptyState
                    prompts={prompts}
                    isSending={isSending}
                    onSelectPrompt={(prompt) => submitQuestion(undefined, prompt.prompt, prompt.intent)}
                  />
                ) : null}

                {messages.map((message) => (
                  <ChatMessage
                    key={message.id}
                    message={message}
                    completedActionIds={completedActionIds}
                    runningActionId={runningActionId}
                    onExecuteAction={executeAssistantAction}
                  />
                ))}

                {isSending ? (
                  <div className="flex justify-start">
                    <div className="flex max-w-[42rem] items-center gap-3 rounded-md border border-border bg-muted/30 px-4 py-3 text-sm text-muted-foreground">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      {"Checking club data..."}
                    </div>
                  </div>
                ) : null}

                <div ref={messagesEndRef} />
              </div>
            </ScrollArea>

            <Separator />

            <form onSubmit={submitQuestion} className="bg-card p-3">
                {error ? (
                  <div className="mb-3 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                    {error}
                  </div>
                ) : null}

                <details className="group mb-2 rounded-md border border-border bg-muted/20">
                  <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 px-3 py-1.5 text-sm font-medium text-foreground">
                    <SlidersHorizontal className="h-4 w-4 text-primary" />
                    <span>{"Filters"}</span>
                    {activeFilters.length > 0 ? (
                      activeFilters.slice(0, 3).map((filter) => (
                        <Badge key={filter} variant="secondary" className="rounded-md">
                          {filter}
                        </Badge>
                      ))
                    ) : (
                      <span className="text-xs font-normal text-muted-foreground">{"Optional"}</span>
                    )}
                    {activeFilters.length > 3 ? (
                      <Badge variant="outline" className="rounded-md">
                        +{activeFilters.length - 3}
                      </Badge>
                    ) : null}
                    <span className="ml-auto text-xs font-normal text-muted-foreground group-open:hidden">{"Open"}</span>
                    <span className="ml-auto hidden text-xs font-normal text-muted-foreground group-open:inline">
                      {"Close"}
                    </span>
                  </summary>

                  <div className="grid gap-3 border-t border-border bg-card p-3 md:grid-cols-3 xl:grid-cols-4">
                    <div className="space-y-2">
                      <Label>Team</Label>
                      <Select value={teamId} onValueChange={setTeamId}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">All accessible teams</SelectItem>
                          {teams.map((team) => (
                            <SelectItem key={team.id} value={String(team.id)}>
                              {team.display_name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    {role === 'admin' ? (
                      <div className="space-y-2">
                        <Label>Coach</Label>
                        <Select value={coachId} onValueChange={setCoachId}>
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="all">All coaches</SelectItem>
                            {coaches.map((coach) => (
                              <SelectItem key={coach.id} value={String(coach.id)}>
                                {coach.display_name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    ) : null}

                    <div className="space-y-2">
                      <Label>Question type</Label>
                      <Select value={selectedIntent} onValueChange={(value) => setSelectedIntent(value as IntentSelection)}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {intentOptions.map((option) => (
                            <SelectItem key={option.value} value={option.value}>
                              {option.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="location">Location</Label>
                      <Input
                        id="location"
                        value={location}
                        onChange={(event) => setLocation(event.target.value)}
                        placeholder="Any location"
                      />
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="threshold">Absence threshold</Label>
                      <Input
                        id="threshold"
                        type="number"
                        min="1"
                        value={threshold}
                        onChange={(event) => setThreshold(event.target.value)}
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3 md:col-span-2 xl:col-span-1">
                      <div className="space-y-2">
                        <Label htmlFor="start">Start</Label>
                        <Input id="start" type="date" value={start} onChange={(event) => setStart(event.target.value)} />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="end">End</Label>
                        <Input id="end" type="date" value={end} onChange={(event) => setEnd(event.target.value)} />
                      </div>
                    </div>

                    <div className="flex items-end">
                      <Button
                        type="button"
                        variant="outline"
                        onClick={resetFilters}
                        disabled={!hasFilters}
                        className="w-full gap-2"
                      >
                        <RotateCcw className="h-4 w-4" />
                        {"Reset filters"}
                      </Button>
                    </div>
                  </div>
                </details>

                <div className="rounded-md border border-border bg-background">
                  <Textarea
                    value={question}
                    onChange={(event) => setQuestion(event.target.value)}
                    onKeyDown={handleComposerKeyDown}
                    placeholder={"Ask about sessions, attendance, registrations, or say: book practice tomorrow at 6pm..."}
                    disabled={isSending}
                    className="min-h-16 resize-none border-0 bg-transparent shadow-none focus-visible:ring-0"
                  />
                  <div className="flex justify-end border-t border-border px-3 py-2">
                    <Button type="submit" disabled={isSending || !question.trim()} className="gap-2 sm:w-auto">
                      {isSending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                      {"Send"}
                    </Button>
                  </div>
                </div>
            </form>
          </Card>
        </div>
      </main>
    </div>
  )
}

function AssistantEmptyState({
  prompts,
  isSending,
  onSelectPrompt,
}: {
  prompts: QuickPrompt[]
  isSending: boolean
  onSelectPrompt: (prompt: QuickPrompt) => void
}) {
  return (
    <div className="rounded-md border border-dashed border-border bg-muted/20 p-3">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-card text-primary shadow-sm">
            <Bot className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-foreground">{"Ask a question to get started."}</h3>
            <p className="text-sm text-muted-foreground">
              {"Choose a starter or type your own question."}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {prompts.slice(0, 6).map((prompt) => (
            <button
              key={prompt.prompt}
              type="button"
              onClick={() => onSelectPrompt(prompt)}
              disabled={isSending}
              className="inline-flex max-w-full items-center gap-2 rounded-md border border-border bg-card px-3 py-1.5 text-left text-sm font-semibold text-foreground transition-colors hover:border-primary/70 hover:bg-primary/5 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-primary" />
              <span className="leading-5">{prompt.label}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

function ChatMessage({
  message,
  completedActionIds,
  runningActionId,
  onExecuteAction,
}: {
  message: Message
  completedActionIds: Set<string>
  runningActionId: string | null
  onExecuteAction: (action: AssistantAction, actionId: string) => void
}) {
  const isUser = message.role === 'user'

  return (
    <div className={cn('flex', isUser ? 'justify-end' : 'justify-start')}>
      <div
        className={cn(
          'max-w-[min(44rem,92%)] rounded-md border px-4 py-3 shadow-sm',
          isUser ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-foreground'
        )}
      >
        <div className="mb-2 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase">
            {isUser ? <UserRound className="h-3.5 w-3.5" /> : <Bot className="h-3.5 w-3.5" />}
            {isUser ? 'You' : 'Assistant'}
          </div>
          <span className={cn('text-[11px]', isUser ? 'text-primary-foreground/75' : 'text-muted-foreground')}>
            {formatMessageTime(message.createdAt)}
          </span>
        </div>
        <p className="whitespace-pre-wrap text-sm leading-6">{message.content}</p>
        {message.response ? (
          <AssistantResult
            messageId={message.id}
            response={message.response}
            completedActionIds={completedActionIds}
            runningActionId={runningActionId}
            onExecuteAction={onExecuteAction}
          />
        ) : null}
      </div>
    </div>
  )
}

function AssistantResult({
  messageId,
  response,
  completedActionIds,
  runningActionId,
  onExecuteAction,
}: {
  messageId: string
  response: AssistantResponse
  completedActionIds: Set<string>
  runningActionId: string | null
  onExecuteAction: (action: AssistantAction, actionId: string) => void
}) {
  const metrics = summaryMetrics(response)
  const visibleWarnings = response.warnings.filter(isUserFacingWarning)
  const shownItems = response.items.slice(0, 8)
  const actions = response.actions ?? []

  if (metrics.length === 0 && visibleWarnings.length === 0 && shownItems.length === 0 && actions.length === 0) {
    return null
  }

  return (
    <div className="mt-4 space-y-3 border-t border-border/70 pt-3">
      {visibleWarnings.map((warning) => (
        <div key={warning} className="rounded-md border border-orange-200 bg-orange-50 p-3 text-xs text-orange-900">
          {warning}
        </div>
      ))}

      {metrics.length > 0 ? (
        <div className="grid gap-2 sm:grid-cols-3">
          {metrics.map((metric) => (
            <div key={metric.label} className="rounded-md border border-border bg-muted/20 p-3">
              <p className="text-[11px] font-medium uppercase text-muted-foreground">{metric.label}</p>
              <p className="mt-1 text-sm font-semibold text-foreground">{metric.value}</p>
            </div>
          ))}
        </div>
      ) : null}

      {actions.length > 0 ? (
        <div className="space-y-2">
          {actions.map((action, index) => {
            const actionId = `${messageId}:${index}`
            return (
              <AssistantActionCard
                key={actionId}
                action={action}
                actionId={actionId}
                isRunning={runningActionId === actionId}
                isCompleted={completedActionIds.has(actionId)}
                onExecuteAction={onExecuteAction}
              />
            )
          })}
        </div>
      ) : null}

      {response.items.length > 0 ? (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs font-medium uppercase text-muted-foreground">{"Details"}</p>
            {response.items.length > shownItems.length ? (
              <span className="text-xs text-muted-foreground">
                Showing {shownItems.length} of {response.items.length}
              </span>
            ) : null}
          </div>
          {shownItems.map((item, index) => (
            <ResultItem key={index} item={item} />
          ))}
        </div>
      ) : (
        actions.length === 0 ? <p className="text-xs text-muted-foreground">No matching records found.</p> : null
      )}
    </div>
  )
}

function AssistantActionCard({
  action,
  actionId,
  isRunning,
  isCompleted,
  onExecuteAction,
}: {
  action: AssistantAction
  actionId: string
  isRunning: boolean
  isCompleted: boolean
  onExecuteAction: (action: AssistantAction, actionId: string) => void
}) {
  const isAnnouncement = action.type === 'create_announcement'

  return (
    <div className="rounded-md border border-blue-200 bg-blue-50 p-3 text-sm text-blue-950">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="mb-1 flex items-center gap-2 font-semibold">
            {isAnnouncement ? <Megaphone className="h-4 w-4" /> : <CalendarPlus className="h-4 w-4" />}
            {action.label}
          </div>
          <p className="text-xs leading-5 text-blue-900">{action.description}</p>
        </div>
        <Button
          type="button"
          size="sm"
          disabled={isRunning || isCompleted}
          onClick={() => onExecuteAction(action, actionId)}
          className="shrink-0 gap-2"
        >
          {isRunning ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {isCompleted ? 'Done' : 'Confirm'}
        </Button>
      </div>
    </div>
  )
}

function isUserFacingWarning(warning: string) {
  const normalized = warning.toLowerCase()
  return !normalized.includes('gemini') && !normalized.includes('parser') && !normalized.includes('deterministic')
}

function storedMessageToMessage(message: StoredAssistantMessage): Message {
  const createdAt = new Date(message.createdAt)
  const response = message.response as AssistantResponse | undefined

  return {
    id: message.id,
    role: message.role,
    content: message.content,
    createdAt: Number.isNaN(createdAt.getTime()) ? new Date() : createdAt,
    response:
      response ??
      (message.actions?.length
        ? {
            intent: 'general_help',
            answer: message.content,
            summary: {},
            items: [],
            actions: message.actions,
            warnings: [],
          }
        : undefined),
  }
}

function messageToStoredMessage(message: Message): StoredAssistantMessage {
  return {
    id: message.id,
    role: message.role,
    content: message.content,
    createdAt: message.createdAt.toISOString(),
    response: message.response as unknown as Record<string, unknown> | undefined,
    actions: message.response?.actions,
  }
}

function ResultItem({ item }: { item: Record<string, unknown> }) {
  if ('attendance_status' in item && 'session' in item) {
    const session = asRecord(item.session)
    const team = asRecord(session?.team)
    const scheduledAt = typeof session?.scheduled_at === 'string' ? new Date(session.scheduled_at) : null

    return (
      <div className="rounded-md border border-border bg-background p-4 text-sm">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <Badge variant="outline" className="rounded-md">
                {asText(team?.display_name, 'Team')}
              </Badge>
              <Badge variant="secondary" className="rounded-md capitalize">
                {asText(item.attendance_status, 'recorded')}
              </Badge>
            </div>
            <p className="font-semibold text-foreground">{asText(session?.title, 'Session')}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {scheduledAt ? formatDateTime(scheduledAt) : 'Time TBA'} at {asText(session?.location, 'Location TBA')}
            </p>
          </div>
        </div>
      </div>
    )
  }

  if ('audience_label' in item && 'content' in item) {
    const createdAt = typeof item.created_at === 'string' ? new Date(item.created_at) : null

    return (
      <div className="rounded-md border border-border bg-background p-4 text-sm">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <Badge variant="outline" className="rounded-md capitalize">
                {asText(item.priority, 'normal')}
              </Badge>
              <span className="text-xs text-muted-foreground">{asText(item.audience_label, 'Announcement')}</span>
            </div>
            <p className="font-semibold text-foreground">{asText(item.title, 'Announcement')}</p>
          </div>
          <span className="text-xs text-muted-foreground">{createdAt ? formatDateTime(createdAt) : ''}</span>
        </div>
        <p className="mt-2 text-xs leading-5 text-muted-foreground">{asText(item.content, '')}</p>
      </div>
    )
  }

  if ('title' in item) {
    const team = asRecord(item.team)
    const responseSummary = asRecord(item.response_summary)
    const scheduledAt = typeof item.scheduled_at === 'string' ? new Date(item.scheduled_at) : null

    return (
      <div className="rounded-md border border-border bg-background p-4 text-sm">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <Badge variant="outline" className="rounded-md">
                {formatSessionType(item.session_type)}
              </Badge>
              <span className="text-xs text-muted-foreground">{asText(team?.display_name, 'Team')}</span>
            </div>
            <p className="font-semibold text-foreground">{asText(item.title, 'Session')}</p>
          </div>
          <span className="text-xs text-muted-foreground">{scheduledAt ? formatDateTime(scheduledAt) : 'Time TBA'}</span>
        </div>

        <div className="mt-3 grid gap-2 text-xs text-muted-foreground sm:grid-cols-2">
          <span className="flex items-center gap-2">
            <MapPin className="h-3.5 w-3.5" />
            {asText(item.location, 'Location TBA')}
          </span>
          <span className="flex items-center gap-2">
            <Clock3 className="h-3.5 w-3.5" />
            {asText(item.duration_minutes, 'Duration TBA')} minutes
          </span>
          {item.opponent ? (
            <span className="flex items-center gap-2 sm:col-span-2">
              <UsersRound className="h-3.5 w-3.5" />
              Opponent: {String(item.opponent)}
            </span>
          ) : null}
        </div>

        {responseSummary ? (
          <div className="mt-3 flex flex-wrap gap-2">
            {['yes', 'late', 'no', 'pending'].map((key) => (
              <Badge key={key} variant="secondary" className="rounded-md capitalize">
                {key}: {asText(responseSummary[key], '0')}
              </Badge>
            ))}
          </div>
        ) : null}
      </div>
    )
  }

  if ('player' in item && 'status' in item) {
    const player = asRecord(item.player)
    const team = asRecord(item.team)
    const completed = asText(item.completed_documents, '0')
    const total = asText(item.total_documents, '0')

    return (
      <div className="rounded-md border border-border bg-background p-4 text-sm">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-semibold text-foreground">{asText(player?.name, 'Player')}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {asText(team?.display_name, 'Team')} · {asText(player?.email, 'No email')}
            </p>
          </div>
          <Badge variant="outline" className="rounded-md capitalize">
            {asText(item.status, 'pending')}
          </Badge>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          Documents: {completed}/{total}
          {item.notes ? ` · ${String(item.notes)}` : ''}
        </p>
      </div>
    )
  }

  if ('player' in item) {
    const player = asRecord(item.player)
    const teams = Array.isArray(item.teams) ? item.teams.map(asRecord).filter(Boolean) : []

    return (
      <div className="rounded-md border border-border bg-background p-4 text-sm">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-semibold text-foreground">{asText(player?.name, 'Player')}</p>
            <p className="mt-1 text-xs text-muted-foreground">{asText(player?.email, 'No email')}</p>
          </div>
          <Badge variant="outline" className="rounded-md">
            {asText(item.absence_count, '0')} absences
          </Badge>
        </div>
        {teams.length > 0 ? (
          <p className="mt-3 text-xs text-muted-foreground">
            Teams: {teams.map((team) => asText(team?.display_name, 'Team')).join(', ')}
          </p>
        ) : null}
      </div>
    )
  }

  if ('coach' in item) {
    if ('formation_type' in item && 'slots' in item) {
      const team = asRecord(item.team)
      const slots = Array.isArray(item.slots) ? item.slots.map(asRecord).filter(Boolean) : []

      return (
        <div className="rounded-md border border-border bg-background p-4 text-sm">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="font-semibold text-foreground">{asText(team?.display_name, 'Team formation')}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {asText(item.formation_type, 'Formation')} · {asText(item.status, 'published')}
              </p>
            </div>
            <Badge variant="outline" className="rounded-md">
              {slots.length}/6
            </Badge>
          </div>
          {slots.length > 0 ? (
            <div className="mt-3 flex flex-wrap gap-2">
              {slots.slice(0, 6).map((slot) => {
                const player = asRecord(slot?.player)
                const jersey = asText(player?.jersey_number, '')
                return (
                  <Badge key={`${asText(slot?.slot, 'slot')}-${asText(player?.id, 'player')}`} variant="secondary" className="rounded-md">
                    {jersey ? `#${jersey} ` : ''}
                    {asText(player?.name, 'Player')}
                  </Badge>
                )
              })}
            </div>
          ) : null}
        </div>
      )
    }

    const coach = asRecord(item.coach)
    const teams = Array.isArray(item.teams) ? item.teams.map(asRecord).filter(Boolean) : []
    const hasSessionCount = 'session_count' in item

    return (
      <div className="rounded-md border border-border bg-background p-4 text-sm">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-semibold text-foreground">{asText(coach?.name, 'Coach')}</p>
            <p className="mt-1 text-xs text-muted-foreground">{asText(coach?.email, 'No email')}</p>
          </div>
          {hasSessionCount ? (
            <Badge variant="outline" className="rounded-md">
              {asText(item.session_count, '0')} sessions
            </Badge>
          ) : null}
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          {asText(item.team_count, '0')} assigned teams
          {teams.length > 0 ? `: ${teams.map((team) => asText(team?.display_name, 'Team')).join(', ')}` : ''}
        </p>
      </div>
    )
  }

  if ('team' in item && 'attendance_rate' in item) {
    const team = asRecord(item.team)

    return (
      <div className="rounded-md border border-border bg-background p-4 text-sm">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-semibold text-foreground">{asText(team?.display_name, 'Team')}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {asText(item.attended, '0')} attended · {asText(item.late, '0')} late · {asText(item.absent, '0')} absent
            </p>
          </div>
          <Badge variant="outline" className="rounded-md">
            {formatPercent(item.attendance_rate)}
          </Badge>
        </div>
      </div>
    )
  }

  return (
    <div className="rounded-md border border-border bg-background p-4 text-xs text-muted-foreground">
      {JSON.stringify(item)}
    </div>
  )
}

function summaryMetrics(response: AssistantResponse) {
  const summary = response.summary
  const metrics: Array<{ label: string; value: string }> = []

  if (typeof summary.count === 'number') {
    metrics.push({ label: 'Records', value: String(summary.count) })
  }
  if (typeof summary.threshold === 'number') {
    metrics.push({ label: 'Threshold', value: `${summary.threshold}+ absences` })
  }
  if (typeof summary.present === 'number') {
    metrics.push({ label: 'Present', value: String(summary.present) })
  }
  if (typeof summary.late === 'number') {
    metrics.push({ label: 'Late', value: String(summary.late) })
  }
  if (typeof summary.absent === 'number') {
    metrics.push({ label: 'Absent', value: String(summary.absent) })
  }
  if (typeof summary.attendance_rate === 'number' || summary.attendance_rate === null) {
    metrics.push({ label: 'Attendance rate', value: formatPercent(summary.attendance_rate) })
  }
  if (typeof summary.total === 'number') {
    metrics.push({ label: 'Attendance records', value: String(summary.total) })
  }
  if (typeof summary.start === 'string' && typeof summary.end === 'string') {
    metrics.push({
      label: response.intent === 'attendance_trends' ? 'Trend window' : 'Schedule window',
      value: `${formatShortDate(summary.start)} - ${formatShortDate(summary.end)}`,
    })
  }

  return metrics.slice(0, 3)
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null
}

function asText(value: unknown, fallback: string) {
  if (value === null || value === undefined || value === '') {
    return fallback
  }
  return String(value)
}

function formatPercent(value: unknown) {
  return typeof value === 'number' ? `${Math.round(value * 100)}%` : 'No data'
}

function formatSessionType(value: unknown) {
  const label = asText(value, 'Session').replace(/_/g, ' ')
  return label.charAt(0).toUpperCase() + label.slice(1)
}

function formatDateTime(value: Date) {
  return value.toLocaleString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

function formatShortDate(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    return value
  }
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

function formatMessageTime(value: Date) {
  return value.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
}
