'use client'

import { PageWidthProvider } from '@/contexts/PageWidthContext'
import { PublicFontProvider } from '@/contexts/PublicFontContext'
import { AuthProvider } from '@/contexts/AuthContext'
import { AppModeGuard } from '@/components/layout/AppModeGuard'
import { CallProvider } from '@/components/calls/CallProvider'

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <AppModeGuard />
      <CallProvider>
        <PageWidthProvider>
          <PublicFontProvider>
            {children}
          </PublicFontProvider>
        </PageWidthProvider>
      </CallProvider>
    </AuthProvider>
  )
}
