'use client'

import { useEffect, useState } from 'react'

import {
  apiRequest,
  clearStoredAuthSession,
  getStoredAuthToken,
  getStoredAuthUser,
  setStoredAuthSession,
  type ApiUser,
} from '@/lib/api'

export type UserRole = 'player' | 'coach' | 'admin'

export function useUserRole() {
  const [user, setUser] = useState<ApiUser | null>(getStoredAuthUser())
  const [token, setToken] = useState<string | null>(getStoredAuthToken())
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    const storedToken = getStoredAuthToken()
    if (!storedToken) {
      setUser(null)
      setToken(null)
      setIsLoading(false)
      return
    }

    setToken(storedToken)

    apiRequest<{ user: ApiUser }>('/auth/me/', { token: storedToken })
      .then((response) => {
        setUser(response.user)
        setStoredAuthSession(storedToken, response.user)
      })
      .catch(() => {
        clearStoredAuthSession()
        setUser(null)
        setToken(null)
      })
      .finally(() => {
        setIsLoading(false)
      })
  }, [])

  const setAuthSession = (nextToken: string, nextUser: ApiUser) => {
    setStoredAuthSession(nextToken, nextUser)
    setToken(nextToken)
    setUser(nextUser)
  }

  const refreshUser = async () => {
    const activeToken = getStoredAuthToken()
    if (!activeToken) {
      setUser(null)
      setToken(null)
      return
    }

    const response = await apiRequest<{ user: ApiUser }>('/auth/me/', {
      token: activeToken,
    })
    setStoredAuthSession(activeToken, response.user)
    setUser(response.user)
    setToken(activeToken)
  }

  const logout = async () => {
    const activeToken = getStoredAuthToken()
    if (activeToken) {
      try {
        await apiRequest('/auth/logout/', {
          method: 'POST',
          token: activeToken,
        })
      } catch {
        // Clearing the local session is sufficient if the backend token is already invalid.
      }
    }

    clearStoredAuthSession()
    setUser(null)
    setToken(null)
  }

  return {
    role: user?.role ?? null,
    user,
    token,
    isLoading,
    setAuthSession,
    refreshUser,
    logout,
  }
}
