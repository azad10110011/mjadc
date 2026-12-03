'use client'

// Student › Messages (Session 27): conversations with subject teachers. ?thread=<id> opens one directly.

import { Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import { PanelLayout } from '@/components/layout'
import { MessagesInbox } from '@/components/messaging/Inbox'

function Inner() {
  const params = useSearchParams()
  const thread = Number(params.get('thread')) || null
  return <MessagesInbox key={thread ?? 0} side="student" initialThreadId={thread} />
}

export default function StudentMessagesPage() {
  return (
    <PanelLayout role="student" title="Messages">
      <Suspense fallback={<p className="py-10 text-center text-sm text-gray-500">Loading…</p>}>
        <Inner />
      </Suspense>
    </PanelLayout>
  )
}
