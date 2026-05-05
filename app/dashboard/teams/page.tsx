'use client'

import { useEffect, useState } from 'react'
import { ArrowLeft, Plus, Shield, Users } from 'lucide-react'
import Link from 'next/link'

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
import { useUserRole } from '@/hooks/use-user-role'
import { apiRequest } from '@/lib/api'

interface Team {
  id: number
  name: string
  age_group: string
  display_name: string
  player_count: number
  coach_count: number
}

interface TeamFormData {
  name: string
  age_group: string
}

const emptyTeamForm: TeamFormData = {
  name: '',
  age_group: '',
}

export default function TeamsPage() {
  const { role, token, isLoading } = useUserRole()
  const [teams, setTeams] = useState<Team[]>([])
  const [isPageLoading, setIsPageLoading] = useState(true)
  const [isDialogOpen, setIsDialogOpen] = useState(false)
  const [formData, setFormData] = useState<TeamFormData>(emptyTeamForm)
  const [error, setError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const canCreateTeam = role === 'admin'

  useEffect(() => {
    if (!token || !role) {
      setIsPageLoading(false)
      return
    }

    let cancelled = false

    async function loadTeams() {
      setIsPageLoading(true)
      setError(null)
      try {
        const response = await apiRequest<{ results: Team[] }>('/teams/', { token })
        if (!cancelled) {
          setTeams(response.results)
        }
      } catch (loadError) {
        if (!cancelled) {
          setError(loadError instanceof Error ? loadError.message : 'Failed to load teams.')
        }
      } finally {
        if (!cancelled) {
          setIsPageLoading(false)
        }
      }
    }

    void loadTeams()

    return () => {
      cancelled = true
    }
  }, [role, token])

  async function handleCreateTeam(event: React.FormEvent) {
    event.preventDefault()

    if (!token) {
      setFormError('You must be signed in to create a team.')
      return
    }

    setIsSubmitting(true)
    setFormError(null)

    try {
      const response = await apiRequest<{ team: Team }>('/admin/teams/', {
        method: 'POST',
        token,
        body: {
          name: formData.name,
          age_group: formData.age_group,
        },
      })

      setTeams((prev) => [...prev, response.team].sort((a, b) => a.display_name.localeCompare(b.display_name)))
      setFormData(emptyTeamForm)
      setIsDialogOpen(false)
    } catch (createError) {
      setFormError(createError instanceof Error ? createError.message : 'Failed to create team.')
    } finally {
      setIsSubmitting(false)
    }
  }

  if (isLoading || isPageLoading) {
    return (
      <div className="flex bg-background min-h-screen">
        <DashboardSidebar />
        <main className="flex-1 flex items-center justify-center">
          <p className="text-muted-foreground">Loading teams...</p>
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
            <h1 className="text-2xl font-bold text-foreground">Teams access is limited</h1>
            <p className="mt-3 text-muted-foreground">
              Only coaches and club admins can access the team management area.
            </p>
          </Card>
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
                <h1 className="text-3xl font-bold text-foreground">Teams</h1>
                <p className="text-muted-foreground mt-1">
                  {role === 'admin'
                    ? 'Create teams, manage rosters, and keep the club structure current.'
                    : 'Open the rosters assigned to your coaching scope.'}
                </p>
              </div>
            </div>

            {canCreateTeam && (
              <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
                <DialogTrigger asChild>
                  <Button className="gap-2">
                    <Plus className="w-4 h-4" />
                    Create Team
                  </Button>
                </DialogTrigger>
                <DialogContent className="max-w-lg">
                  <DialogHeader>
                    <DialogTitle>Create Team</DialogTitle>
                    <DialogDescription>
                      Add a new team so it can be assigned to coaches and players.
                    </DialogDescription>
                  </DialogHeader>

                  <form onSubmit={handleCreateTeam} className="space-y-4">
                    <div className="space-y-2">
                      <Label htmlFor="team-name">Team Name</Label>
                      <Input
                        id="team-name"
                        value={formData.name}
                        onChange={(event) =>
                          setFormData((prev) => ({
                            ...prev,
                            name: event.target.value,
                          }))
                        }
                        placeholder="e.g., Team D"
                        maxLength={100}
                        required
                      />
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="team-age-group">Age Group</Label>
                      <Input
                        id="team-age-group"
                        value={formData.age_group}
                        onChange={(event) =>
                          setFormData((prev) => ({
                            ...prev,
                            age_group: event.target.value,
                          }))
                        }
                        placeholder="e.g., U12, Juniors, Seniors"
                        maxLength={50}
                      />
                    </div>

                    {formError ? <p className="text-sm text-destructive">{formError}</p> : null}

                    <div className="flex justify-end gap-3 pt-2">
                      <Button type="button" variant="outline" onClick={() => setIsDialogOpen(false)}>
                        Cancel
                      </Button>
                      <Button type="submit" disabled={isSubmitting}>
                        {isSubmitting ? 'Saving...' : 'Save Team'}
                      </Button>
                    </div>
                  </form>
                </DialogContent>
              </Dialog>
            )}
          </div>
        </div>

        <div className="p-8">
          {error ? (
            <Card className="border border-destructive/20 bg-white dark:bg-slate-800 p-12 text-center">
              <p className="text-destructive">{error}</p>
            </Card>
          ) : teams.length === 0 ? (
            <Card className="border border-border bg-white dark:bg-slate-800 p-12 text-center">
              <p className="text-muted-foreground">
                {role === 'admin'
                  ? 'No teams exist yet. Create the first team to add it to the club.'
                  : 'No teams are assigned to you yet.'}
              </p>
            </Card>
          ) : (
            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
              {teams.map((team) => (
                <Card
                  key={team.id}
                  className="border border-border bg-white dark:bg-slate-800 hover:shadow-lg transition-shadow"
                >
                  <div className="p-6 space-y-4">
                    <div className="flex items-start justify-between gap-4">
                      <div className="min-w-0 flex-1">
                        <h3 className="text-lg font-bold leading-tight text-foreground break-words">
                          {team.display_name}
                        </h3>
                        <p className="text-sm text-muted-foreground break-words">
                          {team.age_group ? `Age Group: ${team.age_group}` : 'No age group set'}
                        </p>
                      </div>
                      <div className="shrink-0 rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
                        Team #{team.id}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div className="p-3 rounded-lg bg-background border border-border">
                        <div className="flex items-center gap-2 mb-2">
                          <Users className="w-4 h-4 text-blue-600" />
                          <span className="text-xs text-muted-foreground">Players</span>
                        </div>
                        <p className="text-2xl font-bold text-foreground">{team.player_count}</p>
                        <p className="text-xs text-muted-foreground">Active assignments</p>
                      </div>

                      <div className="p-3 rounded-lg bg-background border border-border">
                        <div className="flex items-center gap-2 mb-2">
                          <Shield className="w-4 h-4 text-green-600" />
                          <span className="text-xs text-muted-foreground">Coaches</span>
                        </div>
                        <p className="text-2xl font-bold text-foreground">{team.coach_count}</p>
                        <p className="text-xs text-muted-foreground">Assigned coaches</p>
                      </div>
                    </div>

                    <Button asChild variant="outline" className="w-full">
                      <Link href={`/dashboard/teams/${team.id}`}>Open Roster</Link>
                    </Button>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>
      </main>
    </div>
  )
}
