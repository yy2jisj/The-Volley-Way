'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Shield } from 'lucide-react'
import DashboardSidebar from '@/components/dashboard-sidebar'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { apiRequest, ApiError } from '@/lib/api'
import { useUserRole } from '@/hooks/use-user-role'

interface RequiredField {
  id: number
  role: string
  key: string
  label: string
  required: boolean
}

interface ProfileFieldsResponse {
  results: Record<string, RequiredField[]>
}

export default function ProfileFieldsPage() {
  const { role, token, isLoading } = useUserRole()
  const [fieldsByRole, setFieldsByRole] = useState<Record<string, RequiredField[]>>({})
  const [savedFieldsByRole, setSavedFieldsByRole] = useState<Record<string, RequiredField[]>>({})
  const [pageLoading, setPageLoading] = useState(true)
  const [savingFieldId, setSavingFieldId] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!token || role !== 'admin') {
      setPageLoading(false)
      return
    }

    let isCancelled = false

    async function loadFields() {
      try {
        const response = await apiRequest<ProfileFieldsResponse>('/admin/profile-fields/', {
          token,
        })
        if (!isCancelled) {
          setFieldsByRole(response.results)
          setSavedFieldsByRole(response.results)
          setError(null)
        }
      } catch (err) {
        if (!isCancelled) {
          setError(err instanceof ApiError ? err.message : 'Unable to load required fields.')
        }
      } finally {
        if (!isCancelled) {
          setPageLoading(false)
        }
      }
    }

    loadFields()

    return () => {
      isCancelled = true
    }
  }, [role, token])

  const totalRequired = useMemo(
    () =>
      Object.values(fieldsByRole)
        .flat()
        .filter((field) => field.required).length,
    [fieldsByRole]
  )

  const updateFieldDraft = (fieldId: number, patch: Partial<RequiredField>) => {
    setFieldsByRole((current) =>
      Object.fromEntries(
        Object.entries(current).map(([groupRole, fields]) => [
          groupRole,
          fields.map((field) => (field.id === fieldId ? { ...field, ...patch } : field)),
        ])
      )
    )
  }

  const savedFieldFor = (fieldId: number) =>
    Object.values(savedFieldsByRole)
      .flat()
      .find((field) => field.id === fieldId) ?? null

  const isDirty = (field: RequiredField) => {
    const savedField = savedFieldFor(field.id)
    if (!savedField) {
      return false
    }

    return savedField.label !== field.label || savedField.required !== field.required
  }

  const saveField = async (field: RequiredField) => {
    if (!token) {
      return
    }

    setSavingFieldId(field.id)
    try {
      const response = await apiRequest<ProfileFieldsResponse>('/admin/profile-fields/', {
        method: 'PATCH',
        token,
        body: {
          requirements: [{ id: field.id, label: field.label.trim(), required: field.required }],
        },
      })
      setFieldsByRole(response.results)
      setSavedFieldsByRole(response.results)
      setError(null)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to update field requirements.')
    } finally {
      setSavingFieldId(null)
    }
  }

  if (isLoading || pageLoading) {
    return (
      <div className="flex bg-background min-h-screen">
        <DashboardSidebar />
        <main className="flex-1 flex items-center justify-center">
          <p className="text-muted-foreground">Loading required fields...</p>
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
            <h2 className="text-xl font-bold text-foreground mb-2">Admin Access Only</h2>
            <p className="text-muted-foreground">
              Required profile fields can only be managed by administrators.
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
          <div className="px-8 py-6 flex items-center gap-4">
            <Link href="/dashboard/settings" className="p-2 hover:bg-accent rounded-lg transition-colors">
              <ArrowLeft className="w-5 h-5 text-muted-foreground" />
            </Link>
            <div>
              <h1 className="text-3xl font-bold text-foreground">Required Profile Fields</h1>
              <p className="text-muted-foreground mt-1">
                Define which fields are mandatory for player and coach profiles.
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

          <div className="grid md:grid-cols-3 gap-4">
            <SummaryCard label="Player Fields" value={String(fieldsByRole.player?.length ?? 0)} />
            <SummaryCard label="Coach Fields" value={String(fieldsByRole.coach?.length ?? 0)} />
            <SummaryCard label="Total Required" value={String(totalRequired)} accent="text-green-600" />
          </div>

          {Object.entries(fieldsByRole).map(([groupRole, fields]) => (
            <Card key={groupRole} className="border border-border bg-white dark:bg-slate-800 p-8">
              <h2 className="text-xl font-bold text-foreground mb-6 capitalize">{groupRole} Fields</h2>
              <div className="space-y-4">
                {fields.map((field) => (
                  <div
                    key={field.id}
                    className="rounded-lg border border-border bg-background p-4 space-y-4"
                  >
                    <div className="space-y-2">
                      <p className="text-sm font-medium text-muted-foreground uppercase tracking-wide">
                        {field.key}
                      </p>
                      <Input
                        value={field.label}
                        onChange={(event) => updateFieldDraft(field.id, { label: event.target.value })}
                      />
                    </div>

                    <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                      <div className="flex items-center gap-3">
                        <Switch
                          checked={field.required}
                          disabled={savingFieldId === field.id}
                          onCheckedChange={(checked) =>
                            updateFieldDraft(field.id, { required: checked })
                          }
                        />
                        <span className="text-sm text-muted-foreground">
                          {field.required ? 'Required for completion' : 'Optional'}
                        </span>
                      </div>

                      <Button
                        variant="outline"
                        disabled={savingFieldId === field.id || !isDirty(field) || !field.label.trim()}
                        onClick={() => saveField(field)}
                      >
                        {savingFieldId === field.id ? 'Saving...' : 'Save Field'}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          ))}
        </div>
      </main>
    </div>
  )
}

function SummaryCard({
  label,
  value,
  accent = 'text-primary',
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
