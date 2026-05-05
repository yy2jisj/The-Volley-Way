'use client'

import React, { useEffect, useState } from 'react'
import { Megaphone, Plus, Calendar, Users, AlertCircle, Pin, PinOff } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import DashboardSidebar from '@/components/dashboard-sidebar'
import { useUserRole } from '@/hooks/use-user-role'
import { apiRequest, ApiError } from '@/lib/api'

interface Announcement {
  id: number
  title: string
  content: string
  author: {
    id: number | null
    name: string
  }
  created_at: string
  team: {
    id: number
    name: string
    age_group: string
    display_name: string
  } | null
  target_audience: 'all' | 'teams' | 'coaches' | 'players'
  audience_label: string
  target_teams: TeamOption[]
  target_coaches: CoachOption[]
  target_players: PlayerOption[]
  priority: 'normal' | 'important' | 'urgent'
  is_pinned: boolean
  is_session_update: boolean
}

interface TeamOption {
  id: number
  display_name: string
}

interface CoachOption {
  id: number
  display_name?: string
  name?: string
  email: string
  role?: 'player' | 'coach' | 'admin'
}

interface PlayerOption {
  id: number
  name: string
  email: string
}

interface AnnouncementFormState {
  targetAudience: 'all' | 'teams' | 'coaches'
  teamIds: string[]
  coachIds: string[]
  title: string
  content: string
  priority: 'normal' | 'important' | 'urgent'
  isPinned: boolean
}

const emptyForm: AnnouncementFormState = {
  targetAudience: 'teams',
  teamIds: [],
  coachIds: [],
  title: '',
  content: '',
  priority: 'normal',
  isPinned: false,
}

export default function AnnouncementsPage() {
  const { role, token, isLoading } = useUserRole()
  const [announcements, setAnnouncements] = useState<Announcement[]>([])
  const [teams, setTeams] = useState<TeamOption[]>([])
  const [coaches, setCoaches] = useState<CoachOption[]>([])
  const [pageLoading, setPageLoading] = useState(true)
  const [isDialogOpen, setIsDialogOpen] = useState(false)
  const [formState, setFormState] = useState<AnnouncementFormState>(emptyForm)
  const [error, setError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [pinningAnnouncementId, setPinningAnnouncementId] = useState<number | null>(null)

  // Only coaches and admins can create announcements
  const canCreateAnnouncement = role === 'coach' || role === 'admin'

  useEffect(() => {
    if (!token || !role) {
      setPageLoading(false)
      return
    }

    let cancelled = false

    async function loadData() {
      setPageLoading(true)
      try {
        const [announcementsResponse, teamsResponse, usersResponse] = await Promise.all([
          apiRequest<{ results: Announcement[] }>('/announcements/', { token }),
          canCreateAnnouncement
            ? apiRequest<{ results: TeamOption[] }>('/teams/', { token })
            : Promise.resolve({ results: [] }),
          role === 'admin'
            ? apiRequest<{ results: CoachOption[] }>('/admin/users/', { token })
            : Promise.resolve({ results: [] }),
        ])

        if (!cancelled) {
          setAnnouncements(announcementsResponse.results)
          setTeams(teamsResponse.results)
          setCoaches(usersResponse.results.filter((user) => user.role === 'coach'))
          setError(null)
        }
      } catch (loadError) {
        if (!cancelled) {
          setError(loadError instanceof ApiError ? loadError.message : 'Unable to load announcements.')
        }
      } finally {
        if (!cancelled) {
          setPageLoading(false)
        }
      }
    }

    void loadData()

    return () => {
      cancelled = true
    }
  }, [canCreateAnnouncement, role, token])

  const getPriorityColor = (priority: string) => {
    switch (priority) {
      case 'urgent':
        return 'bg-red-100 text-red-700 border-red-200'
      case 'important':
        return 'bg-orange-100 text-orange-700 border-orange-200'
      default:
        return 'bg-blue-100 text-blue-700 border-blue-200'
    }
  }

  const getPriorityLabel = (priority: string) => {
    const labels: Record<string, string> = {
      normal: 'Normal',
      important: 'Important',
      urgent: 'Urgent',
    }
    return labels[priority] || priority
  }

  const toggleSelection = (
    key: 'teamIds' | 'coachIds',
    value: string,
    checked: boolean | 'indeterminate'
  ) => {
    setFormState((current) => {
      const next = new Set(current[key])
      if (checked === true) {
        next.add(value)
      } else {
        next.delete(value)
      }
      return { ...current, [key]: Array.from(next) }
    })
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()

    if (!token) {
      setFormError('You must be signed in to publish an announcement.')
      return
    }

    setIsSubmitting(true)
    setFormError(null)

    try {
      const response = await apiRequest<{ announcement: Announcement }>('/announcements/', {
        method: 'POST',
        token,
        body: {
          target_audience: role === 'admin' ? formState.targetAudience : 'teams',
          team_ids: formState.teamIds.map(Number),
          coach_ids: formState.coachIds.map(Number),
          title: formState.title,
          content: formState.content,
          priority: formState.priority,
          is_pinned: role === 'admin' ? formState.isPinned : false,
        },
      })

      setAnnouncements((current) => sortAnnouncements([response.announcement, ...current]))
      setFormState(emptyForm)
      setIsDialogOpen(false)
    } catch (submitError) {
      setFormError(submitError instanceof ApiError ? submitError.message : 'Unable to publish announcement.')
    } finally {
      setIsSubmitting(false)
    }
  }

  async function togglePinned(announcement: Announcement) {
    if (!token || role !== 'admin') {
      return
    }

    setPinningAnnouncementId(announcement.id)
    setError(null)
    try {
      const response = await apiRequest<{ announcement: Announcement }>(
        `/announcements/${announcement.id}/pin/`,
        {
          method: 'PATCH',
          token,
          body: {
            is_pinned: !announcement.is_pinned,
          },
        }
      )

      setAnnouncements((current) =>
        sortAnnouncements(
          current.map((item) =>
            item.id === response.announcement.id ? response.announcement : item
          )
        )
      )
    } catch (pinError) {
      setError(pinError instanceof ApiError ? pinError.message : 'Unable to update pinned status.')
    } finally {
      setPinningAnnouncementId(null)
    }
  }

  if (isLoading || pageLoading) {
    return (
      <div className="flex bg-background min-h-screen">
        <DashboardSidebar />
        <main className="flex-1 flex items-center justify-center">
          <p className="text-muted-foreground">{"Loading announcements..."}</p>
        </main>
      </div>
    )
  }

  return (
    <div className="flex bg-background min-h-screen">
      <DashboardSidebar />

      <main className="flex-1">
        <div className="border-b border-border bg-white dark:bg-slate-800 sticky top-0 z-40">
          <div className="px-8 py-6">
            <div className="flex items-center justify-between">
              <div>
                <h1 className="text-3xl font-bold text-foreground">{"Announcements"}</h1>
                <p className="text-muted-foreground mt-1">{"Stay updated with club news and important information"}</p>
              </div>
              {canCreateAnnouncement && (
                <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
                  <DialogTrigger asChild>
                    <Button className="gap-2" disabled={role === 'coach' && teams.length === 0}>
                      <Plus className="w-4 h-4" />
                      {"Create Announcement"}
                    </Button>
                  </DialogTrigger>
                <DialogContent className="max-w-2xl">
                  <DialogHeader>
                    <DialogTitle>{"Create New Announcement"}</DialogTitle>
                  </DialogHeader>
                  <form className="space-y-4" onSubmit={handleSubmit}>
                    <div className="space-y-2">
                      <Label htmlFor="title">Title</Label>
                      <Input
                        id="title"
                        placeholder={"Announcement title"}
                        value={formState.title}
                        onChange={(event) =>
                          setFormState((current) => ({ ...current, title: event.target.value }))
                        }
                        required
                      />
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="content">Content</Label>
                      <Textarea
                        id="content"
                        placeholder={"Announcement details..."}
                        rows={4}
                        value={formState.content}
                        onChange={(event) =>
                          setFormState((current) => ({ ...current, content: event.target.value }))
                        }
                        required
                      />
                    </div>

                    <div className="grid gap-4 md:grid-cols-2">
                      {role === 'admin' ? (
                        <div className="space-y-2">
                          <Label htmlFor="audience">Audience</Label>
                          <Select
                            value={formState.targetAudience}
                            onValueChange={(value: 'all' | 'teams' | 'coaches') =>
                              setFormState((current) => ({
                                ...current,
                                targetAudience: value,
                                teamIds: value === 'teams' ? current.teamIds : [],
                                coachIds: value === 'coaches' ? current.coachIds : [],
                              }))
                            }
                          >
                            <SelectTrigger id="audience" className="w-full min-w-0">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="all">All members</SelectItem>
                              <SelectItem value="teams">Selected teams</SelectItem>
                              <SelectItem value="coaches">Selected coaches</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      ) : (
                        <div className="rounded-lg border border-border bg-background p-3 text-sm text-muted-foreground">
                          {"Coach announcements are sent to selected assigned teams."}
                        </div>
                      )}

                      <div className="space-y-2">
                        <Label htmlFor="priority">Priority</Label>
                        <Select
                          value={formState.priority}
                          onValueChange={(value: 'normal' | 'important' | 'urgent') =>
                            setFormState((current) => ({ ...current, priority: value }))
                          }
                        >
                          <SelectTrigger id="priority" className="w-full min-w-0">
                            <SelectValue placeholder="Select priority" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="normal">Normal</SelectItem>
                            <SelectItem value="important">Important</SelectItem>
                            <SelectItem value="urgent">Urgent</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    {role === 'admin' && (
                      <label className="flex items-center gap-2 rounded-lg border border-border bg-background p-3 text-sm">
                        <Checkbox
                          checked={formState.isPinned}
                          onCheckedChange={(checked) =>
                            setFormState((current) => ({
                              ...current,
                              isPinned: checked === true,
                            }))
                          }
                        />
                        <span>{"Pin this announcement for the selected audience"}</span>
                      </label>
                    )}

                    {(role !== 'admin' || formState.targetAudience === 'teams') && (
                      <div className="space-y-2">
                        <Label>Teams</Label>
                        <div className="grid gap-2 rounded-lg border border-border bg-background p-3">
                          {teams.length === 0 ? (
                            <p className="text-sm text-muted-foreground">No teams are available.</p>
                          ) : (
                            teams.map((team) => (
                              <label key={team.id} className="flex items-center gap-2 text-sm">
                                <Checkbox
                                  checked={formState.teamIds.includes(String(team.id))}
                                  onCheckedChange={(checked) =>
                                    toggleSelection('teamIds', String(team.id), checked)
                                  }
                                />
                                <span>{team.display_name}</span>
                              </label>
                            ))
                          )}
                        </div>
                      </div>
                    )}

                    {role === 'admin' && formState.targetAudience === 'coaches' && (
                      <div className="space-y-2">
                        <Label>Coaches</Label>
                        <div className="grid gap-2 rounded-lg border border-border bg-background p-3">
                          {coaches.length === 0 ? (
                            <p className="text-sm text-muted-foreground">No coaches are available.</p>
                          ) : (
                            coaches.map((coach) => (
                              <label key={coach.id} className="flex items-center gap-2 text-sm">
                                <Checkbox
                                  checked={formState.coachIds.includes(String(coach.id))}
                                  onCheckedChange={(checked) =>
                                    toggleSelection('coachIds', String(coach.id), checked)
                                  }
                                />
                                <span>{coach.display_name ?? coach.name ?? coach.email}</span>
                              </label>
                            ))
                          )}
                        </div>
                      </div>
                    )}

                    {formError ? <p className="text-sm text-destructive">{formError}</p> : null}

                    <div className="flex justify-end gap-3 pt-4">
                      <Button type="button" variant="outline" onClick={() => setIsDialogOpen(false)}>
                        {"Cancel"}
                      </Button>
                      <Button type="submit" disabled={isSubmitting}>
                        {isSubmitting ? "Publishing..." : "Publish Announcement"}
                      </Button>
                    </div>
                  </form>
                </DialogContent>
                </Dialog>
              )}
            </div>
          </div>
        </div>

        <div className="p-8">
          {error ? (
            <Card className="border-destructive/20 bg-destructive/5 p-4 text-destructive">{error}</Card>
          ) : (
          <div>
            <h2 className="text-lg font-bold text-foreground mb-4">{"Recent Announcements"}</h2>
            {announcements.length === 0 ? (
              <Card className="border border-border bg-white dark:bg-slate-800 p-12 text-center">
                <p className="text-muted-foreground">{"No announcements have been published yet."}</p>
              </Card>
            ) : (
            <div className="space-y-4">
              {announcements.map((announcement) => (
                <Card key={announcement.id} className="border border-border bg-white dark:bg-slate-800 p-6 hover:shadow-lg transition-shadow">
                  <div className="flex items-start justify-between">
                    <div className="flex-1">
                      <div className="flex items-center gap-3 mb-2">
                        <h3 className="text-lg font-bold text-foreground">{announcement.title}</h3>
                        {announcement.is_pinned && (
                          <Badge className="bg-primary/10 text-primary border-primary/20">
                            <Pin className="w-3 h-3 mr-1" />
                            Pinned
                          </Badge>
                        )}
                        {announcement.is_session_update && (
                          <Badge className="bg-primary/10 text-primary border-primary/20">
                            {"Session Update"}
                          </Badge>
                        )}
                        {announcement.target_audience === 'players' && (
                          <Badge className="bg-blue-100 text-blue-700 border-blue-200">
                            {"Direct Player Note"}
                          </Badge>
                        )}
                        {announcement.priority !== 'normal' && (
                          <Badge className={getPriorityColor(announcement.priority)}>
                            {announcement.priority === 'urgent' && <AlertCircle className="w-3 h-3 mr-1" />}
                            {getPriorityLabel(announcement.priority)}
                          </Badge>
                        )}
                      </div>
                      <p className="text-sm text-foreground leading-relaxed mb-3">{announcement.content}</p>
                      <div className="flex items-center gap-4 text-xs text-muted-foreground">
                        <span className="flex items-center gap-1">
                          <Megaphone className="w-3 h-3" />
                          {announcement.author.name}
                        </span>
                        <span className="flex items-center gap-1">
                          <Calendar className="w-3 h-3" />
                          {new Date(announcement.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                        </span>
                        <span className="flex items-center gap-1">
                          <Users className="w-3 h-3" />
                          {announcement.audience_label}
                        </span>
                      </div>
                    </div>
                    {role === 'admin' && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="ml-4 gap-2"
                        disabled={pinningAnnouncementId === announcement.id}
                        onClick={() => togglePinned(announcement)}
                      >
                        {announcement.is_pinned ? <PinOff className="w-4 h-4" /> : <Pin className="w-4 h-4" />}
                        {announcement.is_pinned ? "Unpin" : "Pin"}
                      </Button>
                    )}
                  </div>
                </Card>
              ))}
            </div>
            )}
          </div>
          )}
        </div>
      </main>
    </div>
  )
}

function sortAnnouncements(items: Announcement[]) {
  return [...items].sort((left, right) => {
    if (left.is_pinned !== right.is_pinned) {
      return left.is_pinned ? -1 : 1
    }
    return new Date(right.created_at).getTime() - new Date(left.created_at).getTime()
  })
}
