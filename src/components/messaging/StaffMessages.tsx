'use client'

// Staff Messages (Session 38): teachers and staff message each other — one person (private chat),
// the ticked people, everyone shown, or all teachers & staff at once. A message to many lands in each
// person's own private conversation with the sender. Used by the teacher, staff, principal,
// administration and exam-controller panels. ?thread=<id> opens a conversation directly.

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { Ban, CheckCircle2, MessageCircle, Search, Send, Users } from 'lucide-react'
import { PanelLayout, type PanelRole } from '@/components/layout/PanelLayout'
import { Button, Card, CardContent } from '@/components/ui'
import { api, UPLOAD_BASE } from '@/lib/api'
import { MessagesInbox } from './Inbox'
import { Composer, uploadWithProgress, type SendFn, CloseButton } from './Chat'

interface Person {
  user_id: number
  name: string
  kind: 'teacher' | 'staff'
  designation: string | null
  subject: string | null
  photo_path: string | null
  thread_id: number | null
  unread: number
}
interface Payload { people: Person[]; frozen: boolean; reason: string | null }

type Target = { all: true; count: number } | { all: false; people: Person[] }

const selectCls = 'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500'

function Inner() {
  const params = useSearchParams()
  const initial = Number(params.get('thread')) || null
  const [tab, setTab] = useState<'chats' | 'people'>(initial ? 'chats' : 'people')
  const [thread, setThread] = useState<number | null>(initial)
  const [data, setData] = useState<Payload | null>(null)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [kind, setKind] = useState<'' | 'teacher' | 'staff'>('')
  const [picked, setPicked] = useState<Set<number>>(new Set())
  const [compose, setCompose] = useState<Target | null>(null)
  const [opening, setOpening] = useState<number | null>(null)

  const load = useCallback(() => {
    api.get<{ data: Payload }>('/messages/colleagues')
      .then((r) => { setData(r.data); setError('') })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Could not load teachers and staff'))
  }, [])
  useEffect(() => { load() }, [load])

  const people = useMemo(() => data?.people || [], [data])
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase()
    return people.filter((p) => (!kind || p.kind === kind)
      && (!t || [p.name, p.designation, p.subject].some((x) => (x || '').toLowerCase().includes(t))))
  }, [people, q, kind])
  const allPicked = shown.length > 0 && shown.every((p) => picked.has(p.user_id))
  const pickedList = people.filter((p) => picked.has(p.user_id))
  const toggle = (id: number) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const toggleAll = () => setPicked((s) => {
    const n = new Set(s)
    if (allPicked) shown.forEach((p) => n.delete(p.user_id)); else shown.forEach((p) => n.add(p.user_id))
    return n
  })

  const openChat = async (p: Person) => {
    if (p.thread_id) { setThread(p.thread_id); setTab('chats'); return }
    setOpening(p.user_id)
    try {
      const r = await api.post<{ data: { id: number } }>('/messages/staff-threads', { user_id: p.user_id })
      setThread(r.data.id); setTab('chats')
    } catch (e) { alert(e instanceof Error ? e.message : 'Could not open the conversation') } finally { setOpening(null) }
  }

  const frozen = !!data?.frozen
  const unreadTotal = people.reduce((n, p) => n + p.unread, 0)
  const tabCls = (on: boolean) => `inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-medium ${on ? 'bg-blue-600 text-white' : 'bg-white text-gray-700 ring-1 ring-gray-200 hover:bg-gray-50'}`

  return (
    <div className="mx-auto max-w-6xl space-y-3">
      <div className="flex flex-wrap gap-2">
        <button type="button" className={tabCls(tab === 'people')} onClick={() => { setTab('people'); load() }}>
          <Users className="h-4 w-4" /> Teachers &amp; Staff
        </button>
        <button type="button" className={tabCls(tab === 'chats')} onClick={() => setTab('chats')}>
          <MessageCircle className="h-4 w-4" /> Conversations
          {unreadTotal > 0 && <span className="rounded-full bg-red-600 px-1.5 text-[11px] font-bold text-white">{unreadTotal}</span>}
        </button>
      </div>

      {tab === 'chats' ? (
        <MessagesInbox key={thread ?? 0} side="teacher" type="staff" initialThreadId={thread} />
      ) : (
        <>
          {error && <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
          {frozen && <p className="flex items-center gap-2 rounded-lg bg-amber-50 px-4 py-2.5 text-sm text-amber-900"><Ban className="h-4 w-4 shrink-0" /> {data?.reason}</p>}
          <Card>
            <CardContent className="space-y-3 pt-6">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label htmlFor="sm-q" className="mb-1 block text-sm font-medium text-gray-700">Search</label>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                    <input id="sm-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, designation or subject"
                      className="w-full rounded-lg border border-gray-300 py-2 pl-9 pr-3 text-sm" />
                  </div>
                </div>
                <div>
                  <label htmlFor="sm-kind" className="mb-1 block text-sm font-medium text-gray-700">Show</label>
                  <select id="sm-kind" className={selectCls} value={kind} onChange={(e) => setKind(e.target.value as '' | 'teacher' | 'staff')}>
                    <option value="">Teachers and staff</option>
                    <option value="teacher">Teachers only</option>
                    <option value="staff">Staff only</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-gray-900">
                  <Users className="h-4 w-4 text-blue-600" /> {data ? `${shown.length} ${shown.length === 1 ? 'person' : 'people'}` : 'Loading…'}
                </span>
                {picked.size > 0 && <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-semibold text-blue-800">{picked.size} selected</span>}
                <span className="flex-1" />
                <Button variant="secondary" size="sm" disabled={frozen || !picked.size} onClick={() => setCompose({ all: false, people: pickedList })}>
                  <Send className="mr-1 h-4 w-4" /> Message selected{picked.size ? ` (${picked.size})` : ''}
                </Button>
                {(q.trim() || kind) && (
                  <Button variant="outline" size="sm" disabled={frozen || !shown.length} onClick={() => setCompose({ all: false, people: shown })}>
                    <Send className="mr-1 h-4 w-4" /> Message all shown ({shown.length})
                  </Button>
                )}
                <Button size="sm" disabled={frozen || !people.length} onClick={() => setCompose({ all: true, count: people.length })}>
                  <Send className="mr-1 h-4 w-4" /> Message everyone ({people.length})
                </Button>
              </div>

              <div className="overflow-x-auto rounded-lg border border-gray-200">
                <table className="w-full text-sm">
                  <thead className="bg-gray-50 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                    <tr>
                      <th className="w-10 px-3 py-2.5">
                        <input type="checkbox" aria-label="Select all shown" checked={allPicked} onChange={toggleAll} disabled={!shown.length} className="h-4 w-4" />
                      </th>
                      <th className="px-3 py-2.5">Name</th>
                      <th className="hidden px-3 py-2.5 sm:table-cell">Designation</th>
                      <th className="hidden px-3 py-2.5 md:table-cell">Subject</th>
                      <th className="px-3 py-2.5 text-right">Message</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {shown.map((p) => (
                      <tr key={p.user_id} className={picked.has(p.user_id) ? 'bg-blue-50/60' : 'hover:bg-gray-50'}>
                        <td className="px-3 py-2">
                          <input type="checkbox" aria-label={`Select ${p.name}`} checked={picked.has(p.user_id)} onChange={() => toggle(p.user_id)} className="h-4 w-4" />
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex items-center gap-2.5">
                            {p.photo_path
                              ? <img src={`${UPLOAD_BASE}/${p.photo_path}`} alt="" loading="lazy" className="h-9 w-9 shrink-0 rounded-full object-cover" />
                              : <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gray-200 text-xs font-semibold text-gray-600">{p.name.trim().charAt(0)}</span>}
                            <div className="min-w-0">
                              <p className="truncate font-medium text-gray-900">{p.name}</p>
                              <p className="text-xs text-gray-500">{p.kind === 'teacher' ? 'Teacher' : 'Staff'}<span className="sm:hidden">{p.designation ? ` · ${p.designation}` : ''}</span></p>
                            </div>
                          </div>
                        </td>
                        <td className="hidden px-3 py-2 text-gray-700 sm:table-cell">{p.designation || '-'}</td>
                        <td className="hidden px-3 py-2 text-xs text-gray-600 md:table-cell">{p.subject || '-'}</td>
                        <td className="px-3 py-2 text-right">
                          <button type="button" onClick={() => void openChat(p)} disabled={opening === p.user_id}
                            className="relative inline-flex items-center gap-1 rounded-full border border-blue-200 bg-white px-3 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50 disabled:opacity-50">
                            <MessageCircle className="h-3.5 w-3.5" /> {opening === p.user_id ? 'Opening…' : 'Chat'}
                            {p.unread > 0 && <span className="absolute -right-1.5 -top-1.5 rounded-full bg-red-600 px-1.5 text-[10px] font-bold text-white">{p.unread}</span>}
                          </button>
                        </td>
                      </tr>
                    ))}
                    {data && shown.length === 0 && (
                      <tr><td colSpan={5} className="px-3 py-8 text-center text-gray-500">{people.length ? 'Nobody matches.' : 'No other teachers or staff have an active login.'}</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </>
      )}

      {compose && <GroupMessage to={compose} onClose={(sent) => { setCompose(null); if (sent) { setPicked(new Set()); load() } }} />}
    </div>
  )
}

/** Send one message (text / photo / video / voice) to the chosen people, or to all teachers & staff. */
function GroupMessage({ to, onClose }: { to: Target; onClose: (sent: boolean) => void }) {
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState('')
  const [log, setLog] = useState<string[]>([])

  const onSend: SendFn = async (fd, label) => {
    if (to.all) fd.append('all', '1'); else fd.append('user_ids', to.people.map((p) => p.user_id).join(','))
    setBusy(true); setProgress(label)
    try {
      const r = await uploadWithProgress<{ data: { sent: number; skipped: number } }>('/messages/staff-broadcast', fd,
        (pct) => setProgress(pct < 100 ? `${label}… ${pct}%` : `${label}…`))
      const kind = String(fd.get('kind') || 'text')
      const what = kind === 'text' ? 'Message' : kind === 'image' ? 'Photo' : kind === 'video' ? 'Video' : 'Voice message'
      setLog((l) => [...l, `${what} sent to ${r.data.sent} ${r.data.sent === 1 ? 'person' : 'people'}${r.data.skipped ? ` (${r.data.skipped} skipped)` : ''}`])
    } finally { setBusy(false); setProgress('') }
  }

  const count = to.all ? to.count : to.people.length
  const names = to.all ? 'All teachers and staff'
    : to.people.slice(0, 6).map((p) => p.name.trim()).join(', ') + (to.people.length > 6 ? ` +${to.people.length - 6} more` : '')
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center" role="dialog" aria-modal="true" aria-label="Message teachers and staff">
      <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl bg-white shadow-xl sm:rounded-2xl">
        <div className="flex items-start gap-2 border-b border-gray-200 px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-gray-900">Message {to.all ? 'everyone' : `${count} ${count === 1 ? 'person' : 'people'}`}</p>
            <p className="line-clamp-2 text-xs text-gray-500">To: {names}</p>
          </div>
          <CloseButton onClick={() => onClose(log.length > 0)} />
        </div>
        <div className="min-h-[80px] flex-1 space-y-2 overflow-y-auto bg-gray-50 px-4 py-3 text-sm">
          {log.length === 0
            ? <p className="text-gray-500">Each person gets this message in their own private conversation with you, and can reply to you privately. You can send text, a photo, a video or a voice message.</p>
            : log.map((l, i) => <p key={i} className="flex items-center gap-2 rounded-lg bg-green-50 px-3 py-2 text-green-800"><CheckCircle2 className="h-4 w-4 shrink-0" /> {l}</p>)}
        </div>
        <Composer onSend={onSend} busy={busy} progress={progress} />
      </div>
    </div>
  )
}

export function StaffMessagesPage({ role }: { role: PanelRole }) {
  return (
    <PanelLayout role={role} title="Staff Messages">
      <Suspense fallback={<p className="py-10 text-center text-sm text-gray-500">Loading…</p>}>
        <Inner />
      </Suspense>
    </PanelLayout>
  )
}
