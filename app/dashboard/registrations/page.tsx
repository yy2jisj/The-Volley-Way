'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, CheckCircle, Clock, FilePenLine, FileText, Plus, ShieldAlert } from 'lucide-react'
import DashboardSidebar from '@/components/dashboard-sidebar'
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
import { Progress } from '@/components/ui/progress'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import { Textarea } from '@/components/ui/textarea'
import { apiRequest, ApiError, type ApiUser } from '@/lib/api'
import { useUserRole } from '@/hooks/use-user-role'

interface TeamInfo {
  id: number
  name: string
  age_group: string
  display_name: string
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

interface CoachRegistrationsResponse {
  summary: {
    tracked_players: number
    complete: number
    incomplete: number
    pending: number
  }
  results: RegistrationItem[]
}

interface PlayerOption extends ApiUser {}

interface CreateRegistrationFormData {
  player_id: string
  team_id: string
  completed_documents: string
  total_documents: string
  notes: string
}

const emptyRegistrationForm: CreateRegistrationFormData = {
  player_id: '',
  team_id: '',
  completed_documents: '0',
  total_documents: '3',
  notes: '',
}

interface EditRegistrationFormData {
  completed_documents: string
  total_documents: string
  notes: string
}

const emptyEditRegistrationForm: EditRegistrationFormData = {
  completed_documents: '0',
  total_documents: '0',
  notes: '',
}

export default function RegistrationsPage() {
  const { role, token, isLoading } = useUserRole()
  const [data, setData] = useState<CoachRegistrationsResponse | null>(null)
  const [playerOptions, setPlayerOptions] = useState<PlayerOption[]>([])
  const [teamOptions, setTeamOptions] = useState<TeamInfo[]>([])
  const [pageLoading, setPageLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false)
  const [formState, setFormState] = useState<CreateRegistrationFormData>(emptyRegistrationForm)
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false)
  const [selectedRegistration, setSelectedRegistration] = useState<RegistrationItem | null>(null)
  const [editFormState, setEditFormState] = useState<EditRegistrationFormData>(
    emptyEditRegistrationForm
  )
  const [formError, setFormError] = useState<string | null>(null)
  const [editFormError, setEditFormError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isUpdating, setIsUpdating] = useState(false)

  useEffect(() => {
    if (!token || (role !== 'player' && role !== 'coach' && role !== 'admin')) {
      setPageLoading(false)
      return
    }

    let isCancelled = false

    async function loadRegistrations() {
      try {
        const response = await apiRequest<CoachRegistrationsResponse>(
          role === 'player'
            ? '/registrations/me/'
            : role === 'admin'
              ? '/admin/registrations/'
              : '/registrations/coach/',
          {
            token,
          }
        )

        let nextPlayers: PlayerOption[] = []
        let nextTeams: TeamInfo[] = []

        if (role === 'admin') {
          const [usersResponse, teamsResponse] = await Promise.all([
            apiRequest<{ results: PlayerOption[] }>('/admin/users/', { token }),
            apiRequest<{ results: TeamInfo[] }>('/teams/', { token }),
          ])

          nextPlayers = usersResponse.results.filter((user) => user.role === 'player')
          nextTeams = teamsResponse.results
        }

        if (!isCancelled) {
          setData(response)
          setPlayerOptions(nextPlayers)
          setTeamOptions(nextTeams)
          setError(null)
        }
      } catch (err) {
        if (!isCancelled) {
          setError(err instanceof ApiError ? err.message : 'Unable to load registrations.')
        }
      } finally {
        if (!isCancelled) {
          setPageLoading(false)
        }
      }
    }

    loadRegistrations()

    return () => {
      isCancelled = true
    }
  }, [role, token])

  const createRegistration = async () => {
    if (!token || role !== 'admin') {
      return
    }

    setIsSubmitting(true)
    setFormError(null)

    try {
      const response = await apiRequest<{ registration: RegistrationItem }>('/admin/registrations/', {
        method: 'POST',
        token,
        body: {
          player_id: Number(formState.player_id),
          team_id: Number(formState.team_id),
          completed_documents: Number(formState.completed_documents),
          total_documents: Number(formState.total_documents),
          notes: formState.notes,
        },
      })

      setData((current) => {
        if (!current) {
          return current
        }

        const nextResults = [response.registration, ...current.results].sort((left, right) =>
          `${left.team.display_name}-${left.player.name}`.localeCompare(
            `${right.team.display_name}-${right.player.name}`
          )
        )

        return {
          summary: summarizeRegistrations(nextResults),
          results: nextResults,
        }
      })

      setFormState(emptyRegistrationForm)
      setFormError(null)
      setIsCreateDialogOpen(false)
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Unable to create registration.')
    } finally {
      setIsSubmitting(false)
    }
  }

  const openEditDialog = (registration: RegistrationItem) => {
    setSelectedRegistration(registration)
    setEditFormState({
      completed_documents: String(registration.completed_documents),
      total_documents: String(registration.total_documents),
      notes: registration.notes,
    })
    setEditFormError(null)
    setIsEditDialogOpen(true)
  }

  const updateRegistration = async () => {
    if (!token || role !== 'admin' || !selectedRegistration) {
      return
    }

    setIsUpdating(true)
    setEditFormError(null)

    try {
      const response = await apiRequest<{ registration: RegistrationItem }>(
        `/admin/registrations/${selectedRegistration.id}/`,
        {
          method: 'PATCH',
          token,
          body: {
            completed_documents: Number(editFormState.completed_documents),
            total_documents: Number(editFormState.total_documents),
            notes: editFormState.notes,
          },
        }
      )

      setData((current) => {
        if (!current) {
          return current
        }

        const nextResults = current.results.map((registration) =>
          registration.id === response.registration.id ? response.registration : registration
        )

        return {
          summary: summarizeRegistrations(nextResults),
          results: nextResults,
        }
      })

      setIsEditDialogOpen(false)
      setSelectedRegistration(null)
      setEditFormState(emptyEditRegistrationForm)
    } catch (err) {
      setEditFormError(err instanceof ApiError ? err.message : 'Unable to update registration.')
    } finally {
      setIsUpdating(false)
    }
  }

  if (isLoading || pageLoading) {
    return (
      <div className="flex bg-background min-h-screen">
        <DashboardSidebar />
        <main className="flex-1 flex items-center justify-center">
          <p className="text-muted-foreground">{"Loading registrations..."}</p>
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
                <h1 className="text-3xl font-bold text-foreground">
                  {role === 'player' ? "My Registration Status" : "Registration Tracking"}
                </h1>
                <p className="text-muted-foreground mt-1">
                  {role === 'player'
                    ? "Review your registration progress and missing requirements."
                    : role === 'admin'
                    ? "Monitor registration progress across the full club and add new registrations."
                    : "Monitor document completion for players on your assigned teams."}
                </p>
              </div>
            </div>

            {role === 'admin' && (
              <>
                <Dialog open={isCreateDialogOpen} onOpenChange={setIsCreateDialogOpen}>
                  <DialogTrigger asChild>
                    <Button className="gap-2">
                      <Plus className="w-4 h-4" />
                      {"Create Registration"}
                    </Button>
                  </DialogTrigger>
                  <DialogContent className="max-w-2xl">
                    <DialogHeader>
                      <DialogTitle>{"Create Registration Record"}</DialogTitle>
                      <DialogDescription>
                        {"Create the team registration first, then add the player to the roster from the team page."}
                      </DialogDescription>
                    </DialogHeader>

                    <div className="space-y-4">
                      <div className="grid gap-4 md:grid-cols-2">
                        <div className="space-y-2">
                          <Label htmlFor="registration-player">Player</Label>
                          <Select
                            value={formState.player_id}
                            onValueChange={(value) =>
                              setFormState((current) => ({ ...current, player_id: value }))
                            }
                          >
                            <SelectTrigger id="registration-player" className="w-full min-w-0">
                              <SelectValue placeholder={"Select player"} />
                            </SelectTrigger>
                            <SelectContent>
                              {playerOptions.map((player) => (
                                <SelectItem
                                  key={player.id}
                                  value={String(player.id)}
                                  className="whitespace-normal break-words"
                                >
                                  {player.display_name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>

                        <div className="space-y-2">
                          <Label htmlFor="registration-team">Team</Label>
                          <Select
                            value={formState.team_id}
                            onValueChange={(value) =>
                              setFormState((current) => ({ ...current, team_id: value }))
                            }
                          >
                            <SelectTrigger id="registration-team" className="w-full min-w-0">
                              <SelectValue placeholder={"Select team"} />
                            </SelectTrigger>
                            <SelectContent>
                              {teamOptions.map((team) => (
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
                      </div>

                      <RegistrationProgressFields
                        prefix="registration"
                        completedDocuments={formState.completed_documents}
                        totalDocuments={formState.total_documents}
                        notes={formState.notes}
                        onCompletedDocumentsChange={(value) =>
                          setFormState((current) => ({ ...current, completed_documents: value }))
                        }
                        onTotalDocumentsChange={(value) =>
                          setFormState((current) => ({ ...current, total_documents: value }))
                        }
                        onNotesChange={(value) =>
                          setFormState((current) => ({ ...current, notes: value }))
                        }
                      />

                      {formError ? <p className="text-sm text-destructive">{formError}</p> : null}

                      <div className="flex justify-end gap-3 pt-2">
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => {
                            setIsCreateDialogOpen(false)
                            setFormError(null)
                            setFormState(emptyRegistrationForm)
                          }}
                        >
                          {"Cancel"}
                        </Button>
                        <Button type="button" onClick={createRegistration} disabled={isSubmitting}>
                          {isSubmitting ? 'Creating...' : "Create Registration"}
                        </Button>
                      </div>
                    </div>
                  </DialogContent>
                </Dialog>

                <Dialog
                  open={isEditDialogOpen}
                  onOpenChange={(open) => {
                    setIsEditDialogOpen(open)
                    if (!open) {
                      setSelectedRegistration(null)
                      setEditFormError(null)
                      setEditFormState(emptyEditRegistrationForm)
                    }
                  }}
                >
                  <DialogContent className="max-w-2xl">
                    <DialogHeader>
                      <DialogTitle>{"Edit Registration Record"}</DialogTitle>
                      <DialogDescription>
                        {"Update the document progress after the player submits missing items outside the app."}
                      </DialogDescription>
                    </DialogHeader>

                    <div className="space-y-4">
                      <div className="grid gap-4 md:grid-cols-2">
                        <div className="space-y-2">
                          <Label>Player</Label>
                          <div className="min-h-9 rounded-md border border-input bg-muted/30 px-3 py-2 text-sm text-foreground break-words">
                            {selectedRegistration?.player.name ?? 'Selected player'}
                          </div>
                        </div>
                        <div className="space-y-2">
                          <Label>Team</Label>
                          <div className="min-h-9 rounded-md border border-input bg-muted/30 px-3 py-2 text-sm text-foreground break-words">
                            {selectedRegistration?.team.display_name ?? 'Selected team'}
                          </div>
                        </div>
                      </div>

                      <RegistrationProgressFields
                        prefix="edit-registration"
                        completedDocuments={editFormState.completed_documents}
                        totalDocuments={editFormState.total_documents}
                        notes={editFormState.notes}
                        onCompletedDocumentsChange={(value) =>
                          setEditFormState((current) => ({ ...current, completed_documents: value }))
                        }
                        onTotalDocumentsChange={(value) =>
                          setEditFormState((current) => ({ ...current, total_documents: value }))
                        }
                        onNotesChange={(value) =>
                          setEditFormState((current) => ({ ...current, notes: value }))
                        }
                      />

                      {editFormError ? <p className="text-sm text-destructive">{editFormError}</p> : null}

                      <div className="flex justify-end gap-3 pt-2">
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => {
                            setIsEditDialogOpen(false)
                            setSelectedRegistration(null)
                            setEditFormError(null)
                            setEditFormState(emptyEditRegistrationForm)
                          }}
                        >
                          {"Cancel"}
                        </Button>
                        <Button type="button" onClick={updateRegistration} disabled={isUpdating}>
                          {isUpdating ? "Saving..." : "Save Changes"}
                        </Button>
                      </div>
                    </div>
                  </DialogContent>
                </Dialog>
              </>
            )}
          </div>
        </div>

        <div className="p-8 space-y-6">
          {error && (
            <Card className="border-destructive/20 bg-destructive/5 p-4 text-destructive">
              {error}
            </Card>
          )}

          {role !== 'player' && role !== 'coach' && role !== 'admin' ? (
            <Card className="border border-border bg-white dark:bg-slate-800 p-8">
              <p className="text-muted-foreground">
                Registration tracking is currently unavailable for this account.
              </p>
            </Card>
          ) : !data ? (
            <Card className="border border-border bg-white dark:bg-slate-800 p-8">
              <p className="text-muted-foreground">{"No registration data is available."}</p>
            </Card>
          ) : (
            <>
              <div className="grid md:grid-cols-4 gap-4">
                <SummaryCard
                  label={role === 'player' ? 'My Teams' : 'Tracked Players'}
                  value={String(data.summary.tracked_players)}
                />
                <SummaryCard label="Complete" value={String(data.summary.complete)} accent="text-green-600" />
                <SummaryCard label="Incomplete" value={String(data.summary.incomplete)} accent="text-orange-600" />
                <SummaryCard label="Pending" value={String(data.summary.pending)} accent="text-blue-600" />
              </div>

              <Card className="border border-border bg-white dark:bg-slate-800 p-6">
                <div className="flex items-center justify-between mb-6">
                  <div>
                    <h2 className="text-xl font-bold text-foreground">
                      {role === 'player' ? 'My Registration Records' : 'Players Requiring Follow-up'}
                    </h2>
                    <p className="text-sm text-muted-foreground mt-1">
                      {role === 'player'
                        ? 'Keep your profile and documents complete before the next competition cycle.'
                        : role === 'admin'
                        ? 'Review registration progress across every team in the club.'
                        : 'Review registration progress across your roster.'}
                    </p>
                  </div>
                </div>

                <div className="space-y-4">
                  {data.results.map((registration) => {
                    const progress = registration.total_documents
                      ? Math.round(
                          (registration.completed_documents / registration.total_documents) * 100
                        )
                      : 0

                    return (
                      <div
                        key={registration.id}
                        className="rounded-lg border border-border bg-background p-5"
                      >
                        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
                          <div className="space-y-3 flex-1">
                            <div>
                              <h3 className="font-semibold text-foreground break-words">
                                {role === 'player' ? registration.team.display_name : registration.player.name}
                              </h3>
                              <p className="text-sm text-muted-foreground break-words">
                                {role === 'player'
                                  ? registration.player.email
                                  : `${registration.player.email} • ${registration.team.display_name}`}
                              </p>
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

                            {registration.notes && (
                              <div className="rounded-lg border border-border bg-white dark:bg-slate-800 p-4 text-sm text-foreground">
                                <div className="flex items-center gap-2 mb-2">
                                  <FileText className="w-4 h-4 text-muted-foreground" />
                                  <span className="font-medium">Notes</span>
                                </div>
                                {registration.notes}
                              </div>
                            )}
                          </div>

                          <div className="lg:w-56 space-y-3">
                            {statusBadge(registration.status)}
                            <div className="rounded-lg border border-border bg-white dark:bg-slate-800 p-4 text-sm">
                              <div className="flex items-center gap-2 mb-2">
                                {registration.status === 'complete' ? (
                                  <CheckCircle className="w-4 h-4 text-green-600" />
                                ) : registration.status === 'pending' ? (
                                  <Clock className="w-4 h-4 text-blue-600" />
                                ) : (
                                  <ShieldAlert className="w-4 h-4 text-orange-600" />
                                )}
                                <span className="font-medium text-foreground">Last Updated</span>
                              </div>
                              <p className="text-muted-foreground">
                                {formatDateTime(registration.updated_at)}
                              </p>
                            </div>
                            {role === 'admin' && (
                              <Button
                                type="button"
                                variant="outline"
                                className="w-full gap-2"
                                onClick={() => openEditDialog(registration)}
                              >
                                <FilePenLine className="w-4 h-4" />
                                {"Update Progress"}
                              </Button>
                            )}
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </Card>
            </>
          )}
        </div>
      </main>
    </div>
  )
}

function summarizeRegistrations(registrations: RegistrationItem[]) {
  return registrations.reduce(
    (summary, registration) => {
      summary.tracked_players += 1
      summary[registration.status] += 1
      return summary
    },
    {
      tracked_players: 0,
      complete: 0,
      incomplete: 0,
      pending: 0,
    }
  )
}

function RegistrationProgressFields({
  prefix,
  completedDocuments,
  totalDocuments,
  notes,
  onCompletedDocumentsChange,
  onTotalDocumentsChange,
  onNotesChange,
}: {
  prefix: string
  completedDocuments: string
  totalDocuments: string
  notes: string
  onCompletedDocumentsChange: (value: string) => void
  onTotalDocumentsChange: (value: string) => void
  onNotesChange: (value: string) => void
}) {
  const derivedStatus = deriveRegistrationStatus(completedDocuments, totalDocuments)

  return (
    <>
      <div className="grid gap-4 md:grid-cols-3">
        <div className="space-y-2">
          <Label>Derived Status</Label>
          <div className="min-h-9 rounded-md border border-input bg-muted/30 px-3 py-2 text-sm text-foreground">
            {derivedStatus.label}
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor={`${prefix}-completed-docs`}>Completed Documents</Label>
          <Input
            id={`${prefix}-completed-docs`}
            type="number"
            min="0"
            value={completedDocuments}
            onChange={(event) => onCompletedDocumentsChange(event.target.value)}
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor={`${prefix}-total-docs`}>Total Documents</Label>
          <Input
            id={`${prefix}-total-docs`}
            type="number"
            min="0"
            value={totalDocuments}
            onChange={(event) => onTotalDocumentsChange(event.target.value)}
          />
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor={`${prefix}-notes`}>Notes</Label>
        <Textarea
          id={`${prefix}-notes`}
          value={notes}
          onChange={(event) => onNotesChange(event.target.value)}
          placeholder="Missing documents, pending approvals, or other follow-up notes"
          rows={4}
        />
      </div>
    </>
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

function statusBadge(status: RegistrationItem['status']) {
  switch (status) {
    case 'complete':
      return <Badge className="bg-green-100 text-green-800 border-green-200">Complete</Badge>
    case 'pending':
      return <Badge className="bg-blue-100 text-blue-800 border-blue-200">Pending</Badge>
    default:
      return <Badge className="bg-orange-100 text-orange-800 border-orange-200">Incomplete</Badge>
  }
}

function deriveRegistrationStatus(completedDocuments: string, totalDocuments: string) {
  const completed = Number(completedDocuments)
  const total = Number(totalDocuments)

  if (!Number.isFinite(completed) || !Number.isFinite(total) || total <= 0 || completed <= 0) {
    return {
      value: 'pending' as const,
      label: 'Pending',
    }
  }

  if (completed >= total) {
    return {
      value: 'complete' as const,
      label: 'Complete',
    }
  }

  return {
    value: 'incomplete' as const,
    label: 'Incomplete',
  }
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
