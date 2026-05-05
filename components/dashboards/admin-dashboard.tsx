'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { AlertCircle, Calendar, ClipboardCheck, Shield, Users } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { useUserRole } from '@/hooks/use-user-role'
import { apiRequest, ApiError, type ApiUser } from '@/lib/api'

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

interface AssignedTeam {
  team_id: number
  team_name: string
  team_display_name: string
  assignment_role: 'player' | 'coach'
}

interface ManagedUser extends ApiUser {
  assigned_teams: AssignedTeam[]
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
  attendance_trends: {
    attendance_rate: number | null
    attended: number
    late: number
    absent: number
    total: number
  }
  coach_workload: Array<{
    coach: {
      id: number
      name: string
      email: string
    }
    team_count: number
    session_count: number
  }>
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
  weekly_registration_summary: {
    start: string
    end: string
    tracked_players: number
    complete: number
    incomplete: number
    pending: number
    follow_up_total: number
    weekly_follow_up_total: number
    by_team: Array<{
      team: TeamInfo
      complete: number
      incomplete: number
      pending: number
      total: number
      follow_up_total: number
    }>
    weekly_follow_up_by_team: Array<{
      team: TeamInfo
      complete: number
      incomplete: number
      pending: number
      total: number
      follow_up_total: number
    }>
    insight: string
  } | null
}

export default function AdminDashboard() {
  const { token, isLoading: isAuthLoading } = useUserRole()
  const [teams, setTeams] = useState<TeamInfo[]>([])
  const [sessions, setSessions] = useState<SessionItem[]>([])
  const [registrations, setRegistrations] = useState<RegistrationsResponse | null>(null)
  const [users, setUsers] = useState<ManagedUser[]>([])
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
        const [teamsResponse, sessionsResponse, registrationsResponse, usersResponse, summaryResponse] =
          await Promise.all([
            apiRequest<{ results: TeamInfo[] }>('/teams/', { token }),
            apiRequest<{ results: SessionItem[] }>('/sessions/', { token }),
            apiRequest<RegistrationsResponse>('/admin/registrations/', { token }),
            apiRequest<{ results: ManagedUser[] }>('/admin/users/', { token }),
            apiRequest<DashboardSummary>('/dashboard/summary/', { token }),
          ])

        if (!cancelled) {
          setTeams(teamsResponse.results)
          setSessions(sessionsResponse.results)
          setRegistrations(registrationsResponse)
          setUsers(usersResponse.results)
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

  const playerCount = useMemo(
    () => users.filter((user) => user.role === 'player').length,
    [users]
  )

  const coachesByTeamId = useMemo(() => {
    const mapping = new Map<number, string[]>()

    for (const user of users) {
      if (user.role !== 'coach') {
        continue
      }

      for (const assignment of user.assigned_teams) {
        if (assignment.assignment_role !== 'coach') {
          continue
        }

        const current = mapping.get(assignment.team_id) ?? []
        current.push(user.display_name)
        mapping.set(assignment.team_id, current)
      }
    }

    return mapping
  }, [users])

  const nextSessionByTeamId = useMemo(() => {
    const mapping = new Map<number, SessionItem>()
    for (const session of upcomingSessions) {
      if (!mapping.has(session.team.id)) {
        mapping.set(session.team.id, session)
      }
    }
    return mapping
  }, [upcomingSessions])

  const registrationsByTeamId = useMemo(() => {
    const mapping = new Map<number, { complete: number; incomplete: number; pending: number; total: number }>()

    for (const registration of registrations?.results ?? []) {
      const current = mapping.get(registration.team.id) ?? {
        complete: 0,
        incomplete: 0,
        pending: 0,
        total: 0,
      }
      current.total += 1
      current[registration.status] += 1
      mapping.set(registration.team.id, current)
    }

    return mapping
  }, [registrations])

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

  const upcomingVolumeByTeam = useMemo(() => {
    const summaryByTeamId = new Map(
      (summary?.weekly_sessions_by_team ?? []).map((item) => [item.team.id, item])
    )

    return teams
      .map((team) => {
        const teamSummary = summaryByTeamId.get(team.id)
        return {
          team,
          session_count: teamSummary?.session_count ?? 0,
          sessions: teamSummary?.sessions ?? [],
        }
      })
      .sort((left, right) => right.session_count - left.session_count || left.team.display_name.localeCompare(right.team.display_name))
  }, [summary, teams])

  const maxUpcomingTeamLoad = upcomingVolumeByTeam[0]?.session_count ?? 0
  const minUpcomingTeamLoad = upcomingVolumeByTeam.length
    ? upcomingVolumeByTeam[upcomingVolumeByTeam.length - 1].session_count
    : 0
  const sessionLoadInsight =
    upcomingVolumeByTeam.length === 0
      ? 'No teams are available yet.'
      : maxUpcomingTeamLoad === 0
        ? 'No upcoming sessions are scheduled for the next 7 days.'
        : maxUpcomingTeamLoad - minUpcomingTeamLoad >= 2
          ? `${upcomingVolumeByTeam[0].team.display_name} has the highest upcoming load with ${maxUpcomingTeamLoad} sessions.`
          : 'Upcoming sessions are evenly distributed across teams for the next 7 days.'

  const registrationFollowUpByTeam = useMemo(() => {
    const mapping = new Map<
      number,
      { team: TeamInfo; incomplete: number; pending: number; total: number }
    >()

    for (const registration of followUpRegistrations) {
      const current = mapping.get(registration.team.id) ?? {
        team: registration.team,
        incomplete: 0,
        pending: 0,
        total: 0,
      }
      current.total += 1
      if (registration.status === 'incomplete') {
        current.incomplete += 1
      }
      if (registration.status === 'pending') {
        current.pending += 1
      }
      mapping.set(registration.team.id, current)
    }

    return [...mapping.values()].sort((left, right) => right.total - left.total || left.team.display_name.localeCompare(right.team.display_name))
  }, [followUpRegistrations])

  const weeklyAttendanceSummary = summary?.weekly_attendance_summary ?? null
  const weeklyRegistrationSummary = summary?.weekly_registration_summary ?? null

  const kpis = [
    {
      label: 'Teams',
      value: String(teams.length),
      icon: <Users className="w-6 h-6" />,
      color: 'text-primary',
    },
    {
      label: 'Upcoming Sessions',
      value: String(summary?.weekly_sessions_by_team.reduce((total, team) => total + team.session_count, 0) ?? upcomingSessions.length),
      icon: <Calendar className="w-6 h-6" />,
      color: 'text-blue-600',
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
      color: 'text-orange-600',
    },
    {
      label: 'Total Players',
      value: String(playerCount),
      icon: <Shield className="w-6 h-6" />,
      color: 'text-green-600',
    },
  ]

  if (isAuthLoading || pageLoading) {
    return (
      <>
        <div className="border-b border-border bg-white dark:bg-slate-800 sticky top-0 z-40">
          <div className="px-8 py-6">
            <h1 className="text-3xl font-bold text-foreground">{"Club Management"}</h1>
            <p className="text-muted-foreground mt-1">{"Oversee all teams and manage club operations."}</p>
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
          <h1 className="text-3xl font-bold text-foreground">{"Club Management"}</h1>
          <p className="text-muted-foreground mt-1">{"Oversee teams, registrations, and operational readiness."}</p>
        </div>
      </div>

      <div className="p-8 space-y-8">
        {error ? (
          <Card className="border-destructive/20 bg-destructive/5 p-4 text-destructive">{error}</Card>
        ) : null}

        <div className="grid md:grid-cols-3 gap-4">
          <Button asChild variant="outline" className="w-full gap-2 h-20 flex flex-col justify-center">
            <Link href="/dashboard/teams">
              <Users className="w-5 h-5" />
              {"Manage Teams"}
            </Link>
          </Button>
          <Button asChild variant="outline" className="w-full gap-2 h-20 flex flex-col justify-center">
            <Link href="/dashboard/users">
              <Shield className="w-5 h-5" />
              {"Manage Users"}
            </Link>
          </Button>
          <Button asChild variant="outline" className="w-full gap-2 h-20 flex flex-col justify-center">
            <Link href="/dashboard/registrations">
              <AlertCircle className="w-5 h-5" />
              {"Registrations"}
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

        <div className="grid xl:grid-cols-3 gap-6">
          <Card className="border border-border bg-white dark:bg-slate-800 p-6">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-foreground">Upcoming Session Volume</h3>
                <p className="text-sm text-muted-foreground mt-1">Next 7 days across teams.</p>
              </div>
              <Badge variant="outline" className="border-primary/30 text-primary">
                {maxUpcomingTeamLoad} max
              </Badge>
            </div>
            <div className="mt-4 rounded-lg border border-primary/20 bg-primary/5 p-4 text-sm text-muted-foreground">
              {sessionLoadInsight}
            </div>
            <div className="mt-4 space-y-3">
              {upcomingVolumeByTeam.length === 0 ? (
                <p className="text-sm text-muted-foreground">No teams have been created yet.</p>
              ) : (
                upcomingVolumeByTeam.map((item) => {
                  const width = maxUpcomingTeamLoad ? Math.round((item.session_count / maxUpcomingTeamLoad) * 100) : 0

                  return (
                    <div key={item.team.id} className="space-y-2">
                      <div className="flex items-center justify-between gap-3 text-sm">
                        <span className="font-medium text-foreground">{item.team.display_name}</span>
                        <span className="text-muted-foreground">
                          {item.session_count} session{item.session_count === 1 ? '' : 's'}
                        </span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-primary/10">
                        <div className="h-full rounded-full bg-primary" style={{ width: `${width}%` }} />
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </Card>

          <Card className="border border-border bg-white dark:bg-slate-800 p-6">
            <h3 className="text-lg font-bold text-foreground">Weekly Attendance Summary</h3>
            <p className="text-sm text-muted-foreground mt-1">
              {weeklyAttendanceSummary
                ? `${formatShortDate(weeklyAttendanceSummary.start)} - ${formatShortDate(weeklyAttendanceSummary.end)} across this club.`
                : 'Current week across this club.'}
            </p>
            {weeklyAttendanceSummary ? (
              <div className="mt-5 space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <SummaryPill label="Sessions" value={String(weeklyAttendanceSummary.total_sessions)} />
                  <SummaryPill label="Completed" value={String(weeklyAttendanceSummary.completed_sessions)} />
                  <SummaryPill label="Attendance Rate" value={formatPercent(weeklyAttendanceSummary.attendance_rate)} />
                  <SummaryPill label="Pending Records" value={String(weeklyAttendanceSummary.pending_attendance_sessions)} />
                </div>
                <div className="rounded-lg border border-primary/20 bg-primary/5 p-4 text-sm text-muted-foreground">
                  {weeklyAttendanceSummary.insight}
                </div>
                <div className="flex flex-wrap gap-2 text-sm">
                  <Badge variant="outline" className="border-green-200 text-green-700">
                    {weeklyAttendanceSummary.present} present
                  </Badge>
                  <Badge variant="outline" className="border-red-200 text-red-700">
                    {weeklyAttendanceSummary.absent} absent
                  </Badge>
                  <Badge variant="outline" className="border-blue-200 text-blue-700">
                    {weeklyAttendanceSummary.low_attendance_teams.length} low-attendance teams
                  </Badge>
                </div>
              </div>
            ) : (
              <p className="mt-5 text-sm text-muted-foreground">No weekly attendance data is available yet.</p>
            )}
          </Card>

          <Card className="border border-border bg-white dark:bg-slate-800 p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-foreground">Weekly Registration Status</h3>
                <p className="text-sm text-muted-foreground mt-1">
                  {weeklyRegistrationSummary
                    ? `${formatShortDate(weeklyRegistrationSummary.start)} - ${formatShortDate(weeklyRegistrationSummary.end)} across all teams.`
                    : 'Current week across all teams.'}
                </p>
              </div>
              <Badge variant="outline" className="border-orange-200 text-orange-700">
                {weeklyRegistrationSummary?.follow_up_total ?? 0} follow-up
              </Badge>
            </div>
            {weeklyRegistrationSummary ? (
              <div className="mt-5 space-y-4">
                <div className="grid grid-cols-3 gap-3">
                  <SummaryPill label="Complete" value={String(weeklyRegistrationSummary.complete)} />
                  <SummaryPill label="Incomplete" value={String(weeklyRegistrationSummary.incomplete)} />
                  <SummaryPill label="Pending" value={String(weeklyRegistrationSummary.pending)} />
                </div>
                <div className="rounded-lg border border-primary/20 bg-primary/5 p-4 text-sm text-muted-foreground">
                  {weeklyRegistrationSummary.insight}
                </div>
                <div className="space-y-2">
                  {(weeklyRegistrationSummary.weekly_follow_up_by_team.length
                    ? weeklyRegistrationSummary.weekly_follow_up_by_team
                    : weeklyRegistrationSummary.by_team
                  )
                    .filter((item) => item.follow_up_total > 0)
                    .slice(0, 4)
                    .map((item) => (
                      <div key={item.team.id} className="flex items-center justify-between gap-3 rounded-lg border border-border bg-background p-3 text-sm">
                        <span className="font-medium text-foreground">{item.team.display_name}</span>
                        <span className="text-muted-foreground">
                          {item.incomplete} incomplete - {item.pending} pending
                        </span>
                      </div>
                    ))}
                </div>
              </div>
            ) : (
              <p className="mt-5 text-sm text-muted-foreground">No registration summary is available yet.</p>
            )}
          </Card>
        </div>

        <div className="grid xl:grid-cols-3 gap-6">
          <Card className="border border-border bg-white dark:bg-slate-800 p-6">
            <h3 className="text-lg font-bold text-foreground">Attendance Trend</h3>
            <p className="text-sm text-muted-foreground mt-1">Last 30 days across this club.</p>
            <div className="mt-5">
              <p className="text-3xl font-bold text-foreground">
                {summary?.attendance_trends.attendance_rate !== null && summary?.attendance_trends.attendance_rate !== undefined
                  ? `${Math.round(summary.attendance_trends.attendance_rate * 100)}%`
                  : 'No data'}
              </p>
              <p className="text-sm text-muted-foreground mt-2">
                {summary?.attendance_trends.attended ?? 0} attended · {summary?.attendance_trends.absent ?? 0} absent
              </p>
            </div>
          </Card>

          <Card className="border border-border bg-white dark:bg-slate-800 p-6">
            <h3 className="text-lg font-bold text-foreground">Coach Workload</h3>
            <p className="text-sm text-muted-foreground mt-1">Sessions by coach for the next 7 days.</p>
            <div className="mt-4 space-y-3">
              {summary?.coach_workload.length ? (
                summary.coach_workload.slice(0, 4).map((item) => (
                  <div key={item.coach.id} className="flex items-center justify-between rounded-lg border border-border bg-background p-3 text-sm">
                    <span className="font-medium text-foreground">{item.coach.name}</span>
                    <span className="text-muted-foreground">{item.session_count} sessions</span>
                  </div>
                ))
              ) : (
                <p className="text-sm text-muted-foreground">No coach sessions are scheduled.</p>
              )}
            </div>
          </Card>

          <Card className="border border-border bg-white dark:bg-slate-800 p-6">
            <h3 className="text-lg font-bold text-foreground">Pending Attendance</h3>
            <p className="text-sm text-muted-foreground mt-1">Completed sessions missing records.</p>
            <div className="mt-4 space-y-3">
              {summary?.pending_attendance_submissions.length ? (
                summary.pending_attendance_submissions.slice(0, 4).map((session) => (
                  <div key={session.id} className="rounded-lg border border-border bg-background p-3 text-sm">
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-medium text-foreground">{session.title}</span>
                      <Badge className="bg-red-100 text-red-800 border-red-200">
                        {session.missing_count} missing
                      </Badge>
                    </div>
                    <p className="text-muted-foreground mt-1">{session.team.display_name}</p>
                  </div>
                ))
              ) : (
                <p className="text-sm text-muted-foreground">All completed sessions have attendance recorded.</p>
              )}
            </div>
          </Card>
        </div>

        <div className="grid xl:grid-cols-[1.1fr_0.9fr] gap-6">
          <Card className="border border-border bg-white dark:bg-slate-800 p-8">
            <div className="flex items-center justify-between mb-6">
              <div>
                <h3 className="text-xl font-bold text-foreground">All Teams</h3>
                <p className="text-sm text-muted-foreground mt-1">
                  Current roster size, coach assignments, and next scheduled session.
                </p>
              </div>
              <Button asChild variant="outline" size="sm">
                <Link href="/dashboard/teams">Open Teams</Link>
              </Button>
            </div>

            {teams.length === 0 ? (
              <EmptyState message="No teams have been created yet." />
            ) : (
              <div className="space-y-4">
                {teams.map((team) => {
                  const nextSession = nextSessionByTeamId.get(team.id)
                  const registrationStats = registrationsByTeamId.get(team.id) ?? {
                    complete: 0,
                    incomplete: 0,
                    pending: 0,
                    total: 0,
                  }
                  const completion = registrationStats.total
                    ? Math.round((registrationStats.complete / registrationStats.total) * 100)
                    : 0

                  return (
                    <div key={team.id} className="rounded-lg border border-border bg-background p-5">
                      <div className="flex items-start justify-between gap-4">
                        <div className="min-w-0 flex-1">
                          <h4 className="font-bold text-foreground text-lg break-words">
                            {team.display_name}
                          </h4>
                          <p className="text-sm text-muted-foreground break-words">
                            Coach: {(coachesByTeamId.get(team.id) ?? ['Unassigned']).join(', ')}
                          </p>
                        </div>
                        <Button asChild variant="outline" size="sm" className="shrink-0">
                          <Link href={`/dashboard/teams/${team.id}`}>View Roster</Link>
                        </Button>
                      </div>

                      <div className="grid md:grid-cols-3 gap-4 mt-4 text-sm">
                        <div className="rounded-lg border border-border bg-white dark:bg-slate-800 p-4">
                          <p className="text-muted-foreground">Roster Size</p>
                          <p className="font-medium text-foreground mt-1">{team.player_count} players</p>
                        </div>

                        <div className="rounded-lg border border-border bg-white dark:bg-slate-800 p-4">
                          <p className="text-muted-foreground">Next Session</p>
                          <p className="font-medium text-foreground mt-1">
                            {nextSession ? formatDateTime(nextSession.scheduled_at) : 'No upcoming session'}
                          </p>
                        </div>

                        <div className="rounded-lg border border-border bg-white dark:bg-slate-800 p-4 space-y-2">
                          <div className="flex items-center justify-between">
                            <p className="text-muted-foreground">Registrations</p>
                            <span className="font-medium text-foreground">{completion}% complete</span>
                          </div>
                          <Progress value={completion} />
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
                  Players across the club who still need document work.
                </p>
              </div>
              <Button asChild variant="outline" size="sm">
                <Link href="/dashboard/registrations">Open Tracking</Link>
              </Button>
            </div>

            <div className="mb-5 grid grid-cols-2 gap-3">
              <SummaryPill label="Incomplete" value={String(registrations?.summary.incomplete ?? 0)} />
              <SummaryPill label="Pending" value={String(registrations?.summary.pending ?? 0)} />
            </div>

            {registrationFollowUpByTeam.length > 0 ? (
              <div className="mb-5 rounded-lg border border-primary/20 bg-primary/5 p-4">
                <p className="text-sm font-semibold text-foreground">Affected teams</p>
                <div className="mt-3 space-y-2">
                  {registrationFollowUpByTeam.slice(0, 4).map((item) => (
                    <div key={item.team.id} className="flex items-center justify-between gap-3 text-sm">
                      <span className="font-medium text-foreground">{item.team.display_name}</span>
                      <span className="text-muted-foreground">
                        {item.incomplete} incomplete - {item.pending} pending
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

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
              <Link href="/dashboard/calendar">View Calendar</Link>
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

function SummaryPill({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border bg-background p-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 text-lg font-bold text-foreground">{value}</p>
    </div>
  )
}

function formatPercent(value: number | null | undefined) {
  if (value === null || value === undefined) {
    return 'No data'
  }
  return `${Math.round(value * 100)}%`
}

function formatShortDate(value: string) {
  return new Date(value).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  })
}

function formatDateTime(value: string) {
  return new Date(value).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}
