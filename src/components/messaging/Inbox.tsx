'use client'

// Messages inbox for students and teachers (Session 27): conversation list + the open conversation.
// Phones show one pane at a time (list ↔ chat); wide screens show both side by side.

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Ban, MessageCircle, Search } from 'lucide-react'
import { api } from '@/lib/api'
import { useAuth } from '@/contexts/AuthContext'
import { ChatView, fmtWhen } from './Chat'

interface ThreadRow {
  id: number
  my_side: 'student' | 'teacher'
  subject: string | null
  other_name: string
  student: { name: string; student_id: string | null; class: string | null; roll: string | null; group: string | null }
  last_message_at: string | null
  last_preview: string | null
  unread: number
}

export function MessagesInbox({ side, initialThreadId, type = 'st' }: { side: 'student' | 'teacher'; initialThreadId?: number | null; type?: 'st' | 'staff' }) {
  const staff = type === 'staff'
  const { user } = useAuth()
  const [threads, setThreads] = useState<ThreadRow[]>([])
  const [loaded, setLoaded] = useState(false)
  const [active, setActive] = useState<number | null>(initialThreadId ?? null)
  const [q, setQ] = useState('')
  const [status, setStatus] = useState<{ frozen: boolean; reason: string | null } | null>(null)

  const loadThreads = useCallback(() => {
    api.get<{ data: ThreadRow[] }>(staff ? '/messages/threads?type=staff' : '/messages/threads')
      .then((r) => { setThreads(r.data); setLoaded(true) })
      .catch(() => setLoaded(true))
  }, [staff])

  useEffect(() => {
    loadThreads()
    api.get<{ data: { frozen: boolean; reason: string | null } }>('/messages/status').then((r) => setStatus(r.data)).catch(() => {})
    const t = window.setInterval(() => { if (!document.hidden) loadThreads() }, 30000)
    return () => window.clearInterval(t)
  }, [loadThreads])

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase()
    if (!s) return threads
    return threads.filter((t) => [t.other_name, t.subject, t.student.student_id, t.student.class].some((x) => (x || '').toLowerCase().includes(s)))
  }, [threads, q])

  const sub = (t: ThreadRow) => staff ? t.subject || '' : side === 'teacher'
    ? [t.student.class, t.student.roll ? `Roll ${t.student.roll}` : '', t.student.student_id, t.subject].filter(Boolean).join(' · ')
    : t.subject || ''

  return (
    <div className="space-y-3">
      {status?.frozen && (
        <p className="flex items-center gap-2 rounded-lg bg-amber-50 px-4 py-2.5 text-sm text-amber-900"><Ban className="h-4 w-4 shrink-0" /> {status.reason}</p>
      )}
      <div className="flex h-[calc(100dvh-11rem)] min-h-[420px] overflow-hidden rounded-xl border border-gray-200 bg-white">
        {/* conversation list */}
        <div className={`${active ? 'hidden md:flex' : 'flex'} w-full flex-col border-r border-gray-200 md:w-80 md:shrink-0`}>
          <div className="border-b border-gray-200 p-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={staff ? 'Search name or designation…' : side === 'teacher' ? 'Search student, class, ID…' : 'Search teacher or subject…'}
                className="h-10 w-full rounded-lg border border-gray-300 pl-9 pr-3 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500" />
            </div>
          </div>
          <ul className="min-h-0 flex-1 overflow-y-auto">
            {!loaded && <li className="p-6 text-center text-sm text-gray-500">Loading…</li>}
            {loaded && shown.length === 0 && (
              <li className="p-6 text-center text-sm text-gray-500">
                {threads.length ? 'No conversation matches.' : staff ? 'No conversations yet. Open “Teachers & Staff” to message someone.' : side === 'student'
                  ? <>No conversations yet.<br /><Link href="/p_G9n4s/teachers" className="mt-2 inline-block font-medium text-blue-700 hover:underline">Message one of your teachers →</Link></>
                  : 'No student has messaged you yet.'}
              </li>
            )}
            {shown.map((t) => (
              <li key={t.id}>
                <button type="button" onClick={() => setActive(t.id)}
                  className={`flex w-full items-start gap-3 border-b border-gray-100 px-3 py-3 text-left hover:bg-gray-50 ${active === t.id ? 'bg-blue-50' : ''}`}>
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-100 text-sm font-bold text-blue-700">
                    {(t.other_name || '?').trim().charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <p className={`truncate text-sm ${t.unread ? 'font-bold text-gray-900' : 'font-medium text-gray-800'}`}>{t.other_name}</p>
                      <span className="shrink-0 text-[11px] text-gray-400">{fmtWhen(t.last_message_at)}</span>
                    </div>
                    {sub(t) && <p className="truncate text-[11px] text-gray-500">{sub(t)}</p>}
                    <div className="flex items-center justify-between gap-2">
                      <p className={`truncate text-xs ${t.unread ? 'font-semibold text-gray-800' : 'text-gray-500'}`}>{t.last_preview || 'No messages yet'}</p>
                      {t.unread > 0 && <span className="shrink-0 rounded-full bg-blue-600 px-1.5 text-[11px] font-bold text-white">{t.unread}</span>}
                    </div>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </div>

        {/* open conversation */}
        <div className={`${active ? 'flex' : 'hidden md:flex'} min-w-0 flex-1 flex-col`}>
          {active && user ? (
            <ChatView
              key={active}
              threadId={active}
              myUserId={Number(user.id)}
              onActivity={loadThreads}
              header={({ title, subtitle }) => (
                <>
                  <button type="button" onClick={() => setActive(null)} aria-label="Back to conversations" className="rounded-full p-2 text-gray-600 hover:bg-gray-100 md:hidden">
                    <ArrowLeft className="h-5 w-5" />
                  </button>
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-gray-900">{title}</p>
                    {subtitle && <p className="truncate text-xs text-gray-500">{subtitle}</p>}
                  </div>
                </>
              )}
            />
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-sm text-gray-500">
              <MessageCircle className="h-10 w-10 text-gray-300" />
              {side === 'student' ? 'Choose a conversation, or message a teacher from “My Teachers”.' : 'Choose a conversation to read and reply.'}
            </div>
          )}
        </div>
      </div>
      <p className="text-center text-[11px] text-gray-400">Conversations are visible only to you, the {staff ? 'other person' : side === 'student' ? 'teacher' : 'student'} and the college admin.</p>
    </div>
  )
}
