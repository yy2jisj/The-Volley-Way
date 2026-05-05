'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Calendar, Clock, MapPin } from 'lucide-react'
import DashboardSidebar from '@/components/dashboard-sidebar'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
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

export default function AttendancePage() {
  const { role, token, isLoading } = useUserRole()
  const [records, setRecords] = useState<AttendanceRecordItem[]>([])
  const [pageLoading, setPageLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!token || role !== 'player') {
      setPageLoading(false)
      return
    }

    let isCancelled = false

    async function loadHistory() {
      try {
        const response = await apiRequest<{ results: AttendanceRecordItem[] }>(
          '/attendance/me/history/',
          { token }
        )
        if (!isCancelled) {
          setRecords(response.results)
          setError(null)
        }
      } catch (err) {
        if (!isCancelled) {
          setError(err instanceof ApiError ? err.message : 'Unable to load attendance history.')
        }
      } finally {
        if (!isCancelled) {
          setPageLoading(false)
        }
      }
    }

    loadHistory()

    return () => {
      isCancelled = true
    }
  }, [role, token])

  if (isLoading || pageLoading) {
    return (
      <div className="flex bg-background min-h-screen">
        <DashboardSidebar />
        <main className="flex-1 flex items-center justify-center">
          <p className="text-muted-foreground">Loading attendance...</p>
        </main>
      </div>
    )
  }

  return (
    <div className="flex bg-background min-h-screen">
      <DashboardSidebar />

      <main className="flex-1">
        <div className="border-b border-border bg-white dark:bg-slate-800 sticky top-0 z-40">
          <div className="px-8 py-6 flex items-center gap-4">
            <Link href="/dashboard" className="p-2 hover:bg-accent rounded-lg transition-colors">
              <ArrowLeft className="w-5 h-5 text-muted-foreground" />
            </Link>
            <div>
              <h1 className="text-3xl font-bold text-foreground">Attendance History</h1>
              <p className="text-muted-foreground mt-1">
                {role === 'player'
                  ? 'Track your attendance across completed sessions.'
                  : 'Attendance history is currently available for players.'}
              </p>
            </div>
          </div>
        </div>

        <div className="p-8 space-y-6">
          {error && (
            <Card className="border-destructive/20 bg-destructive/5 p-4 text-destructive">
              {error}
            </Card>
          )}

          {role !== 'player' ? (
            <Card className="border border-border bg-white dark:bg-slate-800 p-8">
              <p className="text-muted-foreground">
                Use the calendar page to review RSVP responses for your team sessions.
              </p>
            </Card>
          ) : records.length === 0 ? (
            <Card className="border border-border bg-white dark:bg-slate-800 p-8">
              <p className="text-muted-foreground">No attendance records have been recorded yet.</p>
            </Card>
          ) : (
            records.map((record) => (
              <Card key={record.id} className="border border-border bg-white dark:bg-slate-800 p-6">
                <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                  <div>
                    <h2 className="text-lg font-bold text-foreground">{record.session.title}</h2>
                    <div className="mt-3 space-y-2 text-sm text-muted-foreground">
                      <div className="flex items-center gap-2">
                        <Calendar className="w-4 h-4" />
                        <span>{formatDateTime(record.session.scheduled_at)}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <MapPin className="w-4 h-4" />
                        <span>{record.session.location}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <Clock className="w-4 h-4" />
                        <span>{record.session.team.display_name}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    {attendanceBadge(record.status)}
                  </div>
                </div>
              </Card>
            ))
          )}
        </div>
      </main>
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

function formatDateTime(value: string) {
  return new Date(value).toLocaleString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}
