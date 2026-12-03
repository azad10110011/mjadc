'use client'

// Teacher › Messages (Session 27): students of the teacher's subjects who wrote to them. The teacher replies
// with text, a photo, a video or a voice message. ?thread=<id> opens one directly.

import { Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import { PanelLayout } from '@/components/layout'
import { MessagesInbox } from '@/components/messaging/Inbox'

function Inner() {
  const params = useSearchParams()
  const thread = Number(params.get('thread')) || null
  return <MessagesInbox key={thread ?? 0} side="teacher" initialThreadId={thread} />
}

export default function TeacherMessagesPage() {
  return (
    <PanelLayout role="teacher" title="Student Messages">
      <Suspense fallback={<p className="py-10 text-center text-sm text-gray-500">Loading…</p>}>
        <Inner />
      </Suspense>
    </PanelLayout>
  )
}
