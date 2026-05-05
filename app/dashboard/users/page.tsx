'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Shield, UserCheck, UserPlus, UserX, Users } from 'lucide-react'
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
import { Checkbox } from '@/components/ui/checkbox'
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
import { apiRequest, ApiError, type ApiUser } from '@/lib/api'
import { PLAYER_POSITION_OPTIONS, type PlayerPosition } from '@/lib/player-positions'
import { useUserRole } from '@/hooks/use-user-role'

interface AssignedTeam {
  team_id: number
  team_name: string
  team_display_name: string
  assignment_role: 'player' | 'coach'
}

interface RegisteredTeam {
  team_id: number
  team_name: string
  team_display_name: string
}

interface ManagedUser extends ApiUser {
  assigned_teams: AssignedTeam[]
  registered_teams: RegisteredTeam[]
}

interface TeamOption {
  id: number
  name: string
  age_group: string
  display_name: string
}

interface CreateUserFormData {
  full_name: string
  email: string
  password: string
  role: 'player' | 'coach' | 'admin'
  position: PlayerPosition | ''
  jersey_number: string
}

const DEFAULT_CREATE_USER_PASSWORD = 'password123'

const emptyCreateUserForm: CreateUserFormData = {
  full_name: '',
  email: '',
  password: DEFAULT_CREATE_USER_PASSWORD,
  role: 'player',
  position: '',
  jersey_number: '',
}

export default function UsersPage() {
  const { role, token, user: currentUser, isLoading } = useUserRole()
  const [users, setUsers] = useState<ManagedUser[]>([])
  const [teams, setTeams] = useState<TeamOption[]>([])
  const [selectedUserId, setSelectedUserId] = useState<number | null>(null)
  const [draftRole, setDraftRole] = useState<'player' | 'coach' | 'admin'>('player')
  const [draftTeamIds, setDraftTeamIds] = useState<number[]>([])
  const [draftPlayerTeamId, setDraftPlayerTeamId] = useState<number | null>(null)
  const [draftPosition, setDraftPosition] = useState<PlayerPosition | ''>('')
  const [draftJerseyNumber, setDraftJerseyNumber] = useState('')
  const [pageLoading, setPageLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false)
  const [createForm, setCreateForm] = useState<CreateUserFormData>(emptyCreateUserForm)
  const [createTeamIds, setCreateTeamIds] = useState<number[]>([])
  const [createError, setCreateError] = useState<string | null>(null)
  const [isCreating, setIsCreating] = useState(false)
  const [statusSavingUserId, setStatusSavingUserId] = useState<number | null>(null)
  const [pendingStatusUser, setPendingStatusUser] = useState<ManagedUser | null>(null)
  const [createEmailWasEdited, setCreateEmailWasEdited] = useState(false)

  const selectedUser = useMemo(
    () => users.find((user) => user.id === selectedUserId) ?? null,
    [selectedUserId, users]
  )
  const clubName = currentUser?.club?.name ?? ''
  const generatedCreateEmail = useMemo(
    () => generateSuggestedEmail(createForm.full_name, clubName, users),
    [clubName, createForm.full_name, users]
  )

  useEffect(() => {
    if (!token || role !== 'admin') {
      setPageLoading(false)
      return
    }

    let isCancelled = false

    async function loadData() {
      try {
        const [usersResponse, teamsResponse] = await Promise.all([
          apiRequest<{ results: ManagedUser[] }>('/admin/users/', { token }),
          apiRequest<{ results: TeamOption[] }>('/teams/', { token }),
        ])

        if (!isCancelled) {
          setUsers(usersResponse.results)
          setTeams(teamsResponse.results)
          setError(null)
        }
      } catch (err) {
        if (!isCancelled) {
          setError(err instanceof ApiError ? err.message : 'Unable to load user management.')
        }
      } finally {
        if (!isCancelled) {
          setPageLoading(false)
        }
      }
    }

    loadData()

    return () => {
      isCancelled = true
    }
  }, [role, token])

  const openEditor = (user: ManagedUser) => {
    setSelectedUserId(user.id)
    setDraftRole(user.role)
    setDraftTeamIds(
      user.assigned_teams
        .filter((assignment) => assignment.assignment_role === 'coach')
        .map((assignment) => assignment.team_id)
    )
    setDraftPlayerTeamId(
      user.assigned_teams.find((assignment) => assignment.assignment_role === 'player')?.team_id ?? null
    )
    setDraftPosition((user.position as PlayerPosition | undefined) ?? '')
    setDraftJerseyNumber(user.jersey_number ?? '')
  }

  const toggleTeam = (teamId: number, checked: boolean) => {
    setDraftTeamIds((current) =>
      checked ? [...current, teamId] : current.filter((value) => value !== teamId)
    )
  }

  const toggleCreateTeam = (teamId: number, checked: boolean) => {
    setCreateTeamIds((current) =>
      checked ? [...current, teamId] : current.filter((value) => value !== teamId)
    )
  }

  const reloadUsers = async () => {
    if (!token) {
      return
    }

    const response = await apiRequest<{ results: ManagedUser[] }>('/admin/users/', { token })
    setUsers(response.results)
  }

  const saveChanges = async () => {
    if (!token || !selectedUser) {
      return
    }

    setIsSaving(true)
    try {
      await apiRequest<{ user: ManagedUser }>(`/admin/users/${selectedUser.id}/`, {
        method: 'PATCH',
        token,
        body: {
          role: draftRole,
          coach_team_ids: draftRole === 'coach' ? draftTeamIds : [],
          player_team_id: draftRole === 'player' ? draftPlayerTeamId : null,
          position: draftRole === 'player' ? draftPosition : '',
          jersey_number: draftRole === 'player' ? draftJerseyNumber : '',
        },
      })

      await reloadUsers()
      setSelectedUserId(null)
      setError(null)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to save user changes.')
    } finally {
      setIsSaving(false)
    }
  }

  const toggleUserStatus = async (user: ManagedUser) => {
    if (currentUser?.id === user.id) {
      return
    }

    setPendingStatusUser(user)
  }

  const confirmUserStatusChange = async () => {
    if (!token || !pendingStatusUser) {
      return
    }

    const nextActive = !pendingStatusUser.is_active

    setStatusSavingUserId(pendingStatusUser.id)
    try {
      await apiRequest(`/admin/users/${pendingStatusUser.id}/status/`, {
        method: 'PATCH',
        token,
        body: { is_active: nextActive },
      })

      await reloadUsers()
      if (!nextActive && selectedUserId === pendingStatusUser.id) {
        setSelectedUserId(null)
      }
      setError(null)
      setPendingStatusUser(null)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to update account status.')
    } finally {
      setStatusSavingUserId(null)
    }
  }

  const createUser = async () => {
    if (!token) {
      return
    }

    if (createForm.role === 'player' && !createForm.position) {
      setCreateError('Select a playing position before creating a player account.')
      return
    }

    setIsCreating(true)
    setCreateError(null)

    try {
      const response = await apiRequest<{ user: ManagedUser }>('/admin/users/', {
        method: 'POST',
        token,
        body: {
          ...createForm,
          position: createForm.role === 'player' ? createForm.position : '',
          jersey_number: createForm.role === 'player' ? createForm.jersey_number : '',
          team_ids: createForm.role === 'coach' ? createTeamIds : [],
        },
      })

      setUsers((current) =>
        [...current, response.user].sort((left, right) =>
          left.display_name.localeCompare(right.display_name)
        )
      )
      setCreateForm(emptyCreateUserForm)
      setCreateTeamIds([])
      setCreateError(null)
      setCreateEmailWasEdited(false)
      setIsCreateDialogOpen(false)
    } catch (err) {
      setCreateError(err instanceof ApiError ? err.message : 'Unable to create user.')
    } finally {
      setIsCreating(false)
    }
  }

  if (isLoading || pageLoading) {
    return (
      <div className="flex bg-background min-h-screen">
        <DashboardSidebar />
        <main className="flex-1 flex items-center justify-center">
          <p className="text-muted-foreground">Loading users...</p>
        </main>
      </div>
    )
  }

  if (role !== 'admin') {
    return (
      <div className="flex bg-background min-h-screen">
        <DashboardSidebar />
        <main className="flex-1 flex items-center justify-center p-8">
          <Card className="border border-border bg-white dark:bg-slate-800 p-8 text-center">
            <Shield className="w-12 h-12 text-muted-foreground mx-auto mb-4" />
            <h2 className="text-xl font-bold text-foreground mb-2">Access Denied</h2>
            <p className="text-muted-foreground">Only admins can manage users and coach assignments.</p>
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
          open={pendingStatusUser !== null}
          onOpenChange={(open) => {
            if (!open && statusSavingUserId === null) {
              setPendingStatusUser(null)
            }
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {pendingStatusUser?.is_active ? 'Deactivate Club Account' : 'Reactivate Club Account'}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {pendingStatusUser?.is_active
                  ? `This will prevent ${pendingStatusUser.display_name} from signing in and remove them from all active team rosters without deleting their history.`
                  : `This will restore ${pendingStatusUser?.display_name}'s access. Team assignments can then be added back where needed.`}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={statusSavingUserId !== null}>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={confirmUserStatusChange} disabled={statusSavingUserId !== null}>
                {statusSavingUserId !== null
                  ? pendingStatusUser?.is_active
                    ? 'Deactivating...'
                    : 'Reactivating...'
                  : pendingStatusUser?.is_active
                    ? 'Deactivate'
                    : 'Reactivate'}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <div className="border-b border-border bg-white dark:bg-slate-800 sticky top-0 z-40">
          <div className="px-8 py-6 flex items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <Link href="/dashboard" className="p-2 hover:bg-accent rounded-lg transition-colors">
                <ArrowLeft className="w-5 h-5 text-muted-foreground" />
              </Link>
              <div>
                <h1 className="text-3xl font-bold text-foreground flex items-center gap-2">
                  <Users className="w-8 h-8 text-primary" />
                  User Management
                </h1>
                <p className="text-muted-foreground mt-1">
                  Create user accounts, assign roles, and manage active team assignments.
                </p>
              </div>
            </div>

            <Dialog
              open={isCreateDialogOpen}
              onOpenChange={(open) => {
                setIsCreateDialogOpen(open)
                if (!open) {
                  setCreateError(null)
                  setCreateForm(emptyCreateUserForm)
                  setCreateTeamIds([])
                  setCreateEmailWasEdited(false)
                }
              }}
            >
              <DialogTrigger asChild>
                <Button className="gap-2">
                  <UserPlus className="w-4 h-4" />
                  Create User
                </Button>
              </DialogTrigger>
              <DialogContent className="max-w-xl">
                <DialogHeader>
                  <DialogTitle>Create User Account</DialogTitle>
                  <DialogDescription>
                    Create a club account directly. Coach accounts can be assigned to teams immediately.
                  </DialogDescription>
                </DialogHeader>

                <div className="space-y-4">
                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="space-y-2">
                      <Label htmlFor="create-user-full-name">Full Name</Label>
                      <Input
                        id="create-user-full-name"
                        value={createForm.full_name}
                        onChange={(event) => {
                          const nextFullName = event.target.value
                          setCreateForm((current) => ({
                            ...current,
                            full_name: nextFullName,
                            email: createEmailWasEdited
                              ? current.email
                              : generateSuggestedEmail(nextFullName, clubName, users),
                          }))
                        }}
                        placeholder="David Smith"
                      />
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="create-user-role">Role</Label>
                      <Select
                        value={createForm.role}
                        onValueChange={(value: 'player' | 'coach' | 'admin') => {
                          setCreateForm((current) => ({
                            ...current,
                            role: value,
                            position: value === 'player' ? current.position : '',
                            jersey_number: value === 'player' ? current.jersey_number : '',
                          }))
                          if (value !== 'coach') {
                            setCreateTeamIds([])
                          }
                        }}
                      >
                        <SelectTrigger id="create-user-role" className="w-full min-w-0">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="player">Player</SelectItem>
                          <SelectItem value="coach">Coach</SelectItem>
                          <SelectItem value="admin">Admin</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  {createForm.role === 'player' && (
                    <div className="grid gap-4 md:grid-cols-2">
                      <div className="space-y-2">
                        <Label htmlFor="create-user-position">Playing Position</Label>
                        <Select
                          value={createForm.position || undefined}
                          onValueChange={(value: PlayerPosition) =>
                            setCreateForm((current) => ({
                              ...current,
                              position: value,
                            }))
                          }
                        >
                          <SelectTrigger id="create-user-position" className="w-full min-w-0">
                            <SelectValue placeholder="Select player position" />
                          </SelectTrigger>
                          <SelectContent>
                            {PLAYER_POSITION_OPTIONS.map((option) => (
                              <SelectItem key={option.value} value={option.value}>
                                {option.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="create-user-jersey">Jersey Number</Label>
                        <Input
                          id="create-user-jersey"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          value={createForm.jersey_number}
                          onChange={(event) =>
                            setCreateForm((current) => ({
                              ...current,
                              jersey_number: event.target.value.replace(/\D+/g, '').slice(0, 3),
                            }))
                          }
                          placeholder="12"
                        />
                      </div>
                    </div>
                  )}

                  <div className="space-y-2">
                    <Label htmlFor="create-user-email">Email Address</Label>
                    <Input
                      id="create-user-email"
                      type="email"
                      value={createForm.email}
                      onChange={(event) => {
                        setCreateEmailWasEdited(true)
                        setCreateForm((current) => ({
                          ...current,
                          email: event.target.value,
                        }))
                      }}
                      placeholder={generatedCreateEmail || 'user@clubname.com'}
                    />
                    <p className="text-xs text-muted-foreground">
                      Generated from the user name and this club domain. You can still edit it.
                    </p>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="create-user-password">Temporary Password</Label>
                    <Input
                      id="create-user-password"
                      type="password"
                      value={createForm.password}
                      onChange={(event) =>
                        setCreateForm((current) => ({
                          ...current,
                          password: event.target.value,
                        }))
                      }
                      placeholder={DEFAULT_CREATE_USER_PASSWORD}
                    />
                    <p className="text-xs text-muted-foreground">
                      Default temporary password is <span className="font-medium">password123</span>.
                    </p>
                  </div>

                  {createForm.role === 'coach' && (
                    <div className="space-y-3">
                      <p className="text-sm font-medium text-muted-foreground">Assigned Teams</p>
                      <div className="grid gap-3 md:grid-cols-2">
                        {teams.map((team) => (
                          <label
                            key={`create-${team.id}`}
                            className="flex items-center gap-3 rounded-lg border border-border bg-white dark:bg-slate-800 p-4"
                          >
                            <Checkbox
                              checked={createTeamIds.includes(team.id)}
                              onCheckedChange={(checked) => toggleCreateTeam(team.id, Boolean(checked))}
                            />
                            <span className="min-w-0 break-words text-sm font-medium text-foreground">
                              {team.display_name}
                            </span>
                          </label>
                        ))}
                      </div>
                    </div>
                  )}

                  {createError ? <p className="text-sm text-destructive">{createError}</p> : null}

                  <div className="flex justify-end gap-3 pt-2">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setIsCreateDialogOpen(false)
                        setCreateError(null)
                        setCreateForm(emptyCreateUserForm)
                        setCreateTeamIds([])
                        setCreateEmailWasEdited(false)
                      }}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      onClick={createUser}
                      disabled={isCreating || (createForm.role === 'player' && !createForm.position)}
                    >
                      {isCreating ? 'Creating...' : 'Create User'}
                    </Button>
                  </div>
                </div>
              </DialogContent>
            </Dialog>
          </div>
        </div>

        <div className="p-8 space-y-6">
          {error && (
            <Card className="border-destructive/20 bg-destructive/5 p-4 text-destructive">
              {error}
            </Card>
          )}

          {users.map((user) => {
            const isCurrentUser = currentUser?.id === user.id

            return (
              <Card key={user.id} className="border border-border bg-white dark:bg-slate-800 p-6">
                <div className="flex flex-col xl:flex-row xl:items-start xl:justify-between gap-6">
                  <div className="space-y-3 flex-1">
                    <div>
                      <h2 className="text-lg font-bold text-foreground">{user.display_name}</h2>
                      <p className="text-sm text-muted-foreground">{user.email}</p>
                    </div>
                  <div className="flex flex-wrap gap-2">
                    {roleBadge(user.role)}
                    {user.role === 'player' && user.position_label ? (
                      <Badge variant="outline">{user.position_label}</Badge>
                    ) : null}
                    {user.role === 'player' && user.jersey_number ? (
                      <Badge variant="outline">#{user.jersey_number}</Badge>
                    ) : null}
                    {statusBadge(user.is_active)}
                    {user.assigned_teams.map((assignment) => (
                      <Badge key={`${user.id}-${assignment.assignment_role}-${assignment.team_id}`} variant="outline">
                        <span className="whitespace-normal break-words text-left">
                          {assignment.assignment_role === 'coach' ? 'Coach: ' : 'Player: '}
                          {assignment.team_display_name}
                        </span>
                      </Badge>
                    ))}
                    {isCurrentUser && <Badge variant="outline">You</Badge>}
                  </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant={user.is_active ? 'destructive' : 'secondary'}
                      onClick={() => toggleUserStatus(user)}
                      disabled={statusSavingUserId === user.id || isCurrentUser}
                    >
                      {isCurrentUser ? (
                        'Current User'
                      ) : statusSavingUserId === user.id ? (
                        user.is_active ? 'Deactivating...' : 'Reactivating...'
                      ) : user.is_active ? (
                        <>
                          <UserX className="w-4 h-4" />
                          Deactivate
                        </>
                      ) : (
                        <>
                          <UserCheck className="w-4 h-4" />
                          Reactivate
                        </>
                      )}
                    </Button>
                    <Button variant="outline" onClick={() => openEditor(user)}>
                      {selectedUserId === user.id ? 'Editing' : 'Edit'}
                    </Button>
                  </div>
                </div>

                {selectedUserId === user.id && (
                  <div className="mt-6 rounded-lg border border-border bg-background p-5 space-y-5">
                    {isCurrentUser && (
                      <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-950">
                        Your own account cannot be deactivated from this screen.
                      </div>
                    )}
                    {!user.is_active && (
                      <div className="rounded-lg border border-orange-200 bg-orange-50 p-4 text-sm text-orange-950">
                        This account is inactive. The user cannot sign in until the account is reactivated.
                      </div>
                    )}
                    <div className="space-y-2">
                      <p className="text-sm font-medium text-muted-foreground">User Role</p>
                      <Select
                        value={draftRole}
                        onValueChange={(value: 'player' | 'coach' | 'admin') => {
                          setDraftRole(value)
                          if (value !== 'coach') {
                            setDraftTeamIds([])
                          }
                          if (value !== 'player') {
                            setDraftPlayerTeamId(null)
                            setDraftPosition('')
                            setDraftJerseyNumber('')
                          } else {
                            setDraftPosition(
                              (selectedUser?.position as PlayerPosition | undefined) ?? draftPosition
                            )
                            setDraftJerseyNumber(selectedUser?.jersey_number ?? draftJerseyNumber)
                            setDraftPlayerTeamId(
                              selectedUser?.assigned_teams.find(
                                (assignment) => assignment.assignment_role === 'player'
                              )?.team_id ?? null
                            )
                          }
                        }}
                      >
                        <SelectTrigger className="max-w-xs w-full min-w-0">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="player">Player</SelectItem>
                          <SelectItem value="coach">Coach</SelectItem>
                          <SelectItem value="admin">Admin</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    {draftRole === 'coach' && (
                      <div className="space-y-3">
                        <p className="text-sm font-medium text-muted-foreground">Assigned Teams</p>
                        <div className="grid md:grid-cols-2 gap-3">
                          {teams.map((team) => (
                            <label
                              key={team.id}
                              className="flex items-center gap-3 rounded-lg border border-border bg-white dark:bg-slate-800 p-4"
                            >
                              <Checkbox
                                checked={draftTeamIds.includes(team.id)}
                                onCheckedChange={(checked) => toggleTeam(team.id, Boolean(checked))}
                              />
                              <span className="min-w-0 break-words text-sm font-medium text-foreground">
                                {team.display_name}
                              </span>
                            </label>
                          ))}
                        </div>
                      </div>
                    )}

                    {draftRole === 'player' && (
                      <div className="space-y-5">
                        <div className="space-y-2">
                          <p className="text-sm font-medium text-muted-foreground">Playing Position</p>
                          <Select
                            value={draftPosition || undefined}
                            onValueChange={(value: PlayerPosition) => setDraftPosition(value)}
                          >
                            <SelectTrigger className="max-w-xs w-full min-w-0">
                              <SelectValue placeholder="Select player position" />
                            </SelectTrigger>
                            <SelectContent>
                              {PLAYER_POSITION_OPTIONS.map((option) => (
                                <SelectItem key={option.value} value={option.value}>
                                  {option.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>

                        <div className="space-y-2">
                          <p className="text-sm font-medium text-muted-foreground">Jersey Number</p>
                          <Input
                            className="max-w-xs"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            value={draftJerseyNumber}
                            onChange={(event) =>
                              setDraftJerseyNumber(event.target.value.replace(/\D+/g, '').slice(0, 3))
                            }
                            placeholder="12"
                          />
                        </div>

                        <div className="space-y-3">
                          <p className="text-sm font-medium text-muted-foreground">Active Team Roster</p>
                          {user.registered_teams.length > 0 ? (
                            <>
                              <Select
                                value={draftPlayerTeamId !== null ? String(draftPlayerTeamId) : 'none'}
                                onValueChange={(value) =>
                                  setDraftPlayerTeamId(value === 'none' ? null : Number(value))
                                }
                              >
                                <SelectTrigger className="w-full min-w-0">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="none">Not assigned to an active roster</SelectItem>
                                  {user.registered_teams.map((team) => (
                                    <SelectItem key={team.team_id} value={String(team.team_id)}>
                                      {team.team_display_name}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                              <p className="text-xs text-muted-foreground">
                                Players can only be moved to teams they are already registered for.
                              </p>
                            </>
                          ) : (
                            <div className="rounded-lg border border-border bg-white dark:bg-slate-800 p-4 text-sm text-muted-foreground">
                              No team registrations found. Create a registration first before assigning this player to
                              a roster.
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    <div className="flex gap-3">
                      <Button onClick={saveChanges} disabled={isSaving || (draftRole === 'player' && !draftPosition)}>
                        {isSaving ? 'Saving...' : 'Save Changes'}
                      </Button>
                      <Button variant="outline" onClick={() => setSelectedUserId(null)} disabled={isSaving}>
                        Cancel
                      </Button>
                    </div>
                  </div>
                )}
              </Card>
            )
          })}
        </div>
      </main>
    </div>
  )
}

function roleBadge(role: ManagedUser['role']) {
  switch (role) {
    case 'admin':
      return <Badge className="bg-purple-100 text-purple-700">Admin</Badge>
    case 'coach':
      return <Badge className="bg-blue-100 text-blue-700">Coach</Badge>
    default:
      return <Badge className="bg-gray-100 text-gray-700">Player</Badge>
  }
}

function statusBadge(isActive: boolean) {
  return isActive ? (
    <Badge className="bg-green-100 text-green-700">Active</Badge>
  ) : (
    <Badge className="bg-orange-100 text-orange-800">Inactive</Badge>
  )
}

function generateSuggestedEmail(fullName: string, clubName: string, users: ManagedUser[] = []) {
  const cleanedName = fullName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)

  const localPart = cleanedName.length ? cleanedName.join('.') : 'user'
  const domain =
    clubName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, ' ')
      .split(/[\s-]+/)
      .filter(Boolean)
      .join('') || 'club'

  const existingEmails = new Set(users.map((user) => user.email.toLowerCase()))

  let counter = 1
  let candidate = `${localPart}@${domain}.com`

  while (existingEmails.has(candidate.toLowerCase())) {
    counter += 1
    candidate = `${localPart}${counter}@${domain}.com`
  }

  return candidate
}
