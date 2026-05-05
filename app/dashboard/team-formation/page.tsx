'use client'

import React, { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import {
  AlertCircle,
  ArrowLeft,
  Eye,
  LayoutTemplate,
  Move,
  Save,
  Send,
  Shirt,
  StickyNote,
  Users,
  Volleyball,
} from 'lucide-react'

import DashboardSidebar from '@/components/dashboard-sidebar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useUserRole } from '@/hooks/use-user-role'
import { ApiError, apiRequest } from '@/lib/api'
import { cn } from '@/lib/utils'

type FormationType = '5-1' | '6-2' | '4-2' | 'custom'
type FormationStatus = 'draft' | 'published'

interface Team {
  id: number
  name: string
  age_group: string
  display_name: string
  player_count: number
  coach_count: number
}

interface FormationPlayer {
  id: number
  display_name: string
  email: string
  position: string
  position_label: string
  jersey_number: string
}

interface FormationSlot {
  slot: number
  label: string
  x: number
  y: number
  note: string
  has_note: boolean
  player: FormationPlayer
}

interface TeamFormation {
  id: number
  status: FormationStatus
  formation_type: FormationType
  created_at: string
  updated_at: string
  published_at: string | null
  coach: {
    id: number
    name: string
    email: string
  } | null
  slots: FormationSlot[]
}

interface FormationTypeOption {
  value: FormationType
  label: string
}

interface SlotTemplate {
  label: string
  x: number
  y: number
}

type SlotTemplateMap = Record<FormationType, Record<string, SlotTemplate>>

interface TeamFormationResponse {
  team: Team
  viewer_role: 'player' | 'coach' | 'admin'
  can_edit: boolean
  formation_types: FormationTypeOption[]
  slot_templates: SlotTemplateMap
  roster: FormationPlayer[]
  draft: TeamFormation | null
  published: TeamFormation | null
}

interface EditableSlot {
  slot: number
  label: string
  x: number
  y: number
  note: string
  player: FormationPlayer | null
}

const DEFAULT_FORMATION_TYPE: FormationType = '5-1'
const DRAG_PLAYER_PREFIX = 'formation-player:'
const DRAG_SLOT_PREFIX = 'formation-slot:'

const DEFAULT_SLOT_TEMPLATES: SlotTemplateMap = {
  '5-1': {
    1: { label: 'Setter', x: 50, y: 73 },
    2: { label: 'Opposite', x: 78, y: 72 },
    3: { label: 'Outside', x: 22, y: 70 },
    4: { label: 'Middle', x: 50, y: 34 },
    5: { label: 'Libero', x: 22, y: 38 },
    6: { label: 'Outside', x: 78, y: 36 },
  },
  '6-2': {
    1: { label: 'Setter', x: 35, y: 73 },
    2: { label: 'Setter/Opposite', x: 66, y: 72 },
    3: { label: 'Outside', x: 18, y: 40 },
    4: { label: 'Middle', x: 50, y: 32 },
    5: { label: 'Libero', x: 50, y: 78 },
    6: { label: 'Right Side', x: 82, y: 40 },
  },
  '4-2': {
    1: { label: 'Setter', x: 25, y: 70 },
    2: { label: 'Setter', x: 75, y: 38 },
    3: { label: 'Outside', x: 20, y: 36 },
    4: { label: 'Middle', x: 50, y: 34 },
    5: { label: 'Outside', x: 80, y: 72 },
    6: { label: 'Defender', x: 50, y: 76 },
  },
  custom: {
    1: { label: 'Slot 1', x: 22, y: 70 },
    2: { label: 'Slot 2', x: 50, y: 72 },
    3: { label: 'Slot 3', x: 78, y: 70 },
    4: { label: 'Slot 4', x: 22, y: 36 },
    5: { label: 'Slot 5', x: 50, y: 34 },
    6: { label: 'Slot 6', x: 78, y: 36 },
  },
}

const FORMATION_OPTIONS: FormationTypeOption[] = [
  { value: '5-1', label: '5-1' },
  { value: '6-2', label: '6-2' },
  { value: '4-2', label: '4-2' },
  { value: 'custom', label: 'Custom' },
]

export default function TeamFormationPage() {
  const { role, user, token, isLoading } = useUserRole()
  const [teams, setTeams] = useState<Team[]>([])
  const [selectedTeamId, setSelectedTeamId] = useState<number | null>(null)
  const [formationData, setFormationData] = useState<TeamFormationResponse | null>(null)
  const [formationType, setFormationType] = useState<FormationType>(DEFAULT_FORMATION_TYPE)
  const [editableSlots, setEditableSlots] = useState<EditableSlot[]>(
    createEmptySlots(DEFAULT_FORMATION_TYPE, DEFAULT_SLOT_TEMPLATES),
  )
  const [selectedSlotNumber, setSelectedSlotNumber] = useState<number | null>(null)
  const [pageLoading, setPageLoading] = useState(true)
  const [formationLoading, setFormationLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [actionMessage, setActionMessage] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const [isPublishing, setIsPublishing] = useState(false)

  const canEdit = formationData?.can_edit === true
  const selectedSlot = editableSlots.find((slot) => slot.slot === selectedSlotNumber) ?? null
  const activeFormation = canEdit
    ? formationData?.draft ?? formationData?.published ?? null
    : formationData?.published ?? null

  const availablePlayers = useMemo(() => {
    const placedPlayerIds = new Set(
      editableSlots
        .map((slot) => slot.player?.id)
        .filter((playerId): playerId is number => typeof playerId === 'number'),
    )

    return (formationData?.roster ?? []).filter((player) => !placedPlayerIds.has(player.id))
  }, [editableSlots, formationData?.roster])

  const visibleNotes = editableSlots.filter(
    (slot) => slot.player && slot.note.trim().length > 0,
  )
  const hasPlacedPlayers = editableSlots.some((slot) => slot.player)

  useEffect(() => {
    if (!token || !role) {
      setPageLoading(false)
      return
    }

    let cancelled = false

    async function loadTeams() {
      setPageLoading(true)
      setError(null)
      try {
        const response = await apiRequest<{ results: Team[] }>('/teams/', { token })
        if (cancelled) {
          return
        }

        setTeams(response.results)
        setSelectedTeamId((currentTeamId) => {
          if (currentTeamId && response.results.some((team) => team.id === currentTeamId)) {
            return currentTeamId
          }
          if (response.results.length === 1 || role === 'player') {
            return response.results[0]?.id ?? null
          }
          return null
        })
      } catch (loadError) {
        if (!cancelled) {
          setError(loadError instanceof ApiError ? loadError.message : 'Unable to load teams.')
        }
      } finally {
        if (!cancelled) {
          setPageLoading(false)
        }
      }
    }

    void loadTeams()

    return () => {
      cancelled = true
    }
  }, [role, token])

  useEffect(() => {
    if (!token || !selectedTeamId) {
      setFormationData(null)
      setEditableSlots(createEmptySlots(DEFAULT_FORMATION_TYPE, DEFAULT_SLOT_TEMPLATES))
      setFormationType(DEFAULT_FORMATION_TYPE)
      setFormationLoading(false)
      return
    }

    let cancelled = false

    async function loadFormation() {
      setFormationLoading(true)
      setError(null)
      setActionMessage(null)
      try {
        const response = await apiRequest<TeamFormationResponse>(
          `/team-formations/${selectedTeamId}/`,
          { token },
        )
        if (cancelled) {
          return
        }

        const source = response.can_edit
          ? response.draft ?? response.published
          : response.published
        const nextFormationType = source?.formation_type ?? DEFAULT_FORMATION_TYPE

        setFormationData(response)
        setFormationType(nextFormationType)
        setEditableSlots(
          normalizeSlots(nextFormationType, source?.slots ?? [], response.slot_templates),
        )
        setSelectedSlotNumber(null)
      } catch (loadError) {
        if (!cancelled) {
          setFormationData(null)
          setError(
            loadError instanceof ApiError
              ? loadError.message
              : 'Unable to load this team formation.',
          )
        }
      } finally {
        if (!cancelled) {
          setFormationLoading(false)
        }
      }
    }

    void loadFormation()

    return () => {
      cancelled = true
    }
  }, [selectedTeamId, token])

  function handleFormationTypeChange(nextType: FormationType) {
    if (!canEdit) {
      return
    }

    setFormationType(nextType)
    setEditableSlots((currentSlots) =>
      currentSlots.map((slot) => {
        const template = getSlotTemplate(formationData?.slot_templates, nextType, slot.slot)
        return {
          ...slot,
          label: template.label,
          x: template.x,
          y: template.y,
        }
      }),
    )
  }

  function handlePlayerDragStart(event: React.DragEvent, playerId: number) {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', `${DRAG_PLAYER_PREFIX}${playerId}`)
  }

  function handleSlotDragStart(event: React.DragEvent, slotNumber: number) {
    if (!canEdit) {
      event.preventDefault()
      return
    }
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', `${DRAG_SLOT_PREFIX}${slotNumber}`)
  }

  function handleSlotDrop(event: React.DragEvent, targetSlotNumber: number) {
    if (!canEdit) {
      return
    }

    event.preventDefault()
    event.stopPropagation()
    const dragData = event.dataTransfer.getData('text/plain')

    if (dragData.startsWith(DRAG_PLAYER_PREFIX)) {
      const playerId = Number(dragData.replace(DRAG_PLAYER_PREFIX, ''))
      placePlayerIntoSlot(playerId, targetSlotNumber)
      return
    }

    if (dragData.startsWith(DRAG_SLOT_PREFIX)) {
      const sourceSlotNumber = Number(dragData.replace(DRAG_SLOT_PREFIX, ''))
      swapSlots(sourceSlotNumber, targetSlotNumber)
    }
  }

  function handleCourtDrop(event: React.DragEvent<HTMLDivElement>) {
    if (!canEdit || formationType !== 'custom') {
      return
    }

    event.preventDefault()
    const dragData = event.dataTransfer.getData('text/plain')
    const rect = event.currentTarget.getBoundingClientRect()
    const coordinates = {
      x: clamp(Math.round(((event.clientX - rect.left) / rect.width) * 100), 5, 95),
      y: clamp(Math.round(((event.clientY - rect.top) / rect.height) * 100), 5, 95),
    }

    if (dragData.startsWith(DRAG_SLOT_PREFIX)) {
      const sourceSlotNumber = Number(dragData.replace(DRAG_SLOT_PREFIX, ''))
      setEditableSlots((currentSlots) =>
        currentSlots.map((slot) =>
          slot.slot === sourceSlotNumber ? { ...slot, ...coordinates } : slot,
        ),
      )
      return
    }

    if (dragData.startsWith(DRAG_PLAYER_PREFIX)) {
      const playerId = Number(dragData.replace(DRAG_PLAYER_PREFIX, ''))
      const targetSlot =
        editableSlots.find((slot) => !slot.player) ??
        editableSlots.find((slot) => slot.slot === selectedSlotNumber) ??
        editableSlots[0]

      if (targetSlot) {
        placePlayerIntoSlot(playerId, targetSlot.slot, coordinates)
      }
    }
  }

  function placePlayerIntoSlot(
    playerId: number,
    targetSlotNumber: number,
    coordinates?: { x: number; y: number },
  ) {
    const player =
      formationData?.roster.find((rosterPlayer) => rosterPlayer.id === playerId) ??
      editableSlots.find((slot) => slot.player?.id === playerId)?.player

    if (!player) {
      return
    }

    setEditableSlots((currentSlots) => {
      const sourceSlot = currentSlots.find((slot) => slot.player?.id === playerId)
      const movingNote = sourceSlot?.note ?? ''

      return currentSlots.map((slot) => {
        if (slot.player?.id === playerId) {
          return { ...slot, player: null, note: '' }
        }
        if (slot.slot === targetSlotNumber) {
          return {
            ...slot,
            ...(coordinates ?? {}),
            player,
            note: movingNote,
          }
        }
        return slot
      })
    })
    setSelectedSlotNumber(targetSlotNumber)
  }

  function swapSlots(sourceSlotNumber: number, targetSlotNumber: number) {
    if (sourceSlotNumber === targetSlotNumber) {
      setSelectedSlotNumber(targetSlotNumber)
      return
    }

    setEditableSlots((currentSlots) => {
      const sourceSlot = currentSlots.find((slot) => slot.slot === sourceSlotNumber)
      const targetSlot = currentSlots.find((slot) => slot.slot === targetSlotNumber)
      if (!sourceSlot || !targetSlot) {
        return currentSlots
      }

      return currentSlots.map((slot) => {
        if (slot.slot === sourceSlotNumber) {
          return { ...slot, player: targetSlot.player, note: targetSlot.note }
        }
        if (slot.slot === targetSlotNumber) {
          return { ...slot, player: sourceSlot.player, note: sourceSlot.note }
        }
        return slot
      })
    })
    setSelectedSlotNumber(targetSlotNumber)
  }

  function updateSelectedNote(note: string) {
    if (!selectedSlot) {
      return
    }

    setEditableSlots((currentSlots) =>
      currentSlots.map((slot) =>
        slot.slot === selectedSlot.slot ? { ...slot, note } : slot,
      ),
    )
  }

  async function handleSaveDraft() {
    if (!token || !selectedTeamId || !canEdit) {
      return
    }

    setIsSaving(true)
    setError(null)
    setActionMessage(null)

    try {
      const response = await apiRequest<{ detail: string; draft: TeamFormation }>(
        `/team-formations/${selectedTeamId}/`,
        {
          method: 'PUT',
          token,
          body: buildFormationPayload(formationType, editableSlots),
        },
      )
      setFormationData((currentData) =>
        currentData ? { ...currentData, draft: response.draft } : currentData,
      )
      setActionMessage(response.detail)
    } catch (saveError) {
      setError(saveError instanceof ApiError ? saveError.message : 'Unable to save draft.')
    } finally {
      setIsSaving(false)
    }
  }

  async function handlePublish() {
    if (!token || !selectedTeamId || !canEdit || !hasPlacedPlayers) {
      return
    }

    setIsPublishing(true)
    setError(null)
    setActionMessage(null)

    try {
      const response = await apiRequest<{ detail: string; published: TeamFormation }>(
        `/team-formations/${selectedTeamId}/publish/`,
        {
          method: 'POST',
          token,
          body: buildFormationPayload(formationType, editableSlots),
        },
      )
      setFormationData((currentData) =>
        currentData ? { ...currentData, draft: null, published: response.published } : currentData,
      )
      setActionMessage(response.detail)
    } catch (publishError) {
      setError(
        publishError instanceof ApiError ? publishError.message : 'Unable to publish formation.',
      )
    } finally {
      setIsPublishing(false)
    }
  }

  if (isLoading || pageLoading) {
    return (
      <div className="flex min-h-screen bg-background">
        <DashboardSidebar />
        <main className="flex flex-1 items-center justify-center">
          <p className="text-muted-foreground">Loading team formation...</p>
        </main>
      </div>
    )
  }

  if (!role || !token) {
    return (
      <div className="flex min-h-screen bg-background">
        <DashboardSidebar />
        <main className="flex flex-1 items-center justify-center p-8">
          <div className="max-w-lg rounded-lg border border-border bg-white p-8 text-center shadow-sm dark:bg-slate-900">
            <h1 className="text-2xl font-bold text-foreground">Sign in required</h1>
            <p className="mt-3 text-muted-foreground">
              Your session is required before team formations can be shown.
            </p>
          </div>
        </main>
      </div>
    )
  }

  return (
    <div className="flex min-h-screen bg-slate-50 text-foreground dark:bg-slate-950">
      <DashboardSidebar />

      <main className="flex-1">
        <div className="sticky top-0 z-40 border-b border-border bg-white/95 backdrop-blur dark:bg-slate-900/95">
          <div className="flex flex-col gap-5 px-6 py-5 lg:flex-row lg:items-center lg:justify-between lg:px-8">
            <div className="flex items-center gap-4">
              <Link href="/dashboard" className="rounded-lg p-2 transition-colors hover:bg-accent">
                <ArrowLeft className="h-5 w-5 text-muted-foreground" />
              </Link>
              <div>
                <div className="flex items-center gap-2">
                  <LayoutTemplate className="h-6 w-6 text-primary" />
                  <h1 className="text-3xl font-bold tracking-normal text-foreground">
                    Team Formation
                  </h1>
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  {role === 'coach'
                    ? 'Coach workspace for assigned volleyball teams.'
                    : 'Published volleyball formation view.'}
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              {teams.length > 0 ? (
                <Select
                  value={selectedTeamId ? String(selectedTeamId) : ''}
                  onValueChange={(value) => setSelectedTeamId(Number(value))}
                >
                  <SelectTrigger className="w-full bg-white sm:w-72 dark:bg-slate-900">
                    <SelectValue placeholder="Choose team" />
                  </SelectTrigger>
                  <SelectContent>
                    {teams.map((team) => (
                      <SelectItem key={team.id} value={String(team.id)}>
                        {team.display_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : null}

              {canEdit ? (
                <div className="flex rounded-lg border border-blue-200 bg-blue-50 p-1 dark:border-blue-900/70 dark:bg-blue-950/40">
                  {getFormationOptions(formationData).map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => handleFormationTypeChange(option.value)}
                      className={cn(
                        'min-w-14 rounded-md px-3 py-2 text-sm font-semibold transition-colors',
                        formationType === option.value
                          ? 'bg-primary text-white shadow-sm'
                          : 'text-blue-900 hover:bg-white dark:text-blue-100 dark:hover:bg-blue-900/60',
                      )}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              ) : activeFormation ? (
                <Badge className="w-fit bg-blue-100 text-blue-700 hover:bg-blue-100">
                  {formationLabel(activeFormation.formation_type)}
                </Badge>
              ) : null}
            </div>
          </div>
        </div>

        <div className="px-6 py-6 lg:px-8">
          {error ? (
            <div className="mb-5 flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          ) : null}

          {actionMessage ? (
            <div className="mb-5 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm font-medium text-emerald-700">
              {actionMessage}
            </div>
          ) : null}

          {teams.length === 0 ? (
            <EmptyState
              icon={<Users className="h-8 w-8" />}
              title="No teams available"
              detail={
                role === 'coach'
                  ? 'Assigned teams will appear here when an admin adds you to a roster.'
                  : 'Teams will appear here when they are available in your club.'
              }
            />
          ) : !selectedTeamId ? (
            <EmptyState
              icon={<LayoutTemplate className="h-8 w-8" />}
              title="Select a team"
              detail="Choose a team before opening the formation board."
            />
          ) : formationLoading ? (
            <div className="flex min-h-[420px] items-center justify-center rounded-lg border border-border bg-white dark:bg-slate-900">
              <p className="text-muted-foreground">Loading formation...</p>
            </div>
          ) : (
            <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
              <section className="rounded-lg border border-blue-100 bg-white p-4 shadow-sm dark:border-blue-950 dark:bg-slate-900 sm:p-5">
                <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-xl font-bold text-foreground">
                        {formationData?.team.display_name ?? 'Team'}
                      </h2>
                      {activeFormation ? (
                        <Badge
                          variant="outline"
                          className={cn(
                            'capitalize',
                            activeFormation.status === 'published'
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                              : 'border-amber-200 bg-amber-50 text-amber-700',
                          )}
                        >
                          {activeFormation.status}
                        </Badge>
                      ) : null}
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {activeFormation?.coach
                        ? `Coach ${activeFormation.coach.name}`
                        : role === 'coach'
                          ? 'Draft workspace'
                          : 'No published formation'}
                      {activeFormation?.published_at
                        ? ` - Published ${formatDate(activeFormation.published_at)}`
                        : ''}
                    </p>
                  </div>

                  {canEdit ? (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="outline"
                        className="gap-2"
                        onClick={handleSaveDraft}
                        disabled={isSaving || isPublishing}
                      >
                        <Save className="h-4 w-4" />
                        {isSaving ? 'Saving...' : 'Save Draft'}
                      </Button>
                      <Button
                        className="gap-2"
                        onClick={handlePublish}
                        disabled={isSaving || isPublishing || !hasPlacedPlayers}
                      >
                        <Send className="h-4 w-4" />
                        {isPublishing ? 'Publishing...' : 'Publish'}
                      </Button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 rounded-lg border border-blue-100 bg-blue-50 px-3 py-2 text-sm font-medium text-blue-700 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-200">
                      <Eye className="h-4 w-4" />
                      View only
                    </div>
                  )}
                </div>

                <FormationCourt
                  slots={editableSlots}
                  canEdit={canEdit}
                  currentUserId={user?.id ?? null}
                  selectedSlotNumber={selectedSlotNumber}
                  formationType={formationType}
                  onSelectSlot={setSelectedSlotNumber}
                  onSlotDragStart={handleSlotDragStart}
                  onSlotDrop={handleSlotDrop}
                  onCourtDrop={handleCourtDrop}
                />
              </section>

              <aside className="space-y-4 xl:sticky xl:top-28 xl:self-start">
                {canEdit ? (
                  <section className="rounded-lg border border-border bg-white p-5 shadow-sm dark:bg-slate-900">
                    <div className="mb-4 flex items-start gap-2">
                      <Users className="mt-0.5 h-5 w-5 text-primary" />
                      <div>
                        <h2 className="font-semibold text-foreground">Drag Players</h2>
                        <p className="text-xs text-muted-foreground">
                          Drag from this right panel onto an empty court slot.
                        </p>
                      </div>
                    </div>
                    <div className="max-h-[360px] space-y-2 overflow-y-auto pr-1">
                      {availablePlayers.length > 0 ? (
                        availablePlayers.map((player) => (
                          <PlayerChip
                            key={player.id}
                            player={player}
                            draggable
                            onClick={() => {
                              const selectedEmptySlot = editableSlots.find(
                                (slot) => slot.slot === selectedSlotNumber && !slot.player,
                              )
                              const targetSlotNumber =
                                selectedEmptySlot?.slot ??
                                editableSlots.find((slot) => !slot.player)?.slot ??
                                1
                              placePlayerIntoSlot(player.id, targetSlotNumber)
                            }}
                            onDragStart={(event) => handlePlayerDragStart(event, player.id)}
                          />
                        ))
                      ) : (
                        <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
                          All players are on the court.
                        </p>
                      )}
                    </div>
                  </section>
                ) : null}

                <section className="rounded-lg border border-border bg-white p-5 shadow-sm dark:bg-slate-900">
                  <div className="mb-4 flex items-center gap-2">
                    <StickyNote className="h-5 w-5 text-primary" />
                    <h2 className="font-semibold text-foreground">Player Notes</h2>
                  </div>

                  {canEdit ? (
                    selectedSlot?.player ? (
                      <div className="space-y-3">
                        <PlayerChip player={selectedSlot.player} />
                        <Textarea
                          value={selectedSlot.note}
                          onChange={(event) => updateSelectedNote(event.target.value)}
                          placeholder="Optional player note"
                          maxLength={1000}
                          className="min-h-32 resize-none"
                        />
                      </div>
                    ) : (
                      <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
                        No player selected.
                      </p>
                    )
                  ) : visibleNotes.length > 0 ? (
                    <div className="space-y-3">
                      {visibleNotes.map((slot) => (
                        <div
                          key={slot.slot}
                          className="rounded-lg border border-blue-100 bg-blue-50 p-4 text-sm dark:border-blue-900 dark:bg-blue-950/30"
                        >
                          {slot.player ? <PlayerChip player={slot.player} compact /> : null}
                          <p className="mt-3 text-blue-950 dark:text-blue-100">{slot.note}</p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
                      No player notes.
                    </p>
                  )}
                </section>

                <section className="rounded-lg border border-border bg-white p-5 shadow-sm dark:bg-slate-900">
                  <div className="mb-3 flex items-center gap-2">
                    <Volleyball className="h-5 w-5 text-primary" />
                    <h2 className="font-semibold text-foreground">Formation Status</h2>
                  </div>
                  <dl className="space-y-3 text-sm">
                    <StatusRow label="System" value={formationLabel(formationType)} />
                    <StatusRow label="On court" value={`${editableSlots.filter((slot) => slot.player).length}/6`} />
                    <StatusRow
                      label="Last update"
                      value={activeFormation ? formatDate(activeFormation.updated_at) : 'Not saved'}
                    />
                  </dl>
                </section>
              </aside>
            </div>
          )}
        </div>
      </main>
    </div>
  )
}

function FormationCourt({
  slots,
  canEdit,
  currentUserId,
  selectedSlotNumber,
  formationType,
  onSelectSlot,
  onSlotDragStart,
  onSlotDrop,
  onCourtDrop,
}: {
  slots: EditableSlot[]
  canEdit: boolean
  currentUserId: number | null
  selectedSlotNumber: number | null
  formationType: FormationType
  onSelectSlot: (slotNumber: number) => void
  onSlotDragStart: (event: React.DragEvent, slotNumber: number) => void
  onSlotDrop: (event: React.DragEvent, slotNumber: number) => void
  onCourtDrop: (event: React.DragEvent<HTMLDivElement>) => void
}) {
  return (
    <div
      className="relative aspect-[11/7] min-h-[360px] overflow-hidden rounded-lg border-2 border-white bg-blue-500 shadow-inner"
      style={{
        backgroundColor: '#1d8bd1',
        backgroundImage:
          'linear-gradient(90deg, rgba(255,255,255,0.10) 1px, transparent 1px), linear-gradient(0deg, rgba(255,255,255,0.10) 1px, transparent 1px)',
        backgroundSize: '42px 42px',
      }}
      onDragOver={(event) => {
        if (canEdit && formationType === 'custom') {
          event.preventDefault()
        }
      }}
      onDrop={onCourtDrop}
    >
      {canEdit ? (
        <div className="absolute left-4 top-4 z-20 rounded-md border border-white/50 bg-white/90 px-3 py-1.5 text-xs font-semibold text-blue-900 shadow-sm">
          Drop players onto court slots
        </div>
      ) : null}
      <div className="absolute inset-5 rounded-md border-2 border-white/90" />
      <div className="absolute left-5 right-5 top-1/2 h-1 -translate-y-1/2 bg-white/95 shadow-sm" />
      <div className="absolute left-5 right-5 top-[33%] h-0.5 bg-white/70" />
      <div className="absolute left-5 right-5 top-[67%] h-0.5 bg-white/70" />
      <div className="absolute bottom-5 top-5 left-1/2 w-0.5 -translate-x-1/2 bg-white/45" />
      <div className="absolute inset-x-5 top-[calc(50%-10px)] h-5 border-y border-white/35 bg-white/10" />

      {slots.map((slot) => {
        const isSelected = selectedSlotNumber === slot.slot
        const isCurrentUser = currentUserId !== null && slot.player?.id === currentUserId

        return (
          <button
            key={slot.slot}
            type="button"
            draggable={canEdit && Boolean(slot.player)}
            onDragStart={(event) => onSlotDragStart(event, slot.slot)}
            onDragOver={(event) => {
              if (canEdit) {
                event.preventDefault()
              }
            }}
            onDrop={(event) => onSlotDrop(event, slot.slot)}
            onClick={() => onSelectSlot(slot.slot)}
            className={cn(
              'absolute z-10 -translate-x-1/2 -translate-y-1/2 rounded-lg text-left shadow-lg transition-[left,top,transform,box-shadow,background-color] duration-300',
              slot.player
                ? 'w-28 border border-white/80 bg-white p-2 text-slate-900 hover:-translate-y-[55%] sm:w-36'
                : 'w-24 border border-dashed border-white/80 bg-white/20 p-2 text-white backdrop-blur-sm sm:w-28',
              canEdit ? 'cursor-move' : 'cursor-default',
              isSelected ? 'ring-4 ring-yellow-300' : '',
              isCurrentUser ? 'ring-4 ring-emerald-300' : '',
            )}
            style={{
              left: `${slot.x}%`,
              top: `${slot.y}%`,
            }}
          >
            {slot.player ? (
              <div className="flex min-w-0 items-center gap-2">
                <div
                  className={cn(
                    'flex h-9 w-9 shrink-0 items-center justify-center rounded-md',
                    isCurrentUser ? 'bg-emerald-100 text-emerald-700' : 'bg-blue-100 text-blue-700',
                  )}
                >
                  <Shirt className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex min-w-0 items-center gap-1">
                    {slot.player.jersey_number ? (
                      <span className="shrink-0 rounded bg-blue-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                        #{slot.player.jersey_number}
                      </span>
                    ) : null}
                    <p className="truncate text-sm font-bold">{slot.player.display_name}</p>
                  </div>
                  <p className="truncate text-[11px] font-medium text-blue-700">{slot.label}</p>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <Move className="h-4 w-4 shrink-0" />
                <span className="truncate text-xs font-semibold">{slot.label}</span>
              </div>
            )}
          </button>
        )
      })}
    </div>
  )
}

function PlayerChip({
  player,
  draggable = false,
  compact = false,
  onClick,
  onDragStart,
}: {
  player: FormationPlayer
  draggable?: boolean
  compact?: boolean
  onClick?: () => void
  onDragStart?: (event: React.DragEvent) => void
}) {
  const content = (
    <>
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-200">
        <Shirt className="h-5 w-5" />
      </div>
      <div className="min-w-0 text-left">
        <div className="flex min-w-0 items-center gap-1.5">
          {player.jersey_number ? (
            <span className="shrink-0 rounded bg-blue-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
              #{player.jersey_number}
            </span>
          ) : null}
          <p className="truncate text-sm font-semibold">{player.display_name}</p>
        </div>
        {player.position_label ? (
          <p className="truncate text-xs text-muted-foreground">{player.position_label}</p>
        ) : null}
      </div>
    </>
  )
  const chipClassName = cn(
    'flex min-w-0 items-center gap-3 rounded-lg border border-blue-100 bg-white text-slate-900 shadow-sm dark:border-blue-900 dark:bg-slate-950 dark:text-slate-100',
    draggable || onClick ? 'cursor-move hover:border-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/40' : '',
    compact ? 'p-2' : 'p-3',
  )

  if (onClick) {
    return (
      <button
        type="button"
        draggable={draggable}
        onClick={onClick}
        onDragStart={onDragStart}
        className={cn(chipClassName, 'w-full')}
        aria-label={`Place ${player.display_name}`}
      >
        {content}
      </button>
    )
  }

  return (
    <div
      draggable={draggable}
      onDragStart={onDragStart}
      className={chipClassName}
    >
      {content}
    </div>
  )
}

function EmptyState({
  icon,
  title,
  detail,
}: {
  icon: React.ReactNode
  title: string
  detail: string
}) {
  return (
    <div className="flex min-h-[420px] items-center justify-center rounded-lg border border-border bg-white p-8 text-center shadow-sm dark:bg-slate-900">
      <div className="max-w-md">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-lg bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-200">
          {icon}
        </div>
        <h2 className="text-2xl font-bold text-foreground">{title}</h2>
        <p className="mt-2 text-muted-foreground">{detail}</p>
      </div>
    </div>
  )
}

function StatusRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="max-w-[180px] truncate font-semibold text-foreground">{value}</dd>
    </div>
  )
}

function normalizeSlots(
  formationType: FormationType,
  slots: FormationSlot[],
  templates?: SlotTemplateMap,
) {
  const slotsByNumber = new Map(slots.map((slot) => [slot.slot, slot]))

  return Array.from({ length: 6 }, (_, index) => {
    const slotNumber = index + 1
    const sourceSlot = slotsByNumber.get(slotNumber)
    const template = getSlotTemplate(templates, formationType, slotNumber)

    return {
      slot: slotNumber,
      label: sourceSlot?.label || template.label,
      x: sourceSlot?.x ?? template.x,
      y: sourceSlot?.y ?? template.y,
      note: sourceSlot?.note ?? '',
      player: sourceSlot?.player ?? null,
    }
  })
}

function createEmptySlots(formationType: FormationType, templates?: SlotTemplateMap) {
  return Array.from({ length: 6 }, (_, index) => {
    const slotNumber = index + 1
    const template = getSlotTemplate(templates, formationType, slotNumber)

    return {
      slot: slotNumber,
      label: template.label,
      x: template.x,
      y: template.y,
      note: '',
      player: null,
    }
  })
}

function getSlotTemplate(
  templates: SlotTemplateMap | undefined,
  formationType: FormationType,
  slotNumber: number,
) {
  return (
    templates?.[formationType]?.[String(slotNumber)] ??
    DEFAULT_SLOT_TEMPLATES[formationType]?.[String(slotNumber)] ??
    DEFAULT_SLOT_TEMPLATES[DEFAULT_FORMATION_TYPE][String(slotNumber)]
  )
}

function buildFormationPayload(formationType: FormationType, slots: EditableSlot[]) {
  return {
    formation_type: formationType,
    slots: slots
      .filter((slot) => slot.player)
      .map((slot) => ({
        slot: slot.slot,
        player_id: slot.player?.id,
        label: slot.label,
        x: Math.round(slot.x),
        y: Math.round(slot.y),
        note: slot.note.trim(),
      })),
  }
}

function getFormationOptions(data: TeamFormationResponse | null) {
  return data?.formation_types?.length ? data.formation_types : FORMATION_OPTIONS
}

function formationLabel(formationType: FormationType) {
  return FORMATION_OPTIONS.find((option) => option.value === formationType)?.label ?? formationType
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(value))
}

function clamp(value: number, minimum: number, maximum: number) {
  return Math.min(maximum, Math.max(minimum, value))
}
