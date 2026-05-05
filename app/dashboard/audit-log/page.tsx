'use client'

import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import Link from 'next/link'
import { ArrowLeft, CalendarClock, Database, History, RefreshCw, UserRound } from 'lucide-react'

import DashboardSidebar from '@/components/dashboard-sidebar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useUserRole } from '@/hooks/use-user-role'
import { apiRequest, ApiError } from '@/lib/api'

interface AuditLogEntry {
  id: number
  action: string
  target_type: string
  target_id: number | null
  target_label: string
  metadata: Record<string, unknown>
  created_at: string
  actor: {
    id: number | null
    name: string
    email: string
  }
}

const actionLabels: Record<string, string> = {
  'announcement.created': 'Announcement created',
  'announcement.pinned': 'Announcement pinned',
  'announcement.unpinned': 'Announcement unpinned',
  'attendance.updated': 'Attendance updated',
  'profile_field.updated': 'Profile field updated',
  'registration.created': 'Registration created',
  'registration.updated': 'Registration updated',
  'session.created': 'Session created',
  'session.updated': 'Session updated',
  'team.created': 'Team created',
  'team.player_added': 'Player added to team',
  'team.player_removed': 'Player removed from team',
  'user.created': 'User created',
  'user.deactivated': 'User deactivated',
  'user.reactivated': 'User reactivated',
  'user.role_updated': 'User role updated',
  'user.teams_updated': 'Coach teams updated',
  'user.updated': 'User updated',
}

export default function AuditLogPage() {
  const { role, token, isLoading } = useUserRole()
  const [entries, setEntries] = useState<AuditLogEntry[]>([])
  const [pageLoading, setPageLoading] = useState(true)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [actionFilter, setActionFilter] = useState('all')

  const visibleEntries = useMemo(
    () =>
      actionFilter === 'all'
        ? entries
        : entries.filter((entry) => entry.action === actionFilter),
    [actionFilter, entries]
  )

  const actionOptions = useMemo(
    () => Array.from(new Set(entries.map((entry) => entry.action))).sort(),
    [entries]
  )

  useEffect(() => {
    if (!token || role !== 'admin') {
      setPageLoading(false)
      return
    }

    void loadAuditLogs()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role, token])

  async function loadAuditLogs() {
    if (!token) {
      return
    }

    setIsRefreshing(true)
    try {
      const response = await apiRequest<{ results: AuditLogEntry[] }>('/admin/audit-logs/', { token })
      setEntries(response.results)
      setError(null)
    } catch (loadError) {
      setError(loadError instanceof ApiError ? loadError.message : 'Unable to load audit log.')
    } finally {
      setPageLoading(false)
      setIsRefreshing(false)
    }
  }

  if (isLoading || pageLoading) {
    return (
      <div className="flex min-h-screen bg-background">
        <DashboardSidebar />
        <main className="flex flex-1 items-center justify-center">
          <p className="text-sm text-muted-foreground">Loading audit log...</p>
        </main>
      </div>
    )
  }

  return (
    <div className="flex min-h-screen bg-background">
      <DashboardSidebar />

      <main className="min-w-0 flex-1">
        <div className="sticky top-0 z-40 border-b border-border bg-white dark:bg-slate-800">
          <div className="flex flex-col gap-4 px-8 py-6 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-center gap-4">
              <Link href="/dashboard" className="rounded-lg p-2 transition-colors hover:bg-accent">
                <ArrowLeft className="h-5 w-5 text-muted-foreground" />
              </Link>
              <div>
                <h1 className="text-3xl font-bold text-foreground">Audit Log</h1>
                <p className="mt-1 text-muted-foreground">Review recent admin actions across this club.</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Select value={actionFilter} onValueChange={setActionFilter}>
                <SelectTrigger className="w-64">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All actions</SelectItem>
                  {actionOptions.map((action) => (
                    <SelectItem key={action} value={action}>
                      {formatAction(action)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button type="button" variant="outline" className="gap-2" onClick={loadAuditLogs} disabled={isRefreshing}>
                <RefreshCw className={isRefreshing ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} />
                Refresh
              </Button>
            </div>
          </div>
        </div>

        <div className="space-y-6 p-8">
          {role !== 'admin' ? (
            <Card className="border border-destructive/20 bg-destructive/5 p-6 text-destructive">
              You do not have permission to view the audit log.
            </Card>
          ) : null}

          {error ? (
            <Card className="border border-destructive/20 bg-destructive/5 p-4 text-destructive">{error}</Card>
          ) : null}

          <div className="grid gap-4 md:grid-cols-3">
            <SummaryCard label="Events" value={String(visibleEntries.length)} icon={<History className="h-5 w-5" />} />
            <SummaryCard
              label="Actors"
              value={String(new Set(visibleEntries.map((entry) => entry.actor.email || entry.actor.name)).size)}
              icon={<UserRound className="h-5 w-5" />}
            />
            <SummaryCard
              label="Target Types"
              value={String(new Set(visibleEntries.map((entry) => entry.target_type).filter(Boolean)).size)}
              icon={<Database className="h-5 w-5" />}
            />
          </div>

          <Card className="border border-border bg-white p-0 shadow-sm dark:bg-slate-800">
            {visibleEntries.length === 0 ? (
              <div className="p-10 text-center">
                <p className="font-medium text-foreground">No audit events found.</p>
                <p className="mt-1 text-sm text-muted-foreground">Admin actions will appear here after changes are made.</p>
              </div>
            ) : (
              <div className="divide-y divide-border">
                {visibleEntries.map((entry) => (
                  <article key={entry.id} className="grid gap-4 p-5 lg:grid-cols-[1fr_16rem]">
                    <div className="min-w-0">
                      <div className="mb-2 flex flex-wrap items-center gap-2">
                        <Badge variant="secondary" className="rounded-md">
                          {formatAction(entry.action)}
                        </Badge>
                        {entry.target_type ? (
                          <Badge variant="outline" className="rounded-md">
                            {entry.target_type}
                            {entry.target_id ? ` #${entry.target_id}` : ''}
                          </Badge>
                        ) : null}
                      </div>
                      <p className="font-semibold text-foreground">{entry.target_label || 'Club settings'}</p>
                      <p className="mt-1 text-sm text-muted-foreground">
                        {entry.actor.name} {entry.actor.email ? `(${entry.actor.email})` : ''}
                      </p>
                      <MetadataPreview metadata={entry.metadata} />
                    </div>
                    <div className="flex items-start gap-2 text-sm text-muted-foreground lg:justify-end">
                      <CalendarClock className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>{formatDateTime(entry.created_at)}</span>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </Card>
        </div>
      </main>
    </div>
  )
}

function SummaryCard({ label, value, icon }: { label: string; value: string; icon: ReactNode }) {
  return (
    <Card className="border border-border bg-white p-5 dark:bg-slate-800">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
          <p className="mt-2 text-2xl font-bold text-foreground">{value}</p>
        </div>
        <div className="text-primary">{icon}</div>
      </div>
    </Card>
  )
}

function MetadataPreview({ metadata }: { metadata: Record<string, unknown> }) {
  const entries = Object.entries(metadata).filter(([, value]) => value !== null && value !== undefined && value !== '')

  if (entries.length === 0) {
    return null
  }

  return (
    <dl className="mt-4 grid gap-2 text-xs text-muted-foreground sm:grid-cols-2 xl:grid-cols-3">
      {entries.slice(0, 6).map(([key, value]) => (
        <div key={key} className="rounded-md border border-border bg-background p-2">
          <dt className="font-semibold uppercase">{formatMetadataKey(key)}</dt>
          <dd className="mt-1 break-words">{formatMetadataValue(value)}</dd>
        </div>
      ))}
    </dl>
  )
}

function formatAction(action: string) {
  return actionLabels[action] ?? action.replace(/\./g, ' ')
}

function formatMetadataKey(key: string) {
  return key.replace(/_/g, ' ')
}

function formatMetadataValue(value: unknown) {
  if (Array.isArray(value)) {
    return value.join(', ') || 'None'
  }
  if (typeof value === 'boolean') {
    return value ? 'Yes' : 'No'
  }
  if (typeof value === 'object' && value !== null) {
    return JSON.stringify(value)
  }
  return String(value)
}

function formatDateTime(value: string) {
  return new Date(value).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}
