'use client'

import React, { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import DashboardSidebar from '@/components/dashboard-sidebar'
import PlayerDashboard from '@/components/dashboards/player-dashboard'
import CoachDashboard from '@/components/dashboards/coach-dashboard'
import AdminDashboard from '@/components/dashboards/admin-dashboard'
import { useUserRole } from '@/hooks/use-user-role'

export default function DashboardPage() {
  const { role, isLoading } = useUserRole()
  const router = useRouter()
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setMounted(true)
  }, [])

  useEffect(() => {
    if (mounted && !isLoading && !role) {
      router.replace('/login')
    }
  }, [isLoading, mounted, role, router])

  if (!mounted || isLoading) {
    return (
      <div className="flex bg-background min-h-screen">
        <DashboardSidebar />
        <div className="flex-1 p-8 flex items-center justify-center">
          <p className="text-muted-foreground">{"Loading..."}</p>
        </div>
      </div>
    )
  }

  if (!role) {
    return null
  }

  return (
    <div className="flex bg-background min-h-screen">
      <DashboardSidebar />
      <main className="flex-1">
        {role === 'player' && <PlayerDashboard />}
        {role === 'coach' && <CoachDashboard />}
        {role === 'admin' && <AdminDashboard />}
      </main>
    </div>
  )
}
