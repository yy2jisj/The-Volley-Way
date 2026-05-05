'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Activity, ArrowRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card } from '@/components/ui/card'
import { useUserRole } from '@/hooks/use-user-role'
import { apiRequest, ApiError, type ApiUser } from '@/lib/api'

export default function SignUpPage() {
  const router = useRouter()
  const { setAuthSession } = useUserRole()
  const [clubName, setClubName] = useState('')
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    if (password !== confirmPassword) {
      setError("Passwords do not match.")
      return
    }

    setIsLoading(true)
    setError(null)

    try {
      const response = await apiRequest<{ token: string; user: ApiUser }>('/auth/signup/', {
        method: 'POST',
        body: {
          club_name: clubName,
          full_name: fullName,
          email,
          password,
        },
      })

      setAuthSession(response.token, response.user)
      router.push('/dashboard')
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to create your account.')
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-background via-background to-blue-50 dark:from-slate-900 dark:via-slate-900 dark:to-slate-800 flex items-center justify-center p-4">

      <div className="absolute inset-0 overflow-hidden">
        <div className="absolute -top-40 -right-40 h-80 w-80 rounded-full bg-primary/20 opacity-20 blur-3xl" />
        <div className="absolute -bottom-40 -left-40 h-80 w-80 rounded-full bg-accent/20 opacity-20 blur-3xl" />
      </div>

      <div className="relative w-full max-w-md">
        <div className="flex items-center justify-center mb-8">
          <Link href="/" className="flex items-center gap-2 hover:opacity-80 transition-opacity">
            <div className="w-10 h-10 bg-primary rounded-lg flex items-center justify-center">
              <Activity className="w-6 h-6 text-primary-foreground" />
            </div>
            <span className="text-2xl font-bold text-foreground">The V🏐lley Way</span>
          </Link>
        </div>

        <Card className="border border-border bg-white/95 dark:bg-slate-800/95 backdrop-blur-sm">
          <div className="p-8">
            <h1 className="text-2xl font-bold text-foreground mb-2">{"Create Your Account"}</h1>
            <p className="text-muted-foreground mb-8">
              {"Create your club workspace and first admin account."}
            </p>

            <form onSubmit={handleSubmit} className="space-y-5">
              <div>
                <label htmlFor="clubName" className="block text-sm font-medium text-foreground mb-2">
                  {"Club Name"}
                </label>
                <Input
                  id="clubName"
                  type="text"
                  placeholder="The Volley Way"
                  value={clubName}
                  onChange={(e) => setClubName(e.target.value)}
                  required
                  className="w-full"
                />
              </div>

              <div>
                <label htmlFor="fullName" className="block text-sm font-medium text-foreground mb-2">
                  {"Full Name"}
                </label>
                <Input
                  id="fullName"
                  type="text"
                  placeholder="John Doe"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                  className="w-full"
                />
              </div>

              <div>
                <label htmlFor="email" className="block text-sm font-medium text-foreground mb-2">
                  {"Email Address"}
                </label>
                <Input
                  id="email"
                  type="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  className="w-full"
                />
              </div>

              <div>
                <label htmlFor="password" className="block text-sm font-medium text-foreground mb-2">
                  {"Password"}
                </label>
                <Input
                  id="password"
                  type="password"
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  className="w-full"
                />
              </div>

              <div>
                <label htmlFor="confirmPassword" className="block text-sm font-medium text-foreground mb-2">
                  {"Confirm Password"}
                </label>
                <Input
                  id="confirmPassword"
                  type="password"
                  placeholder="••••••••"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  className="w-full"
                />
              </div>

              {error && (
                <div className="rounded-lg border border-destructive/20 bg-destructive/5 px-4 py-3 text-sm text-destructive">
                  {error}
                </div>
              )}

              <Button 
                type="submit" 
                className="w-full gap-2 mt-6"
                disabled={isLoading}
              >
                {isLoading ? "Creating account..." : "Create Account"}
                <ArrowRight className="w-4 h-4" />
              </Button>
            </form>

            <div className="relative my-6">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-border"></div>
              </div>
              <div className="relative flex justify-center text-sm">
                <span className="px-2 bg-white text-muted-foreground">{"Already have an account?"}</span>
              </div>
            </div>

            <Button asChild variant="outline" className="w-full bg-transparent">
              <Link href="/login">{"Sign In Instead"}</Link>
            </Button>
          </div>
        </Card>

        <p className="text-center text-sm text-muted-foreground mt-6">
          {"Public signup creates a new club workspace and its first admin account. Additional player and coach accounts are created from that club admin dashboard."}
        </p>
      </div>
    </div>
  )
}
