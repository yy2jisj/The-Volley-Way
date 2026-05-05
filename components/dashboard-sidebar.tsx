'use client'

import React from "react"

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  Activity,
  LayoutDashboard, 
  Users, 
  Calendar,
  ChevronDown,
  LayoutTemplate,
  LogOut,
  Megaphone,
  ClipboardCheck,
  History,
  MessageCircle,
  Shield,
  UserCheck
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import FloatingAiButton from '@/components/floating-ai-button'
import { cn } from '@/lib/utils'
import { useUserRole, type UserRole } from '@/hooks/use-user-role'

interface NavItem {
  label: string
  href: string
  icon: React.ReactNode
  roles?: UserRole[]
}

const allNavItems: NavItem[] = [
  {
    label: 'Dashboard',
    href: '/dashboard',
    icon: <LayoutDashboard className="w-5 h-5" />,
    roles: ['player', 'coach', 'admin']
  },
  {
    label: 'Calendar',
    href: '/dashboard/calendar',
    icon: <Calendar className="w-5 h-5" />,
    roles: ['player', 'coach', 'admin']
  },
  {
    label: 'Teams',
    href: '/dashboard/teams',
    icon: <Users className="w-5 h-5" />,
    roles: ['coach', 'admin']
  },
  {
    label: 'Team Formation',
    href: '/dashboard/team-formation',
    icon: <LayoutTemplate className="w-5 h-5" />,
    roles: ['player', 'coach', 'admin']
  },
  {
    label: 'Announcements',
    href: '/dashboard/announcements',
    icon: <Megaphone className="w-5 h-5" />,
    roles: ['player', 'coach', 'admin']
  },
  {
    label: 'Assistant',
    href: '/dashboard/assistant',
    icon: <MessageCircle className="w-5 h-5" />,
    roles: ['player', 'coach', 'admin']
  },
  {
    label: 'Attendance',
    href: '/dashboard/attendance',
    icon: <ClipboardCheck className="w-5 h-5" />,
    roles: ['player']
  },
  {
    label: 'User Management',
    href: '/dashboard/users',
    icon: <Shield className="w-5 h-5" />,
    roles: ['admin']
  },
  {
    label: 'Audit Log',
    href: '/dashboard/audit-log',
    icon: <History className="w-5 h-5" />,
    roles: ['admin']
  },
  {
    label: 'Registrations',
    href: '/dashboard/registrations',
    icon: <UserCheck className="w-5 h-5" />,
    roles: ['player', 'coach', 'admin']
  }
]

export default function DashboardSidebar() {
  const pathname = usePathname()
  const { role, user, isLoading, logout } = useUserRole()

  if (isLoading || !role) {
    return null
  }

  const initials = (user?.display_name ?? 'User')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('')

  // Filter navigation items based on user role
  const navItems = allNavItems.filter(item => 
    !item.roles || item.roles.includes(role)
  )

  return (
    <>
      <aside className="sticky top-0 h-screen w-64 shrink-0 overflow-hidden border-r border-sidebar-border bg-sidebar text-sidebar-foreground flex flex-col">
        {/* Logo */}
        <div className="p-6 border-b border-sidebar-border">
          <Link href="/dashboard" className="flex items-center gap-3 hover:opacity-80 transition-opacity">
            <div className="w-8 h-8 bg-primary rounded-lg flex items-center justify-center">
              <Activity className="w-5 h-5 text-white" />
            </div>
            <span className="text-lg font-bold text-sidebar-foreground">The V🏐lley Way</span>
          </Link>
        </div>

        {/* Navigation */}
        <nav className="flex-1 overflow-y-auto p-4 space-y-2">
          {navItems.map((item) => {
            const isActive = pathname === item.href
            return (
              <Link key={item.href} href={item.href}>
                <div
                  className={cn(
                    'flex items-center gap-3 px-4 py-3 rounded-lg transition-colors cursor-pointer',
                    isActive
                      ? 'bg-primary text-white'
                      : 'text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground'
                  )}
                >
                  {item.icon}
                  <span className="text-sm font-medium">{item.label}</span>
                </div>
              </Link>
            )
          })}
        </nav>

        {/* User Menu */}
        <div className="p-4 border-t border-sidebar-border space-y-2">
          <details className="group">
            <summary className="flex items-center gap-3 px-4 py-2 rounded-lg cursor-pointer hover:bg-sidebar-accent/50 transition-colors">
              <div className="w-8 h-8 bg-primary rounded-full flex items-center justify-center">
                <span className="text-xs font-bold text-white">{initials || 'U'}</span>
              </div>
              <div className="flex-1 text-sm font-medium">{user?.display_name ?? 'User'}</div>
              <ChevronDown className="w-4 h-4 group-open:rotate-180 transition-transform" />
            </summary>
            <div className="mt-2 ml-4 space-y-2">
              <Button asChild variant="ghost" className="w-full justify-start text-xs">
                <Link href="/dashboard/profile">Profile</Link>
              </Button>
              <Button asChild variant="ghost" className="w-full justify-start text-xs">
                <Link href="/dashboard/settings">Settings</Link>
              </Button>
              <hr className="my-1 border-sidebar-border" />
              <Button
                variant="ghost"
                className="w-full justify-start text-xs gap-2 text-destructive hover:text-destructive"
                onClick={async () => {
                  await logout()
                  window.location.href = '/login'
                }}
              >
                <LogOut className="w-3 h-3" />
                Logout
              </Button>
              {/*<button
                onClick={() => {
                  logout()
                  window.location.href = '/'
                }}
                className="w-full"
              >
                <Button variant="ghost" className="w-full justify-start text-xs gap-2 text-destructive hover:text-destructive">
                  <LogOut className="w-3 h-3" />
                  Logout
                </Button>
              </button>*/}
            </div>
          </details>
        </div>
      </aside>
      <FloatingAiButton />
    </>
  )
}
