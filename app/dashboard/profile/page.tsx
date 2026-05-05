'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Mail, Phone, Shield } from 'lucide-react'
import DashboardSidebar from '@/components/dashboard-sidebar'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { apiRequest, ApiError, type ApiUser } from '@/lib/api'
import { PLAYER_POSITION_OPTIONS, type PlayerPosition } from '@/lib/player-positions'
import { useUserRole } from '@/hooks/use-user-role'

interface EmergencyContact {
  name: string
  relationship: string
  phone: string
  alternate_phone: string
  notes: string
}

interface RequiredField {
  id: number
  role: string
  key: string
  label: string
  required: boolean
}

interface AssignedTeam {
  team_id: number
  team_name: string
  team_display_name: string
  assignment_role: 'player' | 'coach'
}

interface RegistrationSummary {
  id: number
  status: 'complete' | 'incomplete' | 'pending'
}

interface RegistrationsResponse {
  results: RegistrationSummary[]
}

interface ProfileResponse {
  user: ApiUser
  emergency_contact: EmergencyContact | null
  required_fields: RequiredField[]
  assigned_teams: AssignedTeam[]
}

const emptyEmergencyContact: EmergencyContact = {
  name: '',
  relationship: '',
  phone: '',
  alternate_phone: '',
  notes: '',
}

function digitsOnly(value: string) {
  return value.replace(/\D+/g, '')
}

function isEmergencyContactComplete(contact: EmergencyContact | null) {
  return Boolean(contact?.name?.trim() && contact?.relationship?.trim() && contact?.phone?.trim())
}

export default function ProfilePage() {
  const { role, token, isLoading, refreshUser } = useUserRole()
  const [data, setData] = useState<ProfileResponse | null>(null)
  const [registrations, setRegistrations] = useState<RegistrationsResponse | null>(null)
  const [pageLoading, setPageLoading] = useState(true)
  const [isSavingProfile, setIsSavingProfile] = useState(false)
  const [isSavingEmergency, setIsSavingEmergency] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!token) {
      setPageLoading(false)
      return
    }

    let isCancelled = false

    async function loadProfile() {
      try {
        const [profileResponse, registrationsResponse] = await Promise.all([
          apiRequest<ProfileResponse>('/profile/me/', { token }),
          role === 'player'
            ? apiRequest<RegistrationsResponse>('/registrations/me/', { token })
            : Promise.resolve(null),
        ])
        if (!isCancelled) {
          setData(profileResponse)
          setRegistrations(registrationsResponse)
          setError(null)
        }
      } catch (err) {
        if (!isCancelled) {
          setError(err instanceof ApiError ? err.message : 'Unable to load profile.')
        }
      } finally {
        if (!isCancelled) {
          setPageLoading(false)
        }
      }
    }

    loadProfile()

    return () => {
      isCancelled = true
    }
  }, [role, token])

  const updateUserField = (field: keyof ApiUser, value: string) => {
    if (!data) {
      return
    }

    setData({
      ...data,
      user: {
        ...data.user,
        [field]: value,
      },
    })
  }

  const updateEmergencyField = (field: keyof EmergencyContact, value: string) => {
    if (!data) {
      return
    }

    setData({
      ...data,
      emergency_contact: {
        ...(data.emergency_contact ?? emptyEmergencyContact),
        [field]: value,
      },
    })
  }

  const requiredFieldStatuses = useMemo(() => {
    if (!data) {
      return []
    }

    const fullName = `${data.user.first_name} ${data.user.last_name}`.trim()
    const hasEmail = Boolean(data.user.email?.trim())
    const hasPhone = Boolean(data.user.phone?.trim())
    const hasAddress = Boolean(data.user.address?.trim())
    const hasPosition = Boolean(data.user.position?.trim())
    const hasEmergency = isEmergencyContactComplete(data.emergency_contact)
    const registrationsList = registrations?.results ?? []
    const coachAssignments = data.assigned_teams.filter((team) => team.assignment_role === 'coach')

    return data.required_fields.map((field) => {
      switch (field.key) {
        case 'full_name':
          return {
            ...field,
            complete: Boolean(fullName),
            detail: fullName ? 'Full name on file' : 'Full name missing',
          }
        case 'email':
          return {
            ...field,
            complete: hasEmail,
            detail: hasEmail ? 'Email address on file' : 'Email address missing',
          }
        case 'phone':
          return {
            ...field,
            complete: hasPhone,
            detail: hasPhone ? 'Phone number on file' : 'Phone number missing',
          }
        case 'address':
          return {
            ...field,
            complete: hasAddress,
            detail: hasAddress ? 'Address on file' : 'Address missing',
          }
        case 'position':
          return {
            ...field,
            complete: hasPosition,
            detail: hasPosition ? 'Playing position on file' : 'Playing position missing',
          }
        case 'emergency_contact':
          return {
            ...field,
            complete: hasEmergency,
            detail: hasEmergency
              ? 'Emergency contact on file'
              : 'Emergency contact missing required details',
          }
        case 'medical_forms': {
          if (registrationsList.length === 0) {
            return {
              ...field,
              complete: false,
              detail: 'No registration records have been created yet',
            }
          }

          const complete = registrationsList.every((registration) => registration.status === 'complete')
          return {
            ...field,
            complete,
            detail: complete ? 'Registration documents complete' : 'Registration review still pending',
          }
        }
        case 'assigned_teams':
          return {
            ...field,
            complete: coachAssignments.length > 0,
            detail:
              coachAssignments.length > 0
                ? `${coachAssignments.length} team(s) assigned`
                : 'No teams assigned yet',
          }
        default:
          return {
            ...field,
            complete: !field.required,
            detail: field.required ? 'Configured as required by the club admin' : 'Optional field',
          }
      }
    })
  }, [data, registrations])

  const saveProfile = async () => {
    if (!token || !data) {
      return
    }

    setIsSavingProfile(true)
    try {
      const response = await apiRequest<ProfileResponse>('/profile/me/', {
        method: 'PATCH',
        token,
        body: {
          first_name: data.user.first_name,
          last_name: data.user.last_name,
          email: data.user.email,
          phone: data.user.phone,
          address: data.user.address,
          position: role === 'player' ? data.user.position ?? '' : undefined,
          jersey_number: role === 'player' ? data.user.jersey_number ?? '' : undefined,
        },
      })
      setData(response)
      await refreshUser()
      setError(null)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to save profile.')
    } finally {
      setIsSavingProfile(false)
    }
  }

  const saveEmergencyContact = async () => {
    if (!token || !data) {
      return
    }

    setIsSavingEmergency(true)
    try {
      const response = await apiRequest<ProfileResponse>('/profile/me/', {
        method: 'PATCH',
        token,
        body: {
          emergency_contact: data.emergency_contact ?? emptyEmergencyContact,
        },
      })
      setData(response)
      setError(null)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to save emergency contact.')
    } finally {
      setIsSavingEmergency(false)
    }
  }

  if (isLoading || pageLoading) {
    return (
      <div className="flex bg-background min-h-screen">
        <DashboardSidebar />
        <main className="flex-1 flex items-center justify-center">
          <p className="text-muted-foreground">Loading profile...</p>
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
              <h1 className="text-3xl font-bold text-foreground">
                {role === 'coach' ? 'Coach Profile' : role === 'admin' ? 'Admin Profile' : 'My Profile'}
              </h1>
              <p className="text-muted-foreground mt-1">
                Manage your account details and required profile information.
              </p>
            </div>
          </div>
        </div>

        <div className="p-8 max-w-5xl space-y-6">
          {error && (
            <Card className="border-destructive/20 bg-destructive/5 p-4 text-destructive">
              {error}
            </Card>
          )}

          {!data ? (
            <Card className="border border-border bg-white dark:bg-slate-800 p-8">
              <p className="text-muted-foreground">Profile data is unavailable.</p>
            </Card>
          ) : (
            <>
              <Card className="border border-border bg-white dark:bg-slate-800 p-8">
                <div className="flex flex-col md:flex-row md:items-start gap-6">
                  <div className="w-24 h-24 bg-gradient-to-br from-primary to-accent rounded-lg flex items-center justify-center">
                    <span className="text-4xl font-bold text-primary-foreground">
                      {initials(data.user.display_name)}
                    </span>
                  </div>

                  <div className="space-y-3">
                    <div>
                      <h2 className="text-3xl font-bold text-foreground">{data.user.display_name}</h2>
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        <p className="text-muted-foreground capitalize">{data.user.role}</p>
                        {role === 'player' && data.user.position_label ? (
                          <span className="rounded-full border border-border bg-background px-3 py-1 text-xs font-medium text-foreground">
                            {data.user.position_label}
                          </span>
                        ) : null}
                        {role === 'player' && data.user.jersey_number ? (
                          <span className="rounded-full border border-border bg-background px-3 py-1 text-xs font-medium text-foreground">
                            #{data.user.jersey_number}
                          </span>
                        ) : null}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-3 text-sm">
                      <div className="flex items-center gap-2 rounded-lg border border-border bg-background px-4 py-2">
                        <Mail className="w-4 h-4 text-muted-foreground" />
                        <span className="text-foreground">{data.user.email}</span>
                      </div>
                      <div className="flex items-center gap-2 rounded-lg border border-border bg-background px-4 py-2">
                        <Phone className="w-4 h-4 text-muted-foreground" />
                        <span className="text-foreground">{data.user.phone || 'No phone on file'}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </Card>

              <Card className="border border-border bg-white dark:bg-slate-800 p-8">
                <div className="flex items-center justify-between mb-6">
                  <h2 className="text-xl font-bold text-foreground">Contact Information</h2>
                  <Button onClick={saveProfile} disabled={isSavingProfile}>
                    {isSavingProfile ? 'Saving...' : 'Save Contact Info'}
                  </Button>
                </div>

                <div className="grid md:grid-cols-2 gap-4">
                  <FormField
                    id="first-name"
                    label="First Name"
                    value={data.user.first_name}
                    onChange={(value) => updateUserField('first_name', value)}
                  />
                  <FormField
                    id="last-name"
                    label="Last Name"
                    value={data.user.last_name}
                    onChange={(value) => updateUserField('last_name', value)}
                  />
                  <FormField
                    id="email"
                    label="Email"
                    type="email"
                    value={data.user.email}
                    onChange={(value) => updateUserField('email', value)}
                  />
                  <FormField
                    id="phone"
                    label="Phone"
                    type="tel"
                    numbersOnly
                    value={data.user.phone}
                    onChange={(value) => updateUserField('phone', value)}
                  />
                  {role === 'player' && (
                    <>
                      <div className="space-y-2">
                        <Label htmlFor="position">Playing Position</Label>
                        <Select
                          value={(data.user.position as PlayerPosition | '') || undefined}
                          onValueChange={(value: PlayerPosition) => updateUserField('position', value)}
                        >
                          <SelectTrigger id="position">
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

                      <FormField
                        id="jersey-number"
                        label="Jersey Number"
                        numbersOnly
                        maxLength={3}
                        value={data.user.jersey_number ?? ''}
                        onChange={(value) => updateUserField('jersey_number', value)}
                      />
                    </>
                  )}
                </div>

                <div className="mt-4">
                  <FormField
                    id="address"
                    label={role === 'coach' ? 'Primary Location' : 'Address'}
                    value={data.user.address}
                    onChange={(value) => updateUserField('address', value)}
                  />
                </div>
              </Card>

              {role === 'player' && (
                <Card className="border border-border bg-white dark:bg-slate-800 p-8">
                  <div className="flex items-center justify-between mb-6">
                    <h2 className="text-xl font-bold text-foreground">Emergency Contact</h2>
                    <Button onClick={saveEmergencyContact} disabled={isSavingEmergency}>
                      {isSavingEmergency ? 'Saving...' : 'Save Emergency Contact'}
                    </Button>
                  </div>

                  <div className="grid md:grid-cols-2 gap-4">
                    <FormField
                      id="emergency-name"
                      label="Contact Name"
                      value={data.emergency_contact?.name ?? ''}
                      onChange={(value) => updateEmergencyField('name', value)}
                    />
                    <FormField
                      id="emergency-relationship"
                      label="Relationship"
                      value={data.emergency_contact?.relationship ?? ''}
                      onChange={(value) => updateEmergencyField('relationship', value)}
                    />
                    <FormField
                      id="emergency-phone"
                      label="Primary Phone"
                      type="tel"
                      numbersOnly
                      value={data.emergency_contact?.phone ?? ''}
                      onChange={(value) => updateEmergencyField('phone', value)}
                    />
                    <FormField
                      id="emergency-alt-phone"
                      label="Alternate Phone"
                      type="tel"
                      numbersOnly
                      value={data.emergency_contact?.alternate_phone ?? ''}
                      onChange={(value) => updateEmergencyField('alternate_phone', value)}
                    />
                  </div>

                  <div className="mt-4 space-y-2">
                    <Label htmlFor="emergency-notes">Notes</Label>
                    <Textarea
                      id="emergency-notes"
                      rows={3}
                      value={data.emergency_contact?.notes ?? ''}
                      onChange={(event) => updateEmergencyField('notes', event.target.value)}
                    />
                  </div>
                </Card>
              )}

              {role === 'admin' && (
                <Card className="border border-border bg-white dark:bg-slate-800 p-8">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <h2 className="text-xl font-bold text-foreground">Required Profile Fields</h2>
                      <p className="text-sm text-muted-foreground mt-1">
                        Configure required player and coach fields from the admin settings page.
                      </p>
                    </div>
                    <Button asChild className="gap-2">
                      <Link href="/dashboard/settings/profile-fields">
                        <Shield className="w-4 h-4" />
                        Manage Fields
                      </Link>
                    </Button>
                  </div>
                </Card>
              )}

              <Card className="border border-border bg-white dark:bg-slate-800 p-8">
                <h2 className="text-xl font-bold text-foreground mb-4">Required Fields</h2>
                <div className="grid md:grid-cols-2 gap-3">
                  {requiredFieldStatuses.map((field) => (
                    <div key={field.id} className="rounded-lg border border-border bg-background p-4">
                      <div className="flex items-center justify-between gap-3">
                        <p className="font-medium text-foreground">{field.label}</p>
                        <span
                          className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                            field.complete
                              ? 'bg-green-100 text-green-700'
                              : field.required
                                ? 'bg-orange-100 text-orange-800'
                                : 'bg-gray-100 text-gray-700'
                          }`}
                        >
                          {field.complete ? 'Complete' : field.required ? 'Pending' : 'Optional'}
                        </span>
                      </div>
                      <p className="text-sm text-muted-foreground mt-1">{field.detail}</p>
                    </div>
                  ))}
                </div>
              </Card>
            </>
          )}
        </div>
      </main>
    </div>
  )
}

function FormField({
  id,
  label,
  value,
  onChange,
  type = 'text',
  numbersOnly = false,
  maxLength,
}: {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  type?: string
  numbersOnly?: boolean
  maxLength?: number
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type={type}
        inputMode={numbersOnly ? 'numeric' : undefined}
        pattern={numbersOnly ? '[0-9]*' : undefined}
        maxLength={maxLength}
        value={value}
        onChange={(event) =>
          onChange(
            (numbersOnly ? digitsOnly(event.target.value) : event.target.value).slice(
              0,
              maxLength,
            )
          )
        }
      />
    </div>
  )
}

function initials(displayName: string) {
  return displayName
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('')
}
