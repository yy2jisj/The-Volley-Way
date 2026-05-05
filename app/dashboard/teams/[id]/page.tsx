'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  CheckCircle2,
  Mail,
  Phone,
  UserMinus,
  UserPlus,
  Users,
} from 'lucide-react'

import DashboardSidebar from '@/components/dashboard-sidebar'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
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

interface EmergencyContact {
  name: string
  relationship: string
  phone: string
  alternate_phone: string
  notes: string
}

interface RegistrationSummary {
  id: number
  status: 'complete' | 'incomplete' | 'pending'
  completed_documents: number
  total_documents: number
  notes: string
  updated_at: string
}

interface TeamCoach {
  id: number
  display_name: string
  email: string
  phone: string
}

interface TeamPlayer {
  id: number
  display_name: string
  email: string
  position: string
  position_label: string
  jersey_number: string
  phone: string
  address: string
  registration: RegistrationSummary | null
  emergency_contact: EmergencyContact | null
  stats: PlayerStats
  game_stats: PlayerGameStats
}

interface PlayerStats {
  total_recorded: number
  present: number
  late: number
  absent: number
  attendance_rate: number | null
}

interface PlayerGameStats {
  kills: number
  assists: number
  aces: number
  blocks: number
  digs: number
  service_errors: number
  attack_errors: number
  reception_errors: number
  matches_recorded: number
}

interface StatSession {
  id: number
  title: string
  session_type: 'match' | 'friendly' | 'practice'
  scheduled_at: string
  opponent: string
  display_label: string
}

interface AvailablePlayer {
  id: number
  display_name: string
  email: string
  position: string
  position_label: string
  jersey_number: string
  registration: RegistrationSummary
}

interface TeamDetailResponse {
  team: TeamInfo
  coaches: TeamCoach[]
  players: TeamPlayer[]
  available_players: AvailablePlayer[]
  stat_sessions: StatSession[]
}

type GameStatField =
  | 'kills'
  | 'assists'
  | 'aces'
  | 'blocks'
  | 'digs'
  | 'service_errors'
  | 'attack_errors'
  | 'reception_errors'

type GameStatForm = Record<GameStatField, string> & { notes: string }

const gameStatFields: Array<{ key: GameStatField; label: string }> = [
  { key: 'kills', label: 'Kills' },
  { key: 'assists', label: 'Assists' },
  { key: 'aces', label: 'Aces' },
  { key: 'blocks', label: 'Blocks' },
  { key: 'digs', label: 'Digs' },
  { key: 'service_errors', label: 'Service errors' },
  { key: 'attack_errors', label: 'Attack errors' },
  { key: 'reception_errors', label: 'Reception errors' },
]

function emptyGameStatForm(): GameStatForm {
  return {
    kills: '0',
    assists: '0',
    aces: '0',
    blocks: '0',
    digs: '0',
    service_errors: '0',
    attack_errors: '0',
    reception_errors: '0',
    notes: '',
  }
}

export default function TeamRosterPage() {
  const params = useParams<{ id: string }>()
  const teamId = Number(params.id)
  const { role, token, isLoading } = useUserRole()
  const [data, setData] = useState<TeamDetailResponse | null>(null)
  const [pageLoading, setPageLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [isDialogOpen, setIsDialogOpen] = useState(false)
  const [selectedPlayerId, setSelectedPlayerId] = useState<string>('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [removingPlayerId, setRemovingPlayerId] = useState<number | null>(null)
  const [pendingRemovalPlayer, setPendingRemovalPlayer] = useState<TeamPlayer | null>(null)
  const [statsPlayer, setStatsPlayer] = useState<TeamPlayer | null>(null)
  const [statSessionId, setStatSessionId] = useState('')
  const [statForm, setStatForm] = useState<GameStatForm>(() => emptyGameStatForm())
  const [statError, setStatError] = useState<string | null>(null)
  const [isSavingStats, setIsSavingStats] = useState(false)
  const [expandedStatsPlayerIds, setExpandedStatsPlayerIds] = useState<Set<number>>(() => new Set())

  const selectedPlayer = useMemo(
    () => data?.available_players.find((player) => String(player.id) === selectedPlayerId) ?? null,
    [data?.available_players, selectedPlayerId]
  )

  const stats = useMemo(() => {
    if (!data) {
      return null
    }

    return {
      completeRegistrations: data.players.filter(
        (player) => player.registration?.status === 'complete'
      ).length,
      emergencyContactsOnFile: data.players.filter((player) => Boolean(player.emergency_contact)).length,
      averageAttendanceRate: average(
        data.players
          .map((player) => player.stats.attendance_rate)
          .filter((rate): rate is number => typeof rate === 'number')
      ),
      totalKills: sumPlayerStat(data.players, 'kills'),
    }
  }, [data])

  const loadTeam = async (currentToken: string) => {
    const response = await apiRequest<TeamDetailResponse>(`/teams/${teamId}/`, {
      token: currentToken,
    })
    setData(response)
  }

  useEffect(() => {
    if (!token || Number.isNaN(teamId) || (role !== 'coach' && role !== 'admin')) {
      setPageLoading(false)
      return
    }

    let isCancelled = false

    async function fetchTeam() {
      try {
        const response = await apiRequest<TeamDetailResponse>(`/teams/${teamId}/`, {
          token,
        })
        if (!isCancelled) {
          setData(response)
          setError(null)
        }
      } catch (err) {
        if (!isCancelled) {
          setError(err instanceof ApiError ? err.message : 'Unable to load team details.')
        }
      } finally {
        if (!isCancelled) {
          setPageLoading(false)
        }
      }
    }

    void fetchTeam()

    return () => {
      isCancelled = true
    }
  }, [role, teamId, token])

  const handleAddPlayer = async () => {
    if (!token || !selectedPlayerId) {
      setFormError('Select a registered player before adding them to the roster.')
      return
    }

    setIsSubmitting(true)
    try {
      await apiRequest(`/admin/teams/${teamId}/players/`, {
        method: 'POST',
        token,
        body: {
          player_id: Number(selectedPlayerId),
        },
      })

      await loadTeam(token)
      setSelectedPlayerId('')
      setFormError(null)
      setError(null)
      setIsDialogOpen(false)
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Unable to add the player to this team.')
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleRemovePlayer = async (player: TeamPlayer) => {
    setPendingRemovalPlayer(player)
  }

  const confirmRemovePlayer = async () => {
    if (!token || !pendingRemovalPlayer) {
      return
    }

    setRemovingPlayerId(pendingRemovalPlayer.id)
    try {
      await apiRequest(`/admin/teams/${teamId}/players/${pendingRemovalPlayer.id}/`, {
        method: 'DELETE',
        token,
      })

      await loadTeam(token)
      setError(null)
      setPendingRemovalPlayer(null)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to remove the player from this roster.')
    } finally {
      setRemovingPlayerId(null)
    }
  }

  const openStatsDialog = (player: TeamPlayer) => {
    setStatsPlayer(player)
    setStatSessionId(data?.stat_sessions[0] ? String(data.stat_sessions[0].id) : '')
    setStatForm(emptyGameStatForm())
    setStatError(null)
  }

  const updateStatField = (field: keyof GameStatForm, value: string) => {
    setStatForm((current) => ({
      ...current,
      [field]: value,
    }))
  }

  const togglePlayerStats = (playerId: number) => {
    setExpandedStatsPlayerIds((current) => {
      const next = new Set(current)
      if (next.has(playerId)) {
        next.delete(playerId)
      } else {
        next.add(playerId)
      }
      return next
    })
  }

  const saveGameStats = async () => {
    if (!token || !statsPlayer) {
      return
    }
    if (!statSessionId) {
      setStatError('Create a match or friendly session before recording game stats.')
      return
    }

    setIsSavingStats(true)
    try {
      const body = gameStatFields.reduce<Record<string, number | string>>(
        (payload, field) => ({
          ...payload,
          [field.key]: Number(statForm[field.key] || 0),
        }),
        {
          session_id: Number(statSessionId),
          notes: statForm.notes.trim(),
        }
      )

      await apiRequest(`/teams/${teamId}/players/${statsPlayer.id}/game-stats/`, {
        method: 'POST',
        token,
        body,
      })

      await loadTeam(token)
      setStatsPlayer(null)
      setStatError(null)
      setStatForm(emptyGameStatForm())
    } catch (err) {
      setStatError(err instanceof ApiError ? err.message : 'Unable to save player game stats.')
    } finally {
      setIsSavingStats(false)
    }
  }

  if (isLoading || pageLoading) {
    return (
      <div className="flex bg-background min-h-screen">
        <DashboardSidebar />
        <main className="flex-1 flex items-center justify-center">
          <p className="text-muted-foreground">Loading team roster...</p>
        </main>
      </div>
    )
  }

  if (role !== 'coach' && role !== 'admin') {
    return (
      <div className="flex bg-background min-h-screen">
        <DashboardSidebar />
        <main className="flex-1 flex items-center justify-center p-8">
          <Card className="max-w-lg p-8 text-center border border-border bg-white dark:bg-slate-800">
            <h1 className="text-2xl font-bold text-foreground">Team roster access is limited</h1>
            <p className="mt-3 text-muted-foreground">
              Only coaches and club admins can access team rosters and emergency contact details.
            </p>
          </Card>
        </main>
      </div>
    )
  }

  if (!data) {
    return (
      <div className="flex bg-background min-h-screen">
        <DashboardSidebar />
        <main className="flex-1 p-8">
          <Card className="border border-destructive/20 bg-white dark:bg-slate-800 p-8">
            <p className="text-destructive">{error ?? 'Team details are unavailable.'}</p>
          </Card>
        </main>
      </div>
    )
  }

  return (
    <div className="flex bg-background min-h-screen">
      <DashboardSidebar />

      <main className="flex-1">
        <AlertDialog
          open={pendingRemovalPlayer !== null}
          onOpenChange={(open) => {
            if (!open && removingPlayerId === null) {
              setPendingRemovalPlayer(null)
            }
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Remove Player From Team</AlertDialogTitle>
              <AlertDialogDescription>
                {pendingRemovalPlayer
                  ? `Remove ${pendingRemovalPlayer.display_name} from ${data.team.display_name}? Their registration and attendance history will be kept.`
                  : ''}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={removingPlayerId !== null}>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={confirmRemovePlayer} disabled={removingPlayerId !== null}>
                {removingPlayerId !== null ? 'Removing...' : 'Remove'}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <Dialog
          open={statsPlayer !== null}
          onOpenChange={(open) => {
            if (!open && !isSavingStats) {
              setStatsPlayer(null)
              setStatError(null)
            }
          }}
        >
          <DialogContent className="max-w-2xl">
            <DialogHeader>
              <DialogTitle>Record Game Stats</DialogTitle>
              <DialogDescription>
                {statsPlayer ? `Add a match stat line for ${statsPlayer.display_name}.` : ''}
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4">
              {data.stat_sessions.length === 0 ? (
                <div className="rounded-md border border-dashed border-border bg-background p-4 text-sm text-muted-foreground">
                  Create a match or friendly session before recording in-game player stats.
                </div>
              ) : (
                <>
                  <div className="space-y-2">
                    <Label>Match</Label>
                    <Select value={statSessionId} onValueChange={setStatSessionId}>
                      <SelectTrigger>
                        <SelectValue placeholder="Select match" />
                      </SelectTrigger>
                      <SelectContent>
                        {data.stat_sessions.map((session) => (
                          <SelectItem key={session.id} value={String(session.id)}>
                            {session.display_label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    {gameStatFields.map((field) => (
                      <div key={field.key} className="space-y-2">
                        <Label htmlFor={`stat-${field.key}`}>{field.label}</Label>
                        <Input
                          id={`stat-${field.key}`}
                          type="number"
                          min="0"
                          value={statForm[field.key]}
                          onChange={(event) => updateStatField(field.key, event.target.value)}
                        />
                      </div>
                    ))}
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="stat-notes">Notes</Label>
                    <Input
                      id="stat-notes"
                      value={statForm.notes}
                      onChange={(event) => updateStatField('notes', event.target.value)}
                      placeholder="Optional match notes"
                    />
                  </div>
                </>
              )}

              {statError ? <p className="text-sm text-destructive">{statError}</p> : null}

              <div className="flex justify-end gap-3">
                <Button type="button" variant="outline" onClick={() => setStatsPlayer(null)} disabled={isSavingStats}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  onClick={saveGameStats}
                  disabled={isSavingStats || data.stat_sessions.length === 0}
                >
                  {isSavingStats ? 'Saving...' : 'Save stats'}
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>

        <div className="border-b border-border bg-white dark:bg-slate-800 sticky top-0 z-40">
          <div className="px-8 py-6">
            <div className="flex items-center justify-between gap-4">
              <div className="flex min-w-0 flex-1 items-center gap-4">
                <Link href="/dashboard/teams" className="p-2 hover:bg-accent rounded-lg transition-colors">
                  <ArrowLeft className="w-5 h-5 text-muted-foreground" />
                </Link>
                <div className="min-w-0">
                  <h1 className="text-3xl font-bold text-foreground break-words">{data.team.display_name}</h1>
                  <p className="text-muted-foreground mt-1 break-words">
                    {data.coaches.length > 0
                      ? `Coaches: ${data.coaches.map((coach) => coach.display_name).join(', ')}`
                      : 'No coaches are currently assigned.'}
                  </p>
                </div>
              </div>

              {role === 'admin' && (
                <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
                  <DialogTrigger asChild>
                    <Button className="gap-2">
                      <UserPlus className="w-4 h-4" />
                      Add Registered Player
                    </Button>
                  </DialogTrigger>
                  <DialogContent className="max-w-lg">
                    <DialogHeader>
                      <DialogTitle>Add Player to Roster</DialogTitle>
                      <DialogDescription>
                        Only players with a registration record for this team are available here.
                      </DialogDescription>
                    </DialogHeader>

                    <div className="space-y-4">
                      <div className="space-y-2">
                        <p className="text-sm font-medium text-foreground">Registered Players</p>
                        <Select value={selectedPlayerId} onValueChange={setSelectedPlayerId}>
                          <SelectTrigger>
                            <SelectValue placeholder="Select a registered player" />
                          </SelectTrigger>
                          <SelectContent>
                            {data.available_players.map((player) => (
                              <SelectItem key={player.id} value={String(player.id)}>
                                {player.position_label
                                  ? `${player.display_name} • ${player.position_label}${
                                      player.jersey_number ? ` • #${player.jersey_number}` : ''
                                    }`
                                  : player.display_name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {data.available_players.length === 0 && (
                          <p className="text-sm text-muted-foreground">
                            All registered players are already on this roster.
                          </p>
                        )}
                      </div>

                      {selectedPlayer && (
                        <div className="rounded-lg border border-border bg-background p-4 space-y-2 text-sm">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-medium text-foreground">{selectedPlayer.display_name}</p>
                            {selectedPlayer.position_label ? (
                              <Badge variant="outline">{selectedPlayer.position_label}</Badge>
                            ) : null}
                            {selectedPlayer.jersey_number ? (
                              <Badge variant="outline">#{selectedPlayer.jersey_number}</Badge>
                            ) : null}
                          </div>
                          <p className="text-muted-foreground">{selectedPlayer.email}</p>
                          <div className="flex items-center gap-2">
                            {registrationBadge(selectedPlayer.registration.status)}
                            <span className="text-muted-foreground">
                              {selectedPlayer.registration.completed_documents}/
                              {selectedPlayer.registration.total_documents} documents complete
                            </span>
                          </div>
                        </div>
                      )}

                      {formError && <p className="text-sm text-destructive">{formError}</p>}

                      <div className="flex justify-end gap-3">
                        <Button type="button" variant="outline" onClick={() => setIsDialogOpen(false)}>
                          Cancel
                        </Button>
                        <Button
                          type="button"
                          disabled={isSubmitting || !selectedPlayerId || data.available_players.length === 0}
                          onClick={handleAddPlayer}
                        >
                          {isSubmitting ? 'Adding...' : 'Add to Team'}
                        </Button>
                      </div>
                    </div>
                  </DialogContent>
                </Dialog>
              )}
            </div>
          </div>
        </div>

        <div className="p-8 space-y-6">
          {error && (
            <Card className="border-destructive/20 bg-destructive/5 p-4 text-destructive">
              {error}
            </Card>
          )}

          {stats && (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-6">
              <SummaryCard label="Active Players" value={String(data.team.player_count)} />
              <SummaryCard label="Assigned Coaches" value={String(data.team.coach_count)} />
              <SummaryCard
                label="Avg Attendance"
                value={formatAttendanceRate(stats.averageAttendanceRate)}
                accent="text-blue-600"
              />
              <SummaryCard label="Team Kills" value={String(stats.totalKills)} accent="text-blue-600" />
              <SummaryCard
                label="Complete Registrations"
                value={String(stats.completeRegistrations)}
                accent="text-green-600"
              />
              <SummaryCard
                label="Emergency Contacts"
                value={String(stats.emergencyContactsOnFile)}
                accent="text-orange-600"
              />
            </div>
          )}

          <Card className="border border-border bg-white dark:bg-slate-800 p-6">
            <div className="flex items-center gap-3 mb-5">
              <Users className="w-5 h-5 text-primary" />
              <div>
                <h2 className="text-xl font-bold text-foreground">Coaching Staff</h2>
                <p className="text-sm text-muted-foreground">
                  Quick contact details for the team staff assigned to this roster.
                </p>
              </div>
            </div>

            {data.coaches.length === 0 ? (
              <p className="text-sm text-muted-foreground">No coaches are currently assigned to this team.</p>
            ) : (
              <div className="grid md:grid-cols-2 gap-4">
                {data.coaches.map((coach) => (
                  <div
                    key={coach.id}
                    className="rounded-lg border border-border bg-background p-4 space-y-2"
                  >
                    <p className="font-semibold text-foreground">{coach.display_name}</p>
                    <div className="space-y-1 text-sm text-muted-foreground">
                      <div className="flex items-center gap-2">
                        <Mail className="w-4 h-4" />
                        <span>{coach.email}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <Phone className="w-4 h-4" />
                        <span>{coach.phone || 'No phone on file'}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="border border-border bg-white dark:bg-slate-800 p-6">
            <div className="flex items-center justify-between gap-4 mb-6">
              <div>
                <h2 className="text-xl font-bold text-foreground">Player Roster</h2>
                <p className="text-sm text-muted-foreground mt-1">
                  Registration progress, emergency contact details, and player performance records.
                </p>
              </div>
              <Badge variant="outline">{data.players.length} players</Badge>
            </div>

            {data.players.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border bg-background p-8 text-center">
                <p className="text-muted-foreground">No players are assigned to this roster yet.</p>
              </div>
            ) : (
              <div className="space-y-4">
                {data.players.map((player) => (
                  <div key={player.id} className="rounded-lg border border-border bg-background p-5">
                    <div className="flex flex-col xl:flex-row xl:items-start xl:justify-between gap-4">
                      <div className="space-y-3 flex-1">
                        <div className="flex items-center gap-3 flex-wrap">
                          <h3 className="text-lg font-bold text-foreground">{player.display_name}</h3>
                          {player.position_label ? (
                            <Badge variant="outline">{player.position_label}</Badge>
                          ) : null}
                          {player.jersey_number ? (
                            <Badge variant="outline">#{player.jersey_number}</Badge>
                          ) : null}
                          {player.registration ? (
                            registrationBadge(player.registration.status)
                          ) : (
                            <Badge className="bg-gray-100 text-gray-700 border-gray-200">
                              No registration record
                            </Badge>
                          )}
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="gap-2 sm:ml-auto"
                            aria-expanded={expandedStatsPlayerIds.has(player.id)}
                            aria-controls={`player-stats-${player.id}`}
                            onClick={() => togglePlayerStats(player.id)}
                          >
                            <BarChart3 className="h-4 w-4" />
                            {expandedStatsPlayerIds.has(player.id) ? 'Hide stats' : 'Show stats'}
                          </Button>
                        </div>

                        <div className="grid md:grid-cols-2 gap-3 text-sm text-muted-foreground">
                          <div className="flex items-center gap-2">
                            <Mail className="w-4 h-4" />
                            <span>{player.email}</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <Phone className="w-4 h-4" />
                            <span>{player.phone || 'No phone on file'}</span>
                          </div>
                        </div>

                        {player.registration && (
                          <div className="rounded-lg border border-border bg-white dark:bg-slate-800 p-4 text-sm">
                            <div className="flex items-center justify-between gap-3">
                              <span className="text-muted-foreground">Registration progress</span>
                              <span className="font-medium text-foreground">
                                {player.registration.completed_documents}/
                                {player.registration.total_documents} documents
                              </span>
                            </div>
                            {player.registration.notes && (
                              <p className="mt-2 text-muted-foreground">{player.registration.notes}</p>
                            )}
                          </div>
                        )}

                        {expandedStatsPlayerIds.has(player.id) ? (
                          <div id={`player-stats-${player.id}`} className="grid gap-4 lg:grid-cols-2">
                            <div className="rounded-lg border border-border bg-white dark:bg-slate-800 p-4 text-sm">
                              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                                <span className="flex items-center gap-2 font-medium text-foreground">
                                  <BarChart3 className="h-4 w-4 text-primary" />
                                  Game stats
                                </span>
                                <Badge variant="outline" className="rounded-md">
                                  {player.game_stats.matches_recorded} matches
                                </Badge>
                              </div>
                              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                                <PlayerStat label="Kills" value={String(player.game_stats.kills)} />
                                <PlayerStat label="Assists" value={String(player.game_stats.assists)} />
                                <PlayerStat label="Aces" value={String(player.game_stats.aces)} />
                                <PlayerStat label="Blocks" value={String(player.game_stats.blocks)} />
                                <PlayerStat label="Digs" value={String(player.game_stats.digs)} />
                              </div>
                              <div className="mt-3 grid grid-cols-3 gap-2">
                                <PlayerStat label="Srv Err" value={String(player.game_stats.service_errors)} />
                                <PlayerStat label="Atk Err" value={String(player.game_stats.attack_errors)} />
                                <PlayerStat label="Rec Err" value={String(player.game_stats.reception_errors)} />
                              </div>
                              <div className="mt-3 flex justify-end">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() => openStatsDialog(player)}
                                  disabled={data.stat_sessions.length === 0}
                                >
                                  {data.stat_sessions.length === 0 ? 'No matches yet' : 'Add game stats'}
                                </Button>
                              </div>
                            </div>

                            <div className="rounded-lg border border-border bg-white dark:bg-slate-800 p-4 text-sm">
                              <div className="mb-3 flex items-center justify-between gap-3">
                                <span className="font-medium text-foreground">Attendance stats</span>
                                <Badge variant="outline" className="rounded-md">
                                  {formatAttendanceRate(player.stats.attendance_rate)}
                                </Badge>
                              </div>
                              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-2">
                                <PlayerStat label="Present" value={String(player.stats.present)} />
                                <PlayerStat label="Late" value={String(player.stats.late)} />
                                <PlayerStat label="Absent" value={String(player.stats.absent)} />
                                <PlayerStat label="Recorded" value={String(player.stats.total_recorded)} />
                              </div>
                              {player.stats.total_recorded === 0 ? (
                                <p className="mt-3 text-xs text-muted-foreground">
                                  No attendance has been recorded for this player yet.
                                </p>
                              ) : null}
                            </div>
                          </div>
                        ) : null}
                      </div>

                      <div className="xl:w-80 space-y-3">
                        {role === 'admin' && (
                          <div className="flex justify-end">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => handleRemovePlayer(player)}
                              disabled={removingPlayerId === player.id}
                            >
                              <UserMinus className="w-4 h-4" />
                              {removingPlayerId === player.id ? 'Removing...' : 'Remove from Team'}
                            </Button>
                          </div>
                        )}
                        <div className="rounded-lg border border-orange-200 bg-orange-50 p-4">
                          <div className="flex items-center gap-2 mb-3">
                            <AlertTriangle className="w-4 h-4 text-orange-700" />
                            <p className="font-semibold text-orange-900">Emergency Contact</p>
                          </div>

                          {player.emergency_contact ? (
                            <div className="space-y-2 text-sm">
                              <p className="font-medium text-foreground">
                                {player.emergency_contact.name} • {player.emergency_contact.relationship}
                              </p>
                              <div className="flex items-center gap-2 text-muted-foreground">
                                <Phone className="w-4 h-4" />
                                <span>{player.emergency_contact.phone}</span>
                              </div>
                              {player.emergency_contact.alternate_phone && (
                                <p className="text-muted-foreground">
                                  Alternate: {player.emergency_contact.alternate_phone}
                                </p>
                              )}
                              {player.emergency_contact.notes && (
                                <p className="text-muted-foreground">{player.emergency_contact.notes}</p>
                              )}
                            </div>
                          ) : (
                            <p className="text-sm text-orange-900">
                              No emergency contact has been added for this player yet.
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </main>
    </div>
  )
}

function SummaryCard({
  label,
  value,
  accent = 'text-foreground',
}: {
  label: string
  value: string
  accent?: string
}) {
  return (
    <Card className="border border-border bg-white dark:bg-slate-800 p-6">
      <p className="text-xs text-muted-foreground uppercase tracking-wide font-semibold mb-2">{label}</p>
      <p className={`text-3xl font-bold ${accent}`}>{value}</p>
    </Card>
  )
}

function PlayerStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-border bg-background px-3 py-2">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 text-base font-bold text-foreground">{value}</p>
    </div>
  )
}

function average(values: number[]) {
  if (values.length === 0) {
    return null
  }
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

function sumPlayerStat(players: TeamPlayer[], field: keyof PlayerGameStats) {
  return players.reduce((total, player) => total + Number(player.game_stats[field] ?? 0), 0)
}

function formatAttendanceRate(value: number | null) {
  return typeof value === 'number' ? `${Math.round(value * 100)}%` : 'No data'
}

function registrationBadge(status: RegistrationSummary['status']) {
  switch (status) {
    case 'complete':
      return (
        <Badge className="bg-green-100 text-green-800 border-green-200">
          <CheckCircle2 className="w-3 h-3 mr-1" />
          Complete
        </Badge>
      )
    case 'pending':
      return <Badge className="bg-blue-100 text-blue-800 border-blue-200">Pending</Badge>
    default:
      return <Badge className="bg-orange-100 text-orange-800 border-orange-200">Incomplete</Badge>
  }
}
