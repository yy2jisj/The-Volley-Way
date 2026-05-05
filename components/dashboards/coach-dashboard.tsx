'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { AlertCircle, Calendar, ClipboardCheck, Clock, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import { useUserRole } from '@/hooks/use-user-role'
import { apiRequest, ApiError } from '@/lib/api'

interface TeamInfo {
  id: number
  name: string
  age_group: string
  display_name: string
  player_count: number
  coach_count: number
}

interface SessionItem {
  id: number
  title: string
  team: TeamInfo
  session_type: 'practice' | 'match' | 'friendly'
  scheduled_at: string
  duration_minutes: number
  location: string
  description: string
  player_rsvp_status: string | null
  response_summary: {
    yes: number
    late: number
    no: number
    pending: number
  }
}

interface RegistrationItem {
  id: number
  player: {
    id: number
    name: string
    email: string
  }
  team: TeamInfo
  status: 'complete' | 'incomplete' | 'pending'
  completed_documents: number
  total_documents: number
  notes: string
  updated_at: string
}

interface RegistrationsResponse {
  summary: {
    tracked_players: number
    complete: number
    incomplete: number
    pending: number
  }
  results: RegistrationItem[]
}

interface DashboardSummary {
  weekly_sessions_by_team: Array<{
    team: TeamInfo
    session_count: number
    sessions: SessionItem[]
  }>
  pending_attendance_submissions: Array<
    SessionItem & {
      roster_count: number
      recorded_count: number
      missing_count: number
    }
  >
  weekly_attendance_summary: {
    start: string
    end: string
    total_sessions: number
    completed_sessions: number
    pending_attendance_sessions: number
    present: number
    late: number
    absent: number
    total_records: number
    attendance_rate: number | null
    previous_attendance_rate: number | null
    attendance_rate_delta: number | null
    low_attendance_threshold: number
    low_attendance_teams: Array<{
      team: TeamInfo
      present: number
      late: number
      absent: number
      total: number
      attendance_rate: number | null
    }>
    insight: string
    team_breakdown: Array<{
      team: TeamInfo
      present: number
      late: number
      absent: number
      total: number
      attendance_rate: number | null
    }>
  } | null
}

export default function CoachDashboard() {
  const { token, isLoading: isAuthLoading } = useUserRole()
  const [teams, setTeams] = useState<TeamInfo[]>([])
  const [sessions, setSessions] = useState<SessionItem[]>([])
  const [registrations, setRegistrations] = useState<RegistrationsResponse | null>(null)
  const [summary, setSummary] = useState<DashboardSummary | null>(null)
  const [pageLoading, setPageLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!token) {
      setPageLoading(false)
      return
    }

    let cancelled = false

    async function loadDashboard() {
      setPageLoading(true)
      try {
        const [teamsResponse, sessionsResponse, registrationsResponse, summaryResponse] = await Promise.all([
          apiRequest<{ results: TeamInfo[] }>('/teams/', { token }),
          apiRequest<{ results: SessionItem[] }>('/sessions/', { token }),
          apiRequest<RegistrationsResponse>('/registrations/coach/', { token }),
          apiRequest<DashboardSummary>('/dashboard/summary/', { token }),
        ])

        if (!cancelled) {
          setTeams(teamsResponse.results)
          setSessions(sessionsResponse.results)
          setRegistrations(registrationsResponse)
          setSummary(summaryResponse)
          setError(null)
        }
      } catch (loadError) {
        if (!cancelled) {
          setError(loadError instanceof ApiError ? loadError.message : 'Unable to load dashboard data.')
        }
      } finally {
        if (!cancelled) {
          setPageLoading(false)
        }
      }
    }

    void loadDashboard()

    return () => {
      cancelled = true
    }
  }, [token])

  const upcomingSessions = useMemo(
    () =>
      sessions
        .filter((session) => new Date(session.scheduled_at).getTime() >= Date.now())
        .sort(
          (left, right) =>
            new Date(left.scheduled_at).getTime() - new Date(right.scheduled_at).getTime()
        ),
    [sessions]
  )

  const pendingRsvpCount = useMemo(
    () => upcomingSessions.reduce((total, session) => total + session.response_summary.pending, 0),
    [upcomingSessions]
  )

  const followUpRegistrations = useMemo(
    () =>
      (registrations?.results ?? [])
        .filter((registration) => registration.status !== 'complete')
        .sort(
          (left, right) =>
            new Date(right.updated_at).getTime() - new Date(left.updated_at).getTime()
        ),
    [registrations]
  )

  const nextSessionByTeamId = useMemo(() => {
    const mapping = new Map<number, SessionItem>()
    for (const session of upcomingSessions) {
      if (!mapping.has(session.team.id)) {
        mapping.set(session.team.id, session)
      }
    }
    return mapping
  }, [upcomingSessions])

  const kpis = [
    {
      label: 'Assigned Teams',
      value: String(teams.length),
      icon: <Users className="w-6 h-6" />,
      color: 'text-primary',
    },
    {
      label: 'Upcoming Sessions',
      value: String(upcomingSessions.length),
      icon: <Calendar className="w-6 h-6" />,
      color: 'text-blue-600',
    },
    {
      label: 'Pending RSVPs',
      value: String(pendingRsvpCount),
      icon: <Clock className="w-6 h-6" />,
      color: 'text-orange-600',
    },
    {
      label: 'Pending Attendance',
      value: String(summary?.pending_attendance_submissions.length ?? 0),
      icon: <ClipboardCheck className="w-6 h-6" />,
      color: 'text-red-600',
    },
    {
      label: 'Registration Follow-up',
      value: String((registrations?.summary.incomplete ?? 0) + (registrations?.summary.pending ?? 0)),
      icon: <AlertCircle className="w-6 h-6" />,
      color: 'text-red-600',
    },
  ]

  if (isAuthLoading || pageLoading) {
    return (
      <>
        <div className="border-b border-border bg-white dark:bg-slate-800 sticky top-0 z-40">
          <div className="px-8 py-6">
            <h1 className="text-3xl font-bold text-foreground">{"Coach Dashboard"}</h1>
            <p className="text-muted-foreground mt-1">{"Manage your teams and players"}</p>
          </div>
        </div>

        <div className="p-8">
          <Card className="border border-border bg-white dark:bg-slate-800 p-8 text-center">
            <p className="text-muted-foreground">{"Loading dashboard..."}</p>
          </Card>
        </div>
      </>
    )
  }

  return (
    <>
      <div className="border-b border-border bg-white dark:bg-slate-800 sticky top-0 z-40">
        <div className="px-8 py-6">
          <h1 className="text-3xl font-bold text-foreground">{"Coach Dashboard"}</h1>
          <p className="text-muted-foreground mt-1">{"Manage your assigned teams and operational follow-up."}</p>
        </div>
      </div>

      <div className="p-8 space-y-8">
        {error ? (
          <Card className="border-destructive/20 bg-destructive/5 p-4 text-destructive">{error}</Card>
        ) : null}

        <div className="grid md:grid-cols-3 gap-4">
          <Button asChild variant="outline" className="w-full gap-2 h-20 flex flex-col justify-center">
            <Link href="/dashboard/calendar">
              <Calendar className="w-5 h-5" />
              {"Manage Sessions"}
            </Link>
          </Button>
          <Button asChild variant="outline" className="w-full gap-2 h-20 flex flex-col justify-center">
            <Link href="/dashboard/calendar">
              <Clock className="w-5 h-5" />
              Review RSVP
            </Link>
          </Button>
          <Button asChild variant="outline" className="w-full gap-2 h-20 flex flex-col justify-center">
            <Link href="/dashboard/registrations">
              <AlertCircle className="w-5 h-5" />
              {"Check Registrations"}
            </Link>
          </Button>
        </div>

        <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-4">
          {kpis.map((kpi) => (
            <Card key={kpi.label} className="border border-border bg-white dark:bg-slate-800 p-6">
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-xs text-muted-foreground uppercase tracking-wide font-semibold">
                    {kpi.label}
                  </p>
                  <p className="text-2xl font-bold text-foreground mt-2">{kpi.value}</p>
                </div>
                <div className={kpi.color}>{kpi.icon}</div>
              </div>
            </Card>
          ))}
        </div>

        <div className="grid xl:grid-cols-2 gap-6">
          <Card className="border border-border bg-white dark:bg-slate-800 p-6 xl:col-span-2">
            <div className="mb-5 flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold text-foreground">Weekly Attendance Summary</h3>
                <p className="text-sm text-muted-foreground">
                  {summary?.weekly_attendance_summary
                    ? `${formatShortDate(summary.weekly_attendance_summary.start)} - ${formatShortDate(summary.weekly_attendance_summary.end)} for assigned teams.`
                    : 'Current week for assigned teams.'}
                </p>
              </div>
              <Button asChild variant="outline" size="sm">
                <Link href="/dashboard/calendar">Record Attendance</Link>
              </Button>
            </div>

            {summary?.weekly_attendance_summary ? (
              <div className="space-y-5">
                <div className="grid gap-4 md:grid-cols-5">
                  <SummaryMetric
                    label="Sessions"
                    value={String(summary.weekly_attendance_summary.total_sessions)}
                  />
                  <SummaryMetric
                    label="Completed"
                    value={String(summary.weekly_attendance_summary.completed_sessions)}
                  />
                  <SummaryMetric
                    label="Pending Attendance"
                    value={String(summary.weekly_attendance_summary.pending_attendance_sessions)}
                  />
                  <SummaryMetric
                    label="Attendance Rate"
                    value={formatPercent(summary.weekly_attendance_summary.attendance_rate)}
                  />
                  <SummaryMetric
                    label="Trend"
                    value={formatDelta(summary.weekly_attendance_summary.attendance_rate_delta)}
                    accent={trendAccent(summary.weekly_attendance_summary.attendance_rate_delta)}
                  />
                </div>
                <div className="grid gap-4 md:grid-cols-3">
                  <SummaryMetric
                    label="Present"
                    value={String(summary.weekly_attendance_summary.present)}
                    accent="text-green-600"
                  />
                  <SummaryMetric
                    label="Late"
                    value={String(summary.weekly_attendance_summary.late)}
                    accent="text-orange-600"
                  />
                  <SummaryMetric
                    label="Absent"
                    value={String(summary.weekly_attendance_summary.absent)}
                    accent="text-red-600"
                  />
                </div>
                <div className="rounded-lg border border-primary/20 bg-primary/5 p-4">
                  <div className="flex items-start gap-3">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    <div>
                      <p className="text-sm font-semibold text-foreground">Weekly pattern insight</p>
                      <p className="mt-1 text-sm leading-6 text-muted-foreground">
                        {summary.weekly_attendance_summary.insight}
                      </p>
                    </div>
                  </div>
                </div>
                {summary.weekly_attendance_summary.low_attendance_teams.length > 0 ? (
                  <div className="rounded-lg border border-border bg-background p-4">
                    <div className="mb-3 flex items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold text-foreground">Teams below attendance target</p>
                        <p className="text-xs text-muted-foreground">
                          Target: {formatPercent(summary.weekly_attendance_summary.low_attendance_threshold)}
                        </p>
                      </div>
                      <Badge variant="outline" className="border-primary/30 text-primary">
                        {summary.weekly_attendance_summary.low_attendance_teams.length} flagged
                      </Badge>
                    </div>
                    <div className="space-y-2">
                      {summary.weekly_attendance_summary.low_attendance_teams.slice(0, 3).map((item) => (
                        <div key={item.team.id} className="flex items-center justify-between gap-3 text-sm">
                          <span className="font-medium text-foreground">{item.team.display_name}</span>
                          <span className="text-muted-foreground">
                            {formatPercent(item.attendance_rate)} · {item.absent} absent
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
                {summary.weekly_attendance_summary.team_breakdown.length > 0 ? (
                  <div className="grid gap-3 md:grid-cols-2">
                    {summary.weekly_attendance_summary.team_breakdown.map((item) => (
                      <div key={item.team.id} className="rounded-lg border border-border bg-background p-4 text-sm">
                        <div className="flex items-center justify-between gap-3">
                          <p className="font-semibold text-foreground">{item.team.display_name}</p>
                          <Badge variant="outline">{formatPercent(item.attendance_rate)}</Badge>
                        </div>
                        <p className="mt-2 text-muted-foreground">
                          {item.present} present, {item.late} late, {item.absent} absent
                        </p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <EmptyState message="No attendance records have been submitted for this week yet." />
                )}
              </div>
            ) : (
              <EmptyState message="No weekly attendance data is available yet." />
            )}
          </Card>

          <Card className="border border-border bg-white dark:bg-slate-800 p-6">
            <div className="mb-5 flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold text-foreground">Weekly Session Summary</h3>
                <p className="text-sm text-muted-foreground">Next 7 days for assigned teams.</p>
              </div>
              <Button asChild variant="outline" size="sm">
                <Link href="/dashboard/assistant">Ask Assistant</Link>
              </Button>
            </div>

            {summary?.weekly_sessions_by_team.length ? (
              <div className="space-y-3">
                {summary.weekly_sessions_by_team.map((teamSummary) => (
                  <div key={teamSummary.team.id} className="rounded-lg border border-border bg-background p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-semibold text-foreground">{teamSummary.team.display_name}</p>
                        <p className="text-sm text-muted-foreground">
                          {teamSummary.session_count} session{teamSummary.session_count === 1 ? '' : 's'} scheduled
                        </p>
                      </div>
                    </div>
                    <div className="mt-3 space-y-2">
                      {teamSummary.sessions.slice(0, 3).map((session) => (
                        <p key={session.id} className="text-sm text-muted-foreground">
                          {formatDateTime(session.scheduled_at)} · {session.title} at {session.location}
                        </p>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState message="No assigned-team sessions are scheduled for the next 7 days." />
            )}
          </Card>

          <Card className="border border-border bg-white dark:bg-slate-800 p-6">
            <div className="mb-5 flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold text-foreground">Pending Attendance</h3>
                <p className="text-sm text-muted-foreground">Completed sessions missing player records.</p>
              </div>
              <Button asChild variant="outline" size="sm">
                <Link href="/dashboard/calendar">Open Calendar</Link>
              </Button>
            </div>

            {summary?.pending_attendance_submissions.length ? (
              <div className="space-y-3">
                {summary.pending_attendance_submissions.slice(0, 5).map((session) => (
                  <div key={session.id} className="rounded-lg border border-border bg-background p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-semibold text-foreground">{session.title}</p>
                        <p className="text-sm text-muted-foreground">
                          {session.team.display_name} · {formatDateTime(session.scheduled_at)}
                        </p>
                      </div>
                      <Badge className="bg-red-100 text-red-800 border-red-200">
                        {session.missing_count} missing
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState message="All completed sessions have attendance recorded." />
            )}
          </Card>
        </div>

        <div className="grid xl:grid-cols-[1.1fr_0.9fr] gap-6">
          <Card className="border border-border bg-white dark:bg-slate-800 p-8">
            <div className="flex items-center justify-between mb-6">
              <div>
                <h3 className="text-xl font-bold text-foreground">My Teams</h3>
                <p className="text-sm text-muted-foreground mt-1">
                  Team roster coverage and next scheduled sessions.
                </p>
              </div>
              <Button asChild variant="outline" size="sm">
                <Link href="/dashboard/teams">Manage Teams</Link>
              </Button>
            </div>

            {teams.length === 0 ? (
              <EmptyState message="No teams are assigned to this coach yet." />
            ) : (
              <div className="space-y-4">
                {teams.map((team) => {
                  const nextSession = nextSessionByTeamId.get(team.id)

                  return (
                    <div key={team.id} className="rounded-lg border border-border bg-background p-5">
                      <div className="flex items-start justify-between gap-4">
                        <div className="min-w-0 flex-1">
                          <h4 className="font-bold text-foreground text-lg break-words">
                            {team.display_name}
                          </h4>
                          <p className="text-sm text-muted-foreground break-words">
                            {team.player_count} players assigned
                          </p>
                        </div>
                        <Button asChild variant="outline" size="sm" className="shrink-0">
                          <Link href={`/dashboard/teams/${team.id}`}>Open Roster</Link>
                        </Button>
                      </div>

                      <div className="grid md:grid-cols-2 gap-4 mt-4 text-sm">
                        <div className="rounded-lg border border-border bg-white dark:bg-slate-800 p-4">
                          <p className="text-muted-foreground">Next Session</p>
                          <p className="font-medium text-foreground mt-1">
                            {nextSession ? formatDateTime(nextSession.scheduled_at) : 'No upcoming session'}
                          </p>
                          {nextSession ? (
                            <p className="text-muted-foreground mt-1">
                              {nextSession.title} at {nextSession.location}
                            </p>
                          ) : null}
                        </div>
                        <div className="rounded-lg border border-border bg-white dark:bg-slate-800 p-4">
                          <p className="text-muted-foreground">RSVP Status</p>
                          <p className="font-medium text-foreground mt-1">
                            {nextSession
                              ? `${nextSession.response_summary.yes} attending, ${nextSession.response_summary.late} late, ${nextSession.response_summary.pending} pending`
                              : 'No RSVP data yet'}
                          </p>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </Card>

          <Card className="border border-border bg-white dark:bg-slate-800 p-8">
            <div className="flex items-center justify-between mb-6">
              <div>
                <h3 className="text-xl font-bold text-foreground">Registration Follow-up</h3>
                <p className="text-sm text-muted-foreground mt-1">
                  Players on your teams who still need registration work.
                </p>
              </div>
              <Button asChild variant="outline" size="sm">
                <Link href="/dashboard/registrations">Open Tracking</Link>
              </Button>
            </div>

            {followUpRegistrations.length === 0 ? (
              <EmptyState message="All tracked registrations are complete." />
            ) : (
              <div className="space-y-4">
                {followUpRegistrations.slice(0, 6).map((registration) => {
                  const progress = registration.total_documents
                    ? Math.round(
                        (registration.completed_documents / registration.total_documents) * 100
                      )
                    : 0

                  return (
                    <div key={registration.id} className="rounded-lg border border-border bg-background p-4">
                      <div className="flex items-start justify-between gap-3 mb-3">
                        <div>
                          <p className="font-semibold text-foreground">{registration.player.name}</p>
                          <p className="text-sm text-muted-foreground">{registration.team.display_name}</p>
                        </div>
                        {registrationStatusBadge(registration.status)}
                      </div>
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-sm">
                          <span className="text-muted-foreground">Document completion</span>
                          <span className="font-medium text-foreground">
                            {registration.completed_documents}/{registration.total_documents}
                          </span>
                        </div>
                        <Progress value={progress} />
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </Card>
        </div>

        <Card className="border border-border bg-white dark:bg-slate-800 p-8">
          <div className="flex items-center justify-between mb-6">
            <h3 className="text-xl font-bold text-foreground">Upcoming Sessions</h3>
            <Button asChild variant="outline" size="sm">
              <Link href="/dashboard/calendar">Manage Schedule</Link>
            </Button>
          </div>

          {upcomingSessions.length === 0 ? (
            <EmptyState message="No upcoming sessions are scheduled yet." />
          ) : (
            <div className="space-y-3">
              {upcomingSessions.slice(0, 5).map((session) => (
                <div key={session.id} className="rounded-lg border border-border bg-background p-4">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <p className="font-semibold text-foreground">
                        {session.team.display_name} • {session.title}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {formatDateTime(session.scheduled_at)} at {session.location}
                      </p>
                    </div>
                    <div className="text-right text-sm">
                      <p className="font-medium text-foreground">
                        {session.response_summary.yes} attending
                      </p>
                      <p className="text-orange-700">
                        {session.response_summary.late} late
                      </p>
                      <p className="text-muted-foreground">
                        {session.response_summary.pending} pending
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </>
  )
}

function registrationStatusBadge(status: RegistrationItem['status']) {
  switch (status) {
    case 'complete':
      return <Badge className="bg-green-100 text-green-800 border-green-200">Complete</Badge>
    case 'pending':
      return <Badge className="bg-blue-100 text-blue-800 border-blue-200">Pending</Badge>
    default:
      return <Badge className="bg-orange-100 text-orange-800 border-orange-200">Incomplete</Badge>
  }
}

function EmptyState({ message }: { message: string }) {
  return (
    <div className="rounded-lg border border-border bg-background p-8 text-center">
      <p className="text-muted-foreground">{message}</p>
    </div>
  )
}

function SummaryMetric({
  label,
  value,
  accent = 'text-foreground',
}: {
  label: string
  value: string
  accent?: string
}) {
  return (
    <div className="rounded-lg border border-border bg-background p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={`mt-2 text-2xl font-bold ${accent}`}>{value}</p>
    </div>
  )
}

function formatShortDate(value: string) {
  return new Date(value).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  })
}

function formatPercent(value: number | null) {
  return value === null ? 'No data' : `${Math.round(value * 100)}%`
}

function formatDelta(value: number | null) {
  if (value === null) {
    return 'No trend'
  }
  const points = Math.round(value * 100)
  if (points === 0) {
    return 'Flat'
  }
  return `${points > 0 ? '+' : ''}${points} pts`
}

function trendAccent(value: number | null) {
  if (value === null || value === 0) {
    return 'text-foreground'
  }
  return value > 0 ? 'text-green-600' : 'text-red-600'
}

function formatDateTime(value: string) {
  return new Date(value).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}
