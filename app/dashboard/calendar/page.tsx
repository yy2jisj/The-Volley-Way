'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import {
  AlertTriangle,
  ArrowLeft,
  Calendar as CalendarIcon,
  Clock,
  MapPin,
  Phone,
  Plus,
  Users,
} from 'lucide-react'

import DashboardSidebar from '@/components/dashboard-sidebar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { apiRequest, ApiError } from '@/lib/api'
import { useUserRole } from '@/hooks/use-user-role'
import { cn } from '@/lib/utils'

interface TeamInfo {
  id: number
  name: string
  age_group: string
  display_name: string
}

interface SessionResponseItem {
  player_id: number
  player_name: string
  status: 'yes' | 'late' | 'no' | 'pending'
  attendance_status: 'present' | 'late' | 'absent' | null
  attendance_recorded_at: string | null
  player_phone: string
  emergency_contact: {
    name: string
    relationship: string
    phone: string
    alternate_phone: string
    notes: string
  } | null
}

interface SessionItem {
  id: number
  title: string
  team: TeamInfo
  session_type: 'practice' | 'match' | 'friendly'
  scheduled_at: string
  duration_minutes: number
  location: string
  opponent: string
  description: string
  player_rsvp_status: 'yes' | 'late' | 'no' | 'pending' | null
  player_attendance_status: 'present' | 'late' | 'absent' | null
  response_summary: {
    yes: number
    late: number
    no: number
    pending: number
  }
  attendance_summary: {
    present: number
    late: number
    absent: number
    unrecorded: number
  }
  responses: SessionResponseItem[]
}

interface SessionFormState {
  teamId: string
  title: string
  sessionType: SessionItem['session_type']
  scheduledAt: string
  durationMinutes: string
  location: string
  opponent: string
  description: string
}

interface ResponseViewerState {
  sessionId: number
  filter: SessionFilter
}

type UpcomingResponseFilter = 'all' | 'yes' | 'late' | 'no' | 'pending'
type CompletedAttendanceFilter = 'all' | 'present' | 'late' | 'absent' | 'unrecorded'
type SessionFilter = UpcomingResponseFilter | CompletedAttendanceFilter

const emptyForm: SessionFormState = {
  teamId: '',
  title: '',
  sessionType: 'practice',
  scheduledAt: '',
  durationMinutes: '90',
  location: '',
  opponent: '',
  description: '',
}

export default function CalendarPage() {
  const { role, token, isLoading } = useUserRole()
  const [sessions, setSessions] = useState<SessionItem[]>([])
  const [teams, setTeams] = useState<TeamInfo[]>([])
  const [pageLoading, setPageLoading] = useState(true)
  const [savingSessionId, setSavingSessionId] = useState<number | null>(null)
  const [savingAttendanceKey, setSavingAttendanceKey] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [isDialogOpen, setIsDialogOpen] = useState(false)
  const [editingSessionId, setEditingSessionId] = useState<number | null>(null)
  const [formData, setFormData] = useState<SessionFormState>(emptyForm)
  const [isSaving, setIsSaving] = useState(false)
  const [responseViewer, setResponseViewer] = useState<ResponseViewerState | null>(null)

  const canManageSessions = role === 'coach' || role === 'admin'
  const isEditing = editingSessionId !== null
  const selectedTeam = useMemo(
    () => teams.find((team) => String(team.id) === formData.teamId) ?? null,
    [formData.teamId, teams]
  )
  const visibleSessions = useMemo(() => {
    const upcoming = sessions
      .filter((session) => !isCompletedSession(session.scheduled_at))
      .sort(
        (left, right) =>
          new Date(left.scheduled_at).getTime() - new Date(right.scheduled_at).getTime()
      )

    const completed = sessions
      .filter((session) => isCompletedSession(session.scheduled_at))
      .sort(
        (left, right) =>
          new Date(right.scheduled_at).getTime() - new Date(left.scheduled_at).getTime()
      )

    return [...upcoming, ...completed]
  }, [sessions])
  const activeResponseSession = useMemo(
    () => sessions.find((session) => session.id === responseViewer?.sessionId) ?? null,
    [responseViewer, sessions]
  )
  const activeResponseEntries = useMemo(() => {
    if (!activeResponseSession || !responseViewer) {
      return []
    }

    return activeResponseSession.responses.filter((response) =>
      matchesSessionFilter(response, responseViewer.filter)
    )
  }, [activeResponseSession, responseViewer])

  useEffect(() => {
    if (!token || !role) {
      setPageLoading(false)
      return
    }

    let isCancelled = false

    async function loadSessions() {
      try {
        const [sessionsResponse, teamsResponse] = await Promise.all([
          apiRequest<{ results: SessionItem[] }>('/sessions/', { token }),
          canManageSessions
            ? apiRequest<{ results: TeamInfo[] }>('/teams/', { token })
            : Promise.resolve({ results: [] }),
        ])

        if (!isCancelled) {
          setSessions(sessionsResponse.results)
          setTeams(teamsResponse.results)
          setError(null)
        }
      } catch (err) {
        if (!isCancelled) {
          setError(err instanceof ApiError ? err.message : 'Unable to load sessions.')
        }
      } finally {
        if (!isCancelled) {
          setPageLoading(false)
        }
      }
    }

    void loadSessions()

    return () => {
      isCancelled = true
    }
  }, [canManageSessions, role, token])

  const reloadSessions = async (activeToken: string) => {
    const response = await apiRequest<{ results: SessionItem[] }>('/sessions/', { token: activeToken })
    setSessions(response.results)
  }

  const handleRsvp = async (sessionId: number, status: 'yes' | 'late' | 'no') => {
    if (!token) {
      return
    }

    setSavingSessionId(sessionId)
    try {
      await apiRequest(`/sessions/${sessionId}/rsvp/`, {
        method: 'POST',
        token,
        body: { status },
      })

      await reloadSessions(token)
      setError(null)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to update RSVP.')
    } finally {
      setSavingSessionId(null)
    }
  }

  const handleAttendanceUpdate = async (
    sessionId: number,
    playerId: number,
    status: 'present' | 'late' | 'absent'
  ) => {
    if (!token) {
      return
    }

    const key = `${sessionId}-${playerId}`
    setSavingAttendanceKey(key)
    try {
      await apiRequest(`/sessions/${sessionId}/attendance/`, {
        method: 'PATCH',
        token,
        body: {
          player_id: playerId,
          status,
        },
      })

      await reloadSessions(token)
      setError(null)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to update attendance.')
    } finally {
      setSavingAttendanceKey(null)
    }
  }

  const openResponseViewer = (sessionId: number, filter: SessionFilter) => {
    setResponseViewer({ sessionId, filter })
  }

  const handleResponseViewerChange = (open: boolean) => {
    if (!open) {
      setResponseViewer(null)
    }
  }

  const openCreateDialog = () => {
    setEditingSessionId(null)
    setFormData(emptyForm)
    setIsDialogOpen(true)
  }

  const openEditDialog = (session: SessionItem) => {
    setEditingSessionId(session.id)
    setFormData({
      teamId: String(session.team.id),
      title: session.title,
      sessionType: session.session_type,
      scheduledAt: toDateTimeLocalValue(session.scheduled_at),
      durationMinutes: String(session.duration_minutes),
      location: session.location,
      opponent: session.opponent,
      description: session.description,
    })
    setIsDialogOpen(true)
  }

  const handleDialogChange = (open: boolean) => {
    setIsDialogOpen(open)
    if (!open) {
      setEditingSessionId(null)
      setFormData(emptyForm)
    }
  }

  const handleSaveSession = async (event: React.FormEvent) => {
    event.preventDefault()

    if (!token) {
      return
    }

    setIsSaving(true)
    try {
      const response = await apiRequest<{ session: SessionItem }>(
        isEditing ? `/sessions/${editingSessionId}/` : '/sessions/',
        {
          method: isEditing ? 'PATCH' : 'POST',
          token,
          body: {
            ...(isEditing ? {} : { team_id: Number(formData.teamId) }),
            title: formData.title,
            session_type: formData.sessionType,
            scheduled_at: formData.scheduledAt,
            duration_minutes: Number(formData.durationMinutes),
            location: formData.location,
            opponent: formData.opponent,
            description: formData.description,
          },
        }
      )

      setSessions((current) => {
        const next = isEditing
          ? current.map((session) =>
              session.id === response.session.id ? response.session : session
            )
          : [...current, response.session]

        next.sort(
          (left, right) =>
            new Date(left.scheduled_at).getTime() - new Date(right.scheduled_at).getTime()
        )
        return next
      })
      setError(null)
      setFormData(emptyForm)
      setEditingSessionId(null)
      setIsDialogOpen(false)
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : isEditing
            ? 'Unable to update session.'
            : 'Unable to create session.'
      )
    } finally {
      setIsSaving(false)
    }
  }

  if (isLoading || pageLoading) {
    return (
      <div className="flex bg-background min-h-screen">
        <DashboardSidebar />
        <main className="flex-1 flex items-center justify-center">
          <p className="text-muted-foreground">{"Loading sessions..."}</p>
        </main>
      </div>
    )
  }

  return (
    <div className="flex bg-background min-h-screen">
      <DashboardSidebar />

      <main className="flex-1">
        <div className="border-b border-border bg-white dark:bg-slate-800 sticky top-0 z-40">
          <div className="px-8 py-6 flex items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <Link href="/dashboard" className="p-2 hover:bg-accent rounded-lg transition-colors">
                <ArrowLeft className="w-5 h-5 text-muted-foreground" />
              </Link>
              <div>
                <h1 className="text-3xl font-bold text-foreground">{"Calendar"}</h1>
                <p className="text-muted-foreground mt-1">
                  {role === 'player'
                    ? "Review your assigned sessions and submit your RSVP."
                    : "Manage session details and track player RSVP responses."}
                </p>
              </div>
            </div>

            {canManageSessions && (
              <Dialog open={isDialogOpen} onOpenChange={handleDialogChange}>
                <DialogTrigger asChild>
                  <Button className="gap-2" disabled={teams.length === 0} onClick={openCreateDialog}>
                    <Plus className="w-4 h-4" />
                    {"New Session"}
                  </Button>
                </DialogTrigger>
                <DialogContent className="max-w-2xl">
                  <DialogHeader>
                    <DialogTitle>{isEditing ? "Edit Session" : "Create Session"}</DialogTitle>
                    <DialogDescription>
                      {isEditing
                        ? 'Update the session details while keeping the same team assignment.'
                        : 'Publish a new practice, match, or friendly for one of your assigned teams.'}
                    </DialogDescription>
                  </DialogHeader>

                  <form onSubmit={handleSaveSession} className="space-y-4">
                    <div className="grid md:grid-cols-2 gap-4">
                      {isEditing ? (
                        <div className="space-y-2">
                          <Label>Team</Label>
                          <div className="min-h-9 rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground break-words">
                            {selectedTeam?.display_name ?? 'Assigned team'}
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-2">
                          <Label htmlFor="team">Team</Label>
                          <Select
                            value={formData.teamId}
                            onValueChange={(value) =>
                              setFormData((current) => ({
                                ...current,
                                teamId: value,
                              }))
                            }
                          >
                            <SelectTrigger id="team" className="w-full min-w-0">
                              <SelectValue placeholder={"Select a team"} />
                            </SelectTrigger>
                            <SelectContent>
                              {teams.map((team) => (
                                <SelectItem
                                  key={team.id}
                                  value={String(team.id)}
                                  className="whitespace-normal break-words"
                                >
                                  {team.display_name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      )}

                      <div className="space-y-2">
                        <Label htmlFor="session-type">{"Session Type"}</Label>
                        <Select
                          value={formData.sessionType}
                          onValueChange={(value: SessionItem['session_type']) =>
                            setFormData((current) => ({
                              ...current,
                              sessionType: value,
                            }))
                          }
                        >
                          <SelectTrigger id="session-type" className="w-full min-w-0">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="practice">Practice</SelectItem>
                            <SelectItem value="match">Match</SelectItem>
                            <SelectItem value="friendly">Friendly</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="title">Session Title</Label>
                      <Input
                        id="title"
                        value={formData.title}
                        onChange={(event) =>
                          setFormData((current) => ({
                            ...current,
                            title: event.target.value,
                          }))
                        }
                        placeholder="e.g., Team A Evening Practice"
                        required
                      />
                    </div>

                    <div className="grid md:grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label htmlFor="scheduled-at">Date & Time</Label>
                        <Input
                          id="scheduled-at"
                          type="datetime-local"
                          value={formData.scheduledAt}
                          onChange={(event) =>
                            setFormData((current) => ({
                              ...current,
                              scheduledAt: event.target.value,
                            }))
                          }
                          required
                        />
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="duration">Duration (minutes)</Label>
                        <Input
                          id="duration"
                          type="number"
                          min="1"
                          value={formData.durationMinutes}
                          onChange={(event) =>
                            setFormData((current) => ({
                              ...current,
                              durationMinutes: event.target.value,
                            }))
                          }
                          required
                        />
                      </div>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="location">Location</Label>
                      <Input
                        id="location"
                        value={formData.location}
                        onChange={(event) =>
                          setFormData((current) => ({
                            ...current,
                            location: event.target.value,
                          }))
                        }
                        placeholder="e.g., Main Gym"
                        required
                      />
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="opponent">Opponent</Label>
                      <Input
                        id="opponent"
                        value={formData.opponent}
                        onChange={(event) =>
                          setFormData((current) => ({
                            ...current,
                            opponent: event.target.value,
                          }))
                        }
                        placeholder="Optional match opponent"
                      />
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="description">Description</Label>
                      <Textarea
                        id="description"
                        rows={4}
                        value={formData.description}
                        onChange={(event) =>
                          setFormData((current) => ({
                            ...current,
                            description: event.target.value,
                          }))
                        }
                        placeholder="Add focus areas, logistics, or any coach notes."
                      />
                    </div>

                    <div className="flex justify-end gap-3 pt-4">
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => setIsDialogOpen(false)}
                        disabled={isSaving}
                      >
                        {"Cancel"}
                      </Button>
                      <Button type="submit" disabled={isSaving}>
                        {isSaving
                          ? isEditing
                            ? 'Saving...'
                            : 'Creating...'
                          : isEditing
                            ? "Save Changes"
                            : "Create Session"}
                      </Button>
                    </div>
                  </form>
                </DialogContent>
              </Dialog>
            )}
          </div>
        </div>

        <div className="p-8 space-y-6">
          {error && (
            <Card className="border-destructive/20 bg-destructive/5 p-4 text-destructive">
              {error}
            </Card>
          )}

          {sessions.length === 0 ? (
            <Card className="border border-border bg-white dark:bg-slate-800 p-8 text-center">
              <p className="text-muted-foreground">No sessions are available for this account.</p>
            </Card>
          ) : (
            visibleSessions.map((session) => (
              <Card key={session.id} className="border border-border bg-white dark:bg-slate-800 p-6">
                {(() => {
                  const completedSession = isCompletedSession(session.scheduled_at)
                  const filterButtons = completedSession
                    ? completedFilterOptions(session)
                    : upcomingFilterOptions(session)

                  return (
                <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(18rem,24rem)] xl:items-start">
                  <div className="min-w-0 space-y-4">
                    <div className="flex items-center gap-3 flex-wrap">
                      <h2 className="text-xl font-bold text-foreground">{session.title}</h2>
                      <Badge className={sessionTypeBadge(session.session_type)}>
                        {capitalize(session.session_type)}
                      </Badge>
                      {scheduleStatusBadge(session.scheduled_at)}
                    </div>

                    <div className="grid gap-3 text-sm text-muted-foreground md:grid-cols-2">
                      <div className="flex items-center gap-2">
                        <CalendarIcon className="w-4 h-4" />
                        <span>{formatDateTime(session.scheduled_at)}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <Clock className="w-4 h-4" />
                        <span>{session.duration_minutes} minutes</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <MapPin className="w-4 h-4" />
                        <span>{session.location}</span>
                      </div>
                      {session.opponent && (
                        <div className="flex items-center gap-2">
                          <Users className="w-4 h-4" />
                          <span>Opponent: {session.opponent}</span>
                        </div>
                      )}
                      <div className="flex items-center gap-2">
                        <Users className="w-4 h-4" />
                        <span>{session.team.display_name}</span>
                      </div>
                    </div>

                    {session.description && (
                      <p className="text-sm text-foreground rounded-lg border border-border bg-background p-4">
                        {session.description}
                      </p>
                    )}
                  </div>

                  {role === 'player' ? (
                    <div className="w-full rounded-lg border border-border bg-background p-4 xl:justify-self-end">
                      <p className="font-semibold text-foreground mb-2">
                        {completedSession ? 'Attendance Result' : 'Your RSVP'}
                      </p>
                      <div className="mb-3">
                        {completedSession
                          ? attendanceBadge(session.player_attendance_status)
                          : rsvpBadge(session.player_rsvp_status)}
                      </div>
                      {completedSession ? (
                        <p className="text-sm text-muted-foreground">
                          Completed sessions show the recorded attendance outcome instead of RSVP.
                        </p>
                      ) : (
                        <div className="grid gap-2 sm:grid-cols-3 xl:grid-cols-1 2xl:grid-cols-3">
                          <Button
                            size="sm"
                            className="w-full"
                            disabled={savingSessionId === session.id}
                            onClick={() => handleRsvp(session.id, 'yes')}
                          >
                            {"Attending"}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="w-full"
                            disabled={savingSessionId === session.id}
                            onClick={() => handleRsvp(session.id, 'late')}
                          >
                            {"Late"}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="w-full"
                            disabled={savingSessionId === session.id}
                            onClick={() => handleRsvp(session.id, 'no')}
                          >
                            {"Cannot Attend"}
                          </Button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="w-full rounded-lg border border-border bg-background p-4 xl:justify-self-end">
                      <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <p className="font-semibold text-foreground">
                          {completedSession ? 'Attendance Record' : 'RSVP Responses'}
                        </p>
                        <Button
                          variant="outline"
                          size="sm"
                          className="w-full sm:w-auto"
                          onClick={() => openEditDialog(session)}
                        >
                          {"Edit Session"}
                        </Button>
                      </div>
                      <div className="flex flex-wrap gap-2 mb-4">
                        {filterButtons.map((filterOption) => (
                          <Button
                            key={`${session.id}-${filterOption.value}`}
                            size="sm"
                            variant="outline"
                            className={cn(
                              'h-auto max-w-full whitespace-normal px-3 py-2 text-left',
                              filterOption.className
                            )}
                            onClick={() => openResponseViewer(session.id, filterOption.value)}
                          >
                            {filterOption.label}
                          </Button>
                        ))}
                      </div>
                      <p className="text-sm text-muted-foreground">
                        Select a status to review the matching players in a focused view.
                      </p>
                    </div>
                  )}
                </div>
                  )
                })()}
              </Card>
            ))
          )}
        </div>
      </main>

      <Dialog open={responseViewer !== null} onOpenChange={handleResponseViewerChange}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>
              {activeResponseSession
                ? `${activeResponseSession.title} · ${filterLabel(responseViewer?.filter ?? 'all')}`
                : 'Session Responses'}
            </DialogTitle>
            <DialogDescription>
              {activeResponseSession
                ? `Review ${filterLabel(responseViewer?.filter ?? 'all').toLowerCase()} players for ${activeResponseSession.team.display_name}.`
                : 'Review player session status.'}
            </DialogDescription>
          </DialogHeader>

          <div className="max-h-[70vh] space-y-3 overflow-y-auto pr-1">
            {activeResponseSession === null ? null : activeResponseEntries.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No players match this status for the selected session.
              </p>
            ) : (
              activeResponseEntries.map((response) => {
                const completedSession = isCompletedSession(activeResponseSession.scheduled_at)

                return (
                  <div
                    key={`${activeResponseSession.id}-${response.player_id}`}
                    className="rounded-lg border border-border bg-white p-4 space-y-3 dark:bg-slate-800"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-foreground">{response.player_name}</p>
                        <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                          <Phone className="w-3.5 h-3.5" />
                          <span>{response.player_phone || 'No player phone on file'}</span>
                        </div>
                      </div>
                      <div className="flex flex-col gap-2 sm:items-end">
                        {completedSession
                          ? attendanceBadge(response.attendance_status)
                          : rsvpBadge(response.status)}
                        {completedSession && (
                          <Select
                            value={response.attendance_status ?? undefined}
                            onValueChange={(value: 'present' | 'late' | 'absent') =>
                              handleAttendanceUpdate(activeResponseSession.id, response.player_id, value)
                            }
                            disabled={
                              savingAttendanceKey === `${activeResponseSession.id}-${response.player_id}`
                            }
                          >
                            <SelectTrigger className="h-8 w-full min-w-[148px] text-xs sm:w-[148px]">
                              <SelectValue placeholder="Set attendance" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="present">Present</SelectItem>
                              <SelectItem value="late">Late</SelectItem>
                              <SelectItem value="absent">Absent</SelectItem>
                            </SelectContent>
                          </Select>
                        )}
                      </div>
                    </div>

                    {completedSession && response.attendance_recorded_at && (
                      <p className="text-xs text-muted-foreground">
                        Recorded {formatDateTime(response.attendance_recorded_at)}
                      </p>
                    )}

                    <div className="rounded-md border border-orange-200 bg-orange-50 p-3 text-xs">
                      <div className="mb-1 flex items-center gap-2 text-orange-900">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        <span className="font-medium">
                          {completedSession ? 'Emergency Contact On File' : 'Emergency Contact'}
                        </span>
                      </div>
                      {response.emergency_contact ? (
                        <div className="space-y-1 text-orange-950">
                          <p>
                            {response.emergency_contact.name} • {response.emergency_contact.relationship}
                          </p>
                          <p>{response.emergency_contact.phone}</p>
                          {response.emergency_contact.alternate_phone && (
                            <p>Alternate: {response.emergency_contact.alternate_phone}</p>
                          )}
                        </div>
                      ) : (
                        <p className="text-orange-900">No emergency contact has been added yet.</p>
                      )}
                    </div>
                  </div>
                )
              })
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function sessionTypeBadge(type: SessionItem['session_type']) {
  switch (type) {
    case 'match':
      return 'bg-red-100 text-red-800 border-red-200'
    case 'friendly':
      return 'bg-green-100 text-green-800 border-green-200'
    default:
      return 'bg-blue-100 text-blue-800 border-blue-200'
  }
}

function scheduleStatusBadge(scheduledAt: string) {
  if (isCompletedSession(scheduledAt)) {
    return <Badge className="bg-green-100 text-green-800 border-green-200">Completed</Badge>
  }

  return <Badge className="bg-blue-100 text-blue-800 border-blue-200">Upcoming</Badge>
}

function attendanceBadge(status: SessionResponseItem['attendance_status']) {
  switch (status) {
    case 'present':
      return <Badge className="bg-green-100 text-green-800 border-green-200">Present</Badge>
    case 'late':
      return <Badge className="bg-orange-100 text-orange-800 border-orange-200">Late</Badge>
    case 'absent':
      return <Badge className="bg-red-100 text-red-800 border-red-200">Absent</Badge>
    default:
      return <Badge className="bg-slate-100 text-slate-800 border-slate-200">Not recorded</Badge>
  }
}

function matchesSessionFilter(response: SessionResponseItem, filter: SessionFilter) {
  if (filter === 'all') {
    return true
  }

  if (filter === 'yes' || filter === 'late' || filter === 'no' || filter === 'pending') {
    return response.status === filter
  }

  if (filter === 'unrecorded') {
    return response.attendance_status === null
  }

  return response.attendance_status === filter
}

function upcomingFilterOptions(session: SessionItem) {
  return [
    { value: 'all' as const, label: `All (${session.responses.length})`, className: '' },
    {
      value: 'yes' as const,
      label: `Attending (${session.response_summary.yes})`,
      className: 'border-green-200 text-green-800 hover:bg-green-50',
    },
    {
      value: 'late' as const,
      label: `Late (${session.response_summary.late})`,
      className: 'border-orange-200 text-orange-800 hover:bg-orange-50',
    },
    {
      value: 'no' as const,
      label: `Unavailable (${session.response_summary.no})`,
      className: 'border-red-200 text-red-800 hover:bg-red-50',
    },
    {
      value: 'pending' as const,
      label: `Pending (${session.response_summary.pending})`,
      className: 'border-blue-200 text-blue-800 hover:bg-blue-50',
    },
  ]
}

function completedFilterOptions(session: SessionItem) {
  return [
    { value: 'all' as const, label: `All (${session.responses.length})`, className: '' },
    {
      value: 'present' as const,
      label: `Present (${session.attendance_summary.present})`,
      className: 'border-green-200 text-green-800 hover:bg-green-50',
    },
    {
      value: 'late' as const,
      label: `Late (${session.attendance_summary.late})`,
      className: 'border-orange-200 text-orange-800 hover:bg-orange-50',
    },
    {
      value: 'absent' as const,
      label: `Absent (${session.attendance_summary.absent})`,
      className: 'border-red-200 text-red-800 hover:bg-red-50',
    },
    {
      value: 'unrecorded' as const,
      label: `Not Recorded (${session.attendance_summary.unrecorded})`,
      className: 'border-slate-300 text-slate-700 hover:bg-slate-50',
    },
  ]
}

function rsvpBadge(status: SessionItem['player_rsvp_status']) {
  switch (status) {
    case 'yes':
      return <Badge className="bg-green-100 text-green-800 border-green-200">Attending</Badge>
    case 'late':
      return <Badge className="bg-orange-100 text-orange-800 border-orange-200">Late</Badge>
    case 'no':
      return <Badge className="bg-red-100 text-red-800 border-red-200">Cannot attend</Badge>
    default:
      return <Badge className="bg-blue-100 text-blue-800 border-blue-200">Pending</Badge>
  }
}

function filterLabel(filter: SessionFilter) {
  switch (filter) {
    case 'yes':
      return 'Attending'
    case 'late':
      return 'Late'
    case 'no':
      return 'Unavailable'
    case 'pending':
      return 'Pending'
    case 'present':
      return 'Present'
    case 'absent':
      return 'Absent'
    case 'unrecorded':
      return 'Not Recorded'
    default:
      return 'All Players'
  }
}

function formatDateTime(value: string) {
  return new Date(value).toLocaleString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

function capitalize(value: string) {
  return value.charAt(0).toUpperCase() + value.slice(1)
}

function isCompletedSession(value: string) {
  return new Date(value).getTime() < Date.now()
}

function toDateTimeLocalValue(value: string) {
  const date = new Date(value)
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  const hours = String(date.getHours()).padStart(2, '0')
  const minutes = String(date.getMinutes()).padStart(2, '0')
  return `${year}-${month}-${day}T${hours}:${minutes}`
}
