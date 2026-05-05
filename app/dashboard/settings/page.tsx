'use client'

import { useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Lock, Shield, UserCircle2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import DashboardSidebar from '@/components/dashboard-sidebar'
import { useUserRole } from '@/hooks/use-user-role'
import { apiRequest, ApiError } from '@/lib/api'

export default function SettingsPage() {
  const { role, user, token, isLoading, setAuthSession } = useUserRole()
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [passwordError, setPasswordError] = useState<string | null>(null)
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null)
  const [isChangingPassword, setIsChangingPassword] = useState(false)

  const handlePasswordChange = async (event: React.FormEvent) => {
    event.preventDefault()

    if (!token || !user) {
      setPasswordError('You must be signed in to change your password.')
      return
    }

    if (!currentPassword || !newPassword || !confirmPassword) {
      setPasswordError('Complete all password fields before saving.')
      return
    }

    if (newPassword !== confirmPassword) {
      setPasswordError('New password and confirmation do not match.')
      return
    }

    setIsChangingPassword(true)
    setPasswordError(null)
    setPasswordSuccess(null)

    try {
      const response = await apiRequest<{ detail: string; token: string; user: typeof user }>(
        '/auth/change-password/',
        {
          method: 'POST',
          token,
          body: {
            current_password: currentPassword,
            new_password: newPassword,
          },
        }
      )

      setAuthSession(response.token, response.user)
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setPasswordSuccess(response.detail)
    } catch (error) {
      setPasswordError(
        error instanceof ApiError ? error.message : 'Unable to update password.'
      )
    } finally {
      setIsChangingPassword(false)
    }
  }

  if (isLoading) {
    return (
      <div className="flex bg-background min-h-screen">
        <DashboardSidebar />
        <main className="flex-1 flex items-center justify-center">
          <p className="text-muted-foreground">Loading settings...</p>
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
              <h1 className="text-3xl font-bold text-foreground">Settings</h1>
              <p className="text-muted-foreground mt-1">
                Review account access and open the sprint 1 management pages.
              </p>
            </div>
          </div>
        </div>

        <div className="p-8 max-w-4xl space-y-6">
          <Card className="border border-border bg-white dark:bg-slate-800 p-8">
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center">
                <UserCircle2 className="w-6 h-6 text-primary" />
              </div>
              <div className="space-y-2">
                <h2 className="text-xl font-bold text-foreground">Account Summary</h2>
                <p className="text-sm text-muted-foreground">
                  Signed in as {user?.display_name ?? 'User'} with {role ?? 'no'} access.
                </p>
                <div className="grid md:grid-cols-2 gap-3 pt-2 text-sm">
                  <div className="rounded-lg border border-border bg-background p-4">
                    <p className="text-muted-foreground">Email</p>
                    <p className="font-medium text-foreground mt-1">{user?.email ?? 'Unavailable'}</p>
                  </div>
                  <div className="rounded-lg border border-border bg-background p-4">
                    <p className="text-muted-foreground">Role</p>
                    <p className="font-medium text-foreground mt-1 capitalize">{role ?? 'Unavailable'}</p>
                  </div>
                </div>
              </div>
            </div>
          </Card>

          <Card className="border border-border bg-white dark:bg-slate-800 p-8">
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center">
                <Lock className="w-6 h-6 text-primary" />
              </div>
              <div className="space-y-4 flex-1">
                <h2 className="text-xl font-bold text-foreground">Profile & Access</h2>
                <p className="text-sm text-muted-foreground">
                  Update personal details from your profile page and sign out from the sidebar menu on shared devices.
                </p>
                <div className="flex flex-wrap gap-3 pt-2">
                  <Button asChild variant="outline">
                    <Link href="/dashboard/profile">Open Profile</Link>
                  </Button>
                  <Button asChild variant="outline">
                    <Link href="/dashboard">Back to Dashboard</Link>
                  </Button>
                </div>

                <form onSubmit={handlePasswordChange} className="space-y-4 rounded-lg border border-border bg-background p-5">
                  <div>
                    <h3 className="text-base font-semibold text-foreground">Change Password</h3>
                    <p className="mt-1 text-sm text-muted-foreground">
                      Password updates keep this session active and sign out any previous sessions.
                    </p>
                  </div>

                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="space-y-2 md:col-span-2">
                      <Label htmlFor="current-password">Current Password</Label>
                      <Input
                        id="current-password"
                        type="password"
                        value={currentPassword}
                        onChange={(event) => setCurrentPassword(event.target.value)}
                        autoComplete="current-password"
                      />
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="new-password">New Password</Label>
                      <Input
                        id="new-password"
                        type="password"
                        value={newPassword}
                        onChange={(event) => setNewPassword(event.target.value)}
                        autoComplete="new-password"
                      />
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="confirm-password">Confirm New Password</Label>
                      <Input
                        id="confirm-password"
                        type="password"
                        value={confirmPassword}
                        onChange={(event) => setConfirmPassword(event.target.value)}
                        autoComplete="new-password"
                      />
                    </div>
                  </div>

                  <p className="text-xs text-muted-foreground">
                    Django password validation is enabled, so common or weak passwords will be rejected.
                  </p>

                  {passwordError && (
                    <div className="rounded-lg border border-destructive/20 bg-destructive/5 px-4 py-3 text-sm text-destructive">
                      {passwordError}
                    </div>
                  )}

                  {passwordSuccess && (
                    <div className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">
                      {passwordSuccess}
                    </div>
                  )}

                  <div className="flex justify-end">
                    <Button type="submit" disabled={isChangingPassword}>
                      {isChangingPassword ? 'Updating Password...' : 'Update Password'}
                    </Button>
                  </div>
                </form>
              </div>
            </div>
          </Card>

          {role === 'admin' && (
            <Card className="border border-border bg-white dark:bg-slate-800 p-8">
              <div className="flex items-start gap-4">
                <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center">
                  <Shield className="w-6 h-6 text-primary" />
                </div>
                <div className="space-y-2 flex-1">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <h2 className="text-xl font-bold text-foreground">Required Profile Fields</h2>
                      <p className="text-sm text-muted-foreground mt-1">
                        Manage the required player and coach fields used in sprint 1 registration flows.
                      </p>
                    </div>
                    <Button asChild>
                      <Link href="/dashboard/settings/profile-fields">Manage Fields</Link>
                    </Button>
                  </div>
                </div>
              </div>
            </Card>
          )}
        </div>
      </main>
    </div>
  )
}
