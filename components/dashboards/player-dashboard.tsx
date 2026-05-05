'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Calendar, ClipboardCheck, Clock, TrendingUp } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { apiRequest, ApiError } from '@/lib/api'
import { useUserRole } from '@/hooks/use-user-role'

interface TeamInfo {
  id: number
  name: string
  age_group: string
  display_name: string
}

interface AttendanceRecordItem {
  id: number
  status: 'present' | 'absent' | 'late'
  recorded_at: string
  session: {
    id: number
    title: string
    scheduled_at: string
    team: TeamInfo
    location: string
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

interface SessionItem {
  id: number
  title: string
  team: TeamInfo
  session_type: 'practice' | 'match' | 'friendly'
  scheduled_at: string
  duration_minutes: number
  location: string
  description: string
  player_rsvp_status: 'yes' | 'late' | 'no' | 'pending' | null
  response_summary: {
    yes: number
    late: number
    no: number
    pending: number
  }
}

interface MeResponse {
  user: {
    id: number
    display_name: string
    first_name: string
    last_name: string
    email: string
    position: string
    position_label: string
    phone: string
    address: string
  }
  emergency_contact: {
    name: string
    relationship: string
    phone: string
    alternate_phone: string
    notes: string
  } | null
  required_fields: Array<{
    id: number
    role: string
    key: string
    label: string
    required: boolean
  }>
}

function isEmergencyContactComplete(contact: MeResponse['emergency_contact']) {
  return Boolean(contact?.name.trim() && contact?.relationship.trim() && contact?.phone.trim())
}

export default function PlayerDashboard() {
  const { token, user, isLoading: isAuthLoading } = useUserRole()
  const [attendanceRecords, setAttendanceRecords] = useState<AttendanceRecordItem[]>([])
  const [registrations, setRegistrations] = useState<RegistrationsResponse | null>(null)
  const [sessions, setSessions] = useState<SessionItem[]>([])
  const [profile, setProfile] = useState<MeResponse | null>(null)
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
        const [attendanceResponse, registrationsResponse, sessionsResponse, meResponse] =
          await Promise.all([
            apiRequest<{ results: AttendanceRecordItem[] }>('/attendance/me/history/', { token }),
            apiRequest<RegistrationsResponse>('/registrations/me/', { token }),
            apiRequest<{ results: SessionItem[] }>('/sessions/', { token }),
            apiRequest<MeResponse>('/profile/me/', { token }),
          ])

        if (!cancelled) {
          setAttendanceRecords(attendanceResponse.results)
          setRegistrations(registrationsResponse)
          setSessions(sessionsResponse.results)
          setProfile(meResponse)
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

  const attendanceRate = useMemo(() => {
    if (attendanceRecords.length === 0) {
      return 'No data'
    }

    const attendedCount = attendanceRecords.filter(
      (record) => record.status === 'present' || record.status === 'late'
    ).length

    return `${Math.round((attendedCount / attendanceRecords.length) * 100)}%`
  }, [attendanceRecords])

  const nextSessionLabel = useMemo(() => {
    if (upcomingSessions.length === 0) {
      return 'None'
    }

    return formatShortDate(upcomingSessions[0].scheduled_at)
  }, [upcomingSessions])

  const pendingRsvpCount = useMemo(
    () => upcomingSessions.filter((session) => !session.player_rsvp_status || session.player_rsvp_status === 'pending').length,
    [upcomingSessions]
  )

  const overallRegistrationStatus = useMemo(() => {
    if (!registrations || registrations.results.length === 0) {
      return 'Not started'
    }

    if (registrations.results.every((registration) => registration.status === 'complete')) {
      return 'Complete'
    }

    if (registrations.results.some((registration) => registration.status === 'incomplete')) {
      return 'Incomplete'
    }

    return 'Pending'
  }, [registrations])

  const profileReadiness = useMemo(() => {
    const requiredFields = profile?.required_fields.filter((field) => field.required) ?? []
    if (requiredFields.length === 0) {
      return []
    }

    const hasPhone = Boolean(profile?.user.phone?.trim())
    const hasAddress = Boolean(profile?.user.address?.trim())
    const hasFullName = Boolean(
      `${profile?.user.first_name ?? ''} ${profile?.user.last_name ?? ''}`.trim()
    )
    const hasEmail = Boolean(profile?.user.email?.trim())
    const hasPosition = Boolean(profile?.user.position?.trim())
    const hasEmergencyContact = isEmergencyContactComplete(profile?.emergency_contact ?? null)

    return requiredFields.map((field) => {
      let complete = true
      let detail = 'Completed'

      if (field.key === 'full_name') {
        complete = hasFullName
        detail = hasFullName ? 'Full name on file' : 'Full name missing'
      } else if (field.key === 'email') {
        complete = hasEmail
        detail = hasEmail ? 'Email address on file' : 'Email address missing'
      } else if (field.key === 'phone') {
        complete = hasPhone
        detail = hasPhone ? 'Phone number on file' : 'Phone number missing'
      } else if (field.key === 'address') {
        complete = hasAddress
        detail = hasAddress ? 'Address on file' : 'Address missing'
      } else if (field.key === 'position') {
        complete = hasPosition
        detail = hasPosition ? 'Playing position on file' : 'Playing position missing'
      } else if (field.key === 'emergency_contact') {
        complete = hasEmergencyContact
        detail = hasEmergencyContact
          ? 'Emergency contact on file'
          : 'Emergency contact missing required details'
      } else if (field.key === 'medical_forms') {
        const registrationCount = registrations?.results.length ?? 0
        const pendingMedical = registrations?.results.some(
          (registration) => registration.status !== 'complete'
        ) ?? false
        complete = registrationCount > 0 && !pendingMedical
        detail =
          registrationCount === 0
            ? 'No registration records have been created yet'
            : pendingMedical
              ? 'Registration review still pending'
              : 'Registration documents complete'
      }

      return {
        key: field.key,
        label: field.label,
        detail,
        status: complete ? 'Complete' : 'Pending',
      }
    })
  }, [profile, registrations])

  const kpis = [
    {
      label: 'Attendance Rate',
      value: attendanceRate,
      icon: <TrendingUp className="w-6 h-6" />,
      color: 'text-blue-600',
    },
    {
      label: 'Registration Status',
      value: overallRegistrationStatus,
      icon: <ClipboardCheck className="w-6 h-6" />,
      color: overallRegistrationStatus === 'Complete' ? 'text-green-600' : 'text-orange-600',
    },
    {
      label: 'Next Session',
      value: nextSessionLabel,
      icon: <Calendar className="w-6 h-6" />,
      color: 'text-primary',
    },
    {
      label: 'Pending RSVP',
      value: String(pendingRsvpCount),
      icon: <Clock className="w-6 h-6" />,
      color: 'text-blue-600',
    },
  ]

  if (isAuthLoading || pageLoading) {
    return (
      <>
        <div className="border-b border-border bg-white dark:bg-slate-800 sticky top-0 z-40">
          <div className="px-8 py-6">
            <h1 className="text-3xl font-bold text-foreground">{"Dashboard"}</h1>
            <p className="text-muted-foreground mt-1">{"Loading your player overview."}</p>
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
          <h1 className="text-3xl font-bold text-foreground">{"Dashboard"}</h1>
          <p className="text-muted-foreground mt-1">
            {user?.display_name ? `${user.display_name}, here is your current player overview.` : 'Here is your current player overview.'}
          </p>
        </div>
      </div>

      <div className="p-8 space-y-8">
        {error ? (
          <Card className="border-destructive/20 bg-destructive/5 p-4 text-destructive">{error}</Card>
        ) : null}

        <div className="grid md:grid-cols-3 gap-4">
          <Button asChild variant="outline" className="w-full gap-2 h-20 flex flex-col justify-center">
            <Link href="/dashboard/attendance">
              <TrendingUp className="w-5 h-5" />
              View Attendance
            </Link>
          </Button>
          <Button asChild variant="outline" className="w-full gap-2 h-20 flex flex-col justify-center">
            <Link href="/dashboard/registrations">
              <ClipboardCheck className="w-5 h-5" />
              Registration Status
            </Link>
          </Button>
          <Button asChild variant="outline" className="w-full gap-2 h-20 flex flex-col justify-center">
            <Link href="/dashboard/profile">
              <Calendar className="w-5 h-5" />
              Edit Profile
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

        <div className="grid xl:grid-cols-[1.1fr_0.9fr] gap-6">
          <Card className="border border-border bg-white dark:bg-slate-800 p-8">
            <div className="flex items-center justify-between mb-6">
              <h3 className="text-xl font-bold text-foreground">Recent Attendance</h3>
              <Button asChild variant="outline" size="sm">
                <Link href="/dashboard/attendance">View All</Link>
              </Button>
            </div>

            {attendanceRecords.length === 0 ? (
              <EmptyState message="No attendance records have been recorded yet." />
            ) : (
              <div className="space-y-3">
                {attendanceRecords.slice(0, 4).map((record) => (
                  <div
                    key={record.id}
                    className="flex items-center justify-between rounded-lg border border-border bg-background p-4"
                  >
                    <div>
                      <p className="font-medium text-foreground">{record.session.title}</p>
                      <p className="text-sm text-muted-foreground">
                        {formatDateTime(record.session.scheduled_at)} at {record.session.location}
                      </p>
                    </div>
                    {attendanceBadge(record.status)}
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="border border-border bg-white dark:bg-slate-800 p-8">
            <div className="flex items-center justify-between mb-6">
              <h3 className="text-xl font-bold text-foreground">Profile Readiness</h3>
              <Button asChild variant="outline" size="sm">
                <Link href="/dashboard/profile">Open Profile</Link>
              </Button>
            </div>

            {profileReadiness.length === 0 ? (
              <EmptyState message="No required profile fields are configured." />
            ) : (
              <div className="space-y-3">
                {profileReadiness.map((item) => (
                  <div
                    key={item.key}
                    className="flex items-center justify-between rounded-lg border border-border bg-background p-4"
                  >
                    <div>
                      <p className="font-medium text-foreground">{item.label}</p>
                      <p className="text-sm text-muted-foreground">{item.detail}</p>
                    </div>
                    <Badge
                      className={
                        item.status === 'Complete'
                          ? 'bg-green-100 text-green-800 border-green-200'
                          : 'bg-blue-100 text-blue-800 border-blue-200'
                      }
                    >
                      {item.status}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>

        <Card className="border border-border bg-white dark:bg-slate-800 p-8">
          <div className="flex items-center justify-between mb-6">
            <h3 className="text-xl font-bold text-foreground">Registration Records</h3>
            <Button asChild variant="outline" size="sm">
              <Link href="/dashboard/registrations">View Details</Link>
            </Button>
          </div>

          {!registrations || registrations.results.length === 0 ? (
            <EmptyState message="No registration records are available for this player yet." />
          ) : (
            <div className="space-y-3">
              {registrations.results.map((registration) => {
                const progress = registration.total_documents
                  ? Math.round(
                      (registration.completed_documents / registration.total_documents) * 100
                    )
                  : 0

                return (
                  <div
                    key={registration.id}
                    className="rounded-lg border border-border bg-background p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <p className="font-medium text-foreground">{registration.team.display_name}</p>
                        <p className="text-sm text-muted-foreground">
                          Updated {formatDateTime(registration.updated_at)}
                        </p>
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

        <Card className="border border-border bg-white dark:bg-slate-800 p-8">
          <div className="flex items-center justify-between mb-6">
            <h3 className="text-xl font-bold text-foreground">Upcoming Sessions</h3>
            <Button asChild variant="outline" size="sm">
              <Link href="/dashboard/calendar">View Calendar</Link>
            </Button>
          </div>

          {upcomingSessions.length === 0 ? (
            <EmptyState message="No upcoming sessions are assigned to this player." />
          ) : (
            <div className="space-y-3">
              {upcomingSessions.slice(0, 4).map((session) => (
                <div
                  key={session.id}
                  className="rounded-lg border border-border bg-background p-4 hover:bg-primary/5 transition-colors"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="font-semibold text-foreground">{session.title}</p>
                      <p className="text-sm text-muted-foreground">{session.team.display_name}</p>
                      <p className="text-sm text-muted-foreground mt-1">
                        {formatDateTime(session.scheduled_at)} at {session.location}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {rsvpBadge(session.player_rsvp_status)}
                      <Button asChild variant="outline" size="sm">
                        <Link href="/dashboard/calendar">RSVP</Link>
                      </Button>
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

function EmptyState({ message }: { message: string }) {
  return (
    <div className="rounded-lg border border-border bg-background p-8 text-center">
      <p className="text-muted-foreground">{message}</p>
    </div>
  )
}

function attendanceBadge(status: AttendanceRecordItem['status']) {
  switch (status) {
    case 'present':
      return <Badge className="bg-green-100 text-green-800 border-green-200">Present</Badge>
    case 'late':
      return <Badge className="bg-orange-100 text-orange-800 border-orange-200">Late</Badge>
    default:
      return <Badge className="bg-red-100 text-red-800 border-red-200">Absent</Badge>
  }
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

function rsvpBadge(status: SessionItem['player_rsvp_status']) {
  switch (status) {
    case 'yes':
      return <Badge className="bg-green-100 text-green-800 border-green-200">Attending</Badge>
    case 'no':
      return <Badge className="bg-red-100 text-red-800 border-red-200">Cannot attend</Badge>
    default:
      return <Badge className="bg-blue-100 text-blue-800 border-blue-200">Pending</Badge>
  }
}

function formatDateTime(value: string) {
  return new Date(value).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

function formatShortDate(value: string) {
  return new Date(value).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  })
}
