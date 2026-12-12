'use client'

// Admin › Messages (Session 27; Session 38 adds teacher/staff ↔ teacher/staff conversations). Only admin can open this.
//  Conversations — read every student ↔ teacher conversation, remove any message, delete a conversation,
//                  freeze / unfreeze either person.
//  Freeze        — turn messaging off for everyone / all students / all teachers, or for one user.
//                  A frozen user can still read their conversations but cannot send.
//  Teacher info  — which teacher details students see on "My Teachers" (name is always shown).

import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowLeft, Save, Search, Snowflake, Trash2 } from 'lucide-react'
import { PanelLayout } from '@/components/layout'
import { Button, Card, CardContent } from '@/components/ui'
import { useAuth } from '@/contexts/AuthContext'
import { api } from '@/lib/api'
import { ChatView, fmtWhen } from '@/components/messaging/Chat'

interface AdminThread {
  id: number
  subject: string | null
  type?: 'st' | 'staff'
  student: { user_id: number; name: string; student_id: string | null; class: string | null; frozen: boolean }
  teacher: { user_id: number; name: string; frozen: boolean }
  last_message_at: string | null
  last_preview: string | null
  total: number
  removed: number
  created_at: string
}
interface FrozenUser { user_id: number; name: string; email: string | null; roles: string[]; reason: string | null; created_at: string; frozen_by: string | null }
interface Person { user_id: number; name: string; email: string | null; code: string | null; class: string | null; roll: string | null; frozen: boolean }
interface Freeze { all: boolean; students: boolean; teachers: boolean }

type Limits = { teacher: { image: number; video: number }; student: { image: number; video: number } }

type Tab = 'conversations' | 'freeze' | 'fields' | 'limits'

export default function AdminMessagesPage() {
  const [tab, setTab] = useState<Tab>('conversations')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  // stable identities: child tabs list these in effect dependencies
  const say = useCallback((ok: boolean, text: string) => setMsg({ ok, text }), [])
  const fail = useCallback((e: unknown, fallback: string) => setMsg({ ok: false, text: e instanceof Error ? e.message : fallback }), [])

  return (
    <PanelLayout role="admin" title="Messages">
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2">
          {([['conversations', 'Conversations'], ['freeze', 'Freeze messaging'], ['fields', 'Teacher info for students'], ['limits', 'File size limits']] as const).map(([k, label]) => (
            <button key={k} type="button" onClick={() => { setTab(k); setMsg(null) }}
              className={`rounded-lg px-4 py-2 text-sm font-medium ${tab === k ? 'bg-blue-600 text-white' : 'bg-white text-gray-700 ring-1 ring-gray-200 hover:bg-gray-50'}`}>
              {label}
            </button>
          ))}
        </div>
        {msg && <p role="status" className={`rounded-lg px-3 py-2 text-sm ${msg.ok ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-700'}`}>{msg.text}</p>}
        {tab === 'conversations' && <ConversationsTab say={say} fail={fail} />}
        {tab === 'freeze' && <FreezeTab say={say} fail={fail} />}
        {tab === 'fields' && <FieldsTab say={say} fail={fail} />}
        {tab === 'limits' && <LimitsTab say={say} fail={fail} />}
      </div>
    </PanelLayout>
  )
}

type Say = (ok: boolean, text: string) => void
type Fail = (e: unknown, fallback: string) => void

// ------------------------------------------------------------------ file size limits

function LimitsTab({ say, fail }: { say: Say; fail: Fail }) {
  const [limits, setLimits] = useState<Limits | null>(null)
  const [serverMax, setServerMax] = useState(0)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    api.get<{ data: { limits: Limits; server_max_mb: number } }>('/admin/messages/settings')
      .then((r) => { setLimits(r.data.limits); setServerMax(Number(r.data.server_max_mb) || 0) })
      .catch((e: unknown) => fail(e, 'Could not load settings'))
  }, [fail])

  const save = async () => {
    if (!limits) return
    setSaving(true)
    try {
      const r = await api.put<{ data: { limits: Limits; server_max_mb: number } }>('/admin/messages/settings', { limits })
      setLimits(r.data.limits)
      say(true, 'File size limits saved')
    } catch (e) { fail(e, 'Could not save') } finally { setSaving(false) }
  }

  if (!limits) return <p className="text-sm text-gray-500">Loading…</p>

  const field = (side: keyof Limits, kind: 'image' | 'video', label: string, max: number) => {
    const v = limits[side][kind]
    const over = serverMax > 0 && v > serverMax
    return (
      <label className="block">
        <span className="mb-1 block text-sm font-medium text-gray-700">{label}</span>
        <div className="flex items-center gap-2">
          <input type="number" min={0.5} max={max} step={0.5} value={v}
            onChange={(e) => setLimits({ ...limits, [side]: { ...limits[side], [kind]: Number(e.target.value) } })}
            className="h-10 w-28 rounded-lg border border-gray-300 px-3 text-sm" />
          <span className="text-sm text-gray-500">MB</span>
        </div>
        {over && <span className="mt-1 block text-xs text-amber-700">Above the server limit ({serverMax} MB) — files bigger than {serverMax} MB will still be refused.</span>}
      </label>
    )
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardContent className="space-y-4 pt-6">
            <h3 className="font-semibold text-gray-900">Teachers / staff send</h3>
            {field('teacher', 'image', 'Maximum photo size', 100)}
            {field('teacher', 'video', 'Maximum video size', 2048)}
          </CardContent>
        </Card>
        <Card>
          <CardContent className="space-y-4 pt-6">
            <h3 className="font-semibold text-gray-900">Students send</h3>
            {field('student', 'image', 'Maximum photo size', 100)}
            {field('student', 'video', 'Maximum video size', 2048)}
          </CardContent>
        </Card>
      </div>
      <p className="text-xs text-gray-500">
        Photos are compressed on the phone before sending, so most photos are well under 2 MB. Voice messages keep their 10 MB limit.
        {serverMax > 0 && <> The web server itself accepts at most <b>{serverMax} MB</b> per upload (cPanel → PHP settings <code>upload_max_filesize</code> / <code>post_max_size</code>).</>}
      </p>
      <Button onClick={() => void save()} disabled={saving}><Save className="mr-2 h-4 w-4" /> {saving ? 'Saving…' : 'Save limits'}</Button>
    </div>
  )
}

// ------------------------------------------------------------------ conversations

function ConversationsTab({ say, fail }: { say: Say; fail: Fail }) {
  const { user } = useAuth()
  const [threads, setThreads] = useState<AdminThread[]>([])
  const [loaded, setLoaded] = useState(false)
  const [q, setQ] = useState('')
  const [active, setActive] = useState<number | null>(null)
  const [kind, setKind] = useState<'' | 'st' | 'staff'>('')

  const load = useCallback(() => {
    api.get<{ data: AdminThread[] }>(`/admin/messages/threads${kind ? `?type=${kind}` : ''}`)
      .then((r) => setThreads(r.data))
      .catch((e: unknown) => fail(e, 'Could not load conversations'))
      .finally(() => setLoaded(true))
  }, [fail, kind])
  useEffect(() => { load() }, [load])

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase()
    if (!s) return threads
    return threads.filter((t) => [t.student.name, t.student.student_id, t.student.class, t.teacher.name, t.subject].some((x) => (x || '').toLowerCase().includes(s)))
  }, [threads, q])
  const current = threads.find((t) => t.id === active) || null

  const toggleFreeze = async (userId: number, name: string, frozen: boolean) => {
    try {
      if (frozen) {
        await api.delete(`/admin/messages/freezes/${userId}`)
        say(true, `Messaging unfrozen for ${name}`)
      } else {
        const reason = prompt(`Freeze messaging for ${name}? They can still read but cannot send.\nReason (optional, shown to them):`)
        if (reason === null) return
        await api.post('/admin/messages/freezes', { user_id: userId, reason })
        say(true, `Messaging frozen for ${name}`)
      }
      load()
    } catch (e) { fail(e, 'Could not change the freeze') }
  }

  const deleteThread = async (t: AdminThread) => {
    if (!confirm(`Delete the whole conversation between ${t.student.name} and ${t.teacher.name}? All messages and files are removed for good.`)) return
    try {
      await api.delete(`/admin/messages/threads/${t.id}`)
      say(true, 'Conversation deleted')
      setActive(null)
      load()
    } catch (e) { fail(e, 'Could not delete') }
  }

  return (
    <div className="flex h-[calc(100dvh-14rem)] min-h-[460px] overflow-hidden rounded-xl border border-gray-200 bg-white">
      <div className={`${active ? 'hidden lg:flex' : 'flex'} w-full flex-col border-r border-gray-200 lg:w-96 lg:shrink-0`}>
        <div className="border-b border-gray-200 p-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search student, teacher, ID, subject…"
              className="h-10 w-full rounded-lg border border-gray-300 pl-9 pr-3 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500" />
          </div>
          <div className="mt-1.5 flex items-center justify-between gap-2 px-1">
            <p className="text-xs text-gray-500">{shown.length} of {threads.length} conversation(s)</p>
            <select aria-label="Conversation type" value={kind} onChange={(e) => { setKind(e.target.value as '' | 'st' | 'staff'); setActive(null) }}
              className="rounded-md border border-gray-300 bg-white px-2 py-1 text-xs">
              <option value="">All conversations</option>
              <option value="st">Student ↔ Teacher</option>
              <option value="staff">Teacher / Staff ↔ Teacher / Staff</option>
            </select>
          </div>
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto">
          {!loaded && <li className="p-6 text-center text-sm text-gray-500">Loading…</li>}
          {loaded && shown.length === 0 && <li className="p-6 text-center text-sm text-gray-500">{threads.length ? 'No conversation matches.' : 'No conversations yet.'}</li>}
          {shown.map((t) => (
            <li key={t.id}>
              <button type="button" onClick={() => setActive(t.id)}
                className={`w-full border-b border-gray-100 px-3 py-2.5 text-left hover:bg-gray-50 ${active === t.id ? 'bg-blue-50' : ''}`}>
                <div className="flex items-baseline justify-between gap-2">
                  <p className="truncate text-sm font-medium text-gray-900">
                    {t.student.name} {t.student.frozen && <Snowflake className="inline h-3.5 w-3.5 text-sky-600" />}
                    <span className="text-gray-400"> ↔ </span>
                    {t.teacher.name} {t.teacher.frozen && <Snowflake className="inline h-3.5 w-3.5 text-sky-600" />}
                  </p>
                  <span className="shrink-0 text-[11px] text-gray-400">{fmtWhen(t.last_message_at || t.created_at)}</span>
                </div>
                <p className="truncate text-[11px] text-gray-500">{t.type === 'staff' ? 'Teacher / staff conversation' : [t.student.student_id, t.student.class, t.subject].filter(Boolean).join(' · ')}</p>
                <div className="flex items-center justify-between gap-2">
                  <p className="truncate text-xs text-gray-500">{t.last_preview || '—'}</p>
                  <span className="shrink-0 text-[11px] text-gray-400">{t.total} msg{t.removed ? ` · ${t.removed} removed` : ''}</span>
                </div>
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className={`${active ? 'flex' : 'hidden lg:flex'} min-w-0 flex-1 flex-col`}>
        {active && current && user ? (
          <ChatView
            key={active}
            threadId={active}
            myUserId={Number(user.id)}
            mode="admin"
            onActivity={load}
            header={({ title, subtitle }) => (
              <div className="flex w-full flex-wrap items-center gap-2">
                <button type="button" onClick={() => setActive(null)} aria-label="Back" className="rounded-full p-2 text-gray-600 hover:bg-gray-100 lg:hidden"><ArrowLeft className="h-5 w-5" /></button>
                <div className="min-w-[10rem] flex-1">
                  <p className="truncate font-semibold text-gray-900">{title}</p>
                  {subtitle && <p className="truncate text-xs text-gray-500">{subtitle}</p>}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" onClick={() => void toggleFreeze(current.student.user_id, current.student.name, current.student.frozen)}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium ${current.student.frozen ? 'bg-sky-100 text-sky-800' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>
                    <Snowflake className="h-3.5 w-3.5" /> {current.type === 'staff' ? `${current.student.frozen ? 'Unfreeze' : 'Freeze'} ${current.student.name}` : current.student.frozen ? 'Unfreeze student' : 'Freeze student'}
                  </button>
                  <button type="button" onClick={() => void toggleFreeze(current.teacher.user_id, current.teacher.name, current.teacher.frozen)}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium ${current.teacher.frozen ? 'bg-sky-100 text-sky-800' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>
                    <Snowflake className="h-3.5 w-3.5" /> {current.type === 'staff' ? `${current.teacher.frozen ? 'Unfreeze' : 'Freeze'} ${current.teacher.name}` : current.teacher.frozen ? 'Unfreeze teacher' : 'Freeze teacher'}
                  </button>
                  <button type="button" onClick={() => void deleteThread(current)}
                    className="inline-flex items-center gap-1 rounded-lg bg-red-50 px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100">
                    <Trash2 className="h-3.5 w-3.5" /> Delete conversation
                  </button>
                </div>
              </div>
            )}
          />
        ) : (
          <div className="flex flex-1 items-center justify-center p-6 text-center text-sm text-gray-500">
            Choose a conversation to read it. Use the bin icon next to a message&apos;s time to remove that message.
          </div>
        )}
      </div>
    </div>
  )
}

// ------------------------------------------------------------------ freeze

function FreezeTab({ say, fail }: { say: Say; fail: Fail }) {
  const [freeze, setFreeze] = useState<Freeze>({ all: false, students: false, teachers: false })
  const [frozen, setFrozen] = useState<FrozenUser[]>([])
  const [role, setRole] = useState<'student' | 'teacher'>('student')
  const [q, setQ] = useState('')
  const [people, setPeople] = useState<Person[]>([])
  const [searching, setSearching] = useState(false)

  const loadFrozen = useCallback(() => {
    api.get<{ data: FrozenUser[] }>('/admin/messages/freezes').then((r) => setFrozen(r.data)).catch((e: unknown) => fail(e, 'Could not load frozen users'))
  }, [fail])
  useEffect(() => {
    api.get<{ data: { freeze: Freeze } }>('/admin/messages/settings').then((r) => setFreeze(r.data.freeze)).catch((e: unknown) => fail(e, 'Could not load settings'))
    loadFrozen()
  }, [loadFrozen, fail])

  const search = async () => {
    setSearching(true)
    try {
      const r = await api.get<{ data: Person[] }>(`/admin/messages/people?role=${role}&q=${encodeURIComponent(q.trim())}`)
      setPeople(r.data)
    } catch (e) { fail(e, 'Search failed') } finally { setSearching(false) }
  }

  const saveGlobal = async () => {
    try {
      const r = await api.put<{ data: { freeze: Freeze } }>('/admin/messages/settings', { freeze })
      setFreeze(r.data.freeze)
      say(true, 'Freeze switches saved')
    } catch (e) { fail(e, 'Could not save') }
  }

  const freezeUser = async (p: { user_id: number; name: string }) => {
    const reason = prompt(`Freeze messaging for ${p.name}? They can still read but cannot send.\nReason (optional, shown to them):`)
    if (reason === null) return
    try {
      await api.post('/admin/messages/freezes', { user_id: p.user_id, reason })
      say(true, `Messaging frozen for ${p.name}`)
      loadFrozen()
      setPeople((prev) => prev.map((x) => (x.user_id === p.user_id ? { ...x, frozen: true } : x)))
    } catch (e) { fail(e, 'Could not freeze') }
  }
  const unfreezeUser = async (p: { user_id: number; name: string }) => {
    try {
      await api.delete(`/admin/messages/freezes/${p.user_id}`)
      say(true, `Messaging unfrozen for ${p.name}`)
      loadFrozen()
      setPeople((prev) => prev.map((x) => (x.user_id === p.user_id ? { ...x, frozen: false } : x)))
    } catch (e) { fail(e, 'Could not unfreeze') }
  }

  const sw = (key: keyof Freeze, label: string, hint: string) => (
    <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-gray-200 p-3 hover:bg-gray-50">
      <input type="checkbox" checked={freeze[key]} onChange={(e) => setFreeze({ ...freeze, [key]: e.target.checked })} className="mt-0.5 h-4 w-4" />
      <span><span className="block text-sm font-medium text-gray-900">{label}</span><span className="text-xs text-gray-500">{hint}</span></span>
    </label>
  )

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardContent className="space-y-3 pt-6">
          <h3 className="font-semibold text-gray-900">Freeze for everyone / a whole group</h3>
          {sw('all', 'Freeze ALL messaging', 'No student or teacher can send. Everyone can still read.')}
          {sw('students', 'Freeze all students', 'Students cannot send; teachers can still reply.')}
          {sw('teachers', 'Freeze all teachers', 'Teachers cannot reply; students can still send.')}
          <Button onClick={() => void saveGlobal()}><Save className="mr-2 h-4 w-4" /> Save switches</Button>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-3 pt-6">
          <h3 className="font-semibold text-gray-900">Freeze a specific user</h3>
          <div className="flex flex-wrap gap-2">
            <select value={role} onChange={(e) => { setRole(e.target.value as 'student' | 'teacher'); setPeople([]) }}
              className="h-10 rounded-lg border border-gray-300 bg-white px-2 text-sm">
              <option value="student">Students</option><option value="teacher">Teachers</option>
            </select>
            <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void search() }}
              placeholder={role === 'student' ? 'Name, student ID or roll' : 'Name, email or mobile'}
              className="h-10 min-w-0 flex-1 rounded-lg border border-gray-300 px-3 text-sm" />
            <Button onClick={() => void search()} disabled={searching}><Search className="mr-1 h-4 w-4" /> {searching ? 'Searching…' : 'Search'}</Button>
          </div>
          {people.length > 0 && (
            <ul className="max-h-72 divide-y divide-gray-100 overflow-y-auto rounded-lg border border-gray-200">
              {people.map((p) => (
                <li key={p.user_id} className="flex items-center justify-between gap-2 px-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-gray-900">{p.name}</p>
                    <p className="truncate text-xs text-gray-500">{[p.code, p.class, p.roll ? `Roll ${p.roll}` : '', p.email].filter(Boolean).join(' · ')}</p>
                  </div>
                  {p.frozen
                    ? <button type="button" onClick={() => void unfreezeUser(p)} className="shrink-0 rounded-lg bg-sky-100 px-3 py-1.5 text-xs font-medium text-sky-800">Unfreeze</button>
                    : <button type="button" onClick={() => void freezeUser(p)} className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-gray-100 px-3 py-1.5 text-xs font-medium text-gray-800 hover:bg-gray-200"><Snowflake className="h-3.5 w-3.5" /> Freeze</button>}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card className="lg:col-span-2">
        <CardContent className="space-y-3 pt-6">
          <h3 className="font-semibold text-gray-900">Frozen users ({frozen.length})</h3>
          {frozen.length === 0 ? <p className="text-sm text-gray-500">Nobody is frozen.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-gray-200 text-xs uppercase text-gray-500">
                  <tr><th className="py-2 pr-3">User</th><th className="py-2 pr-3">Role</th><th className="py-2 pr-3">Reason</th><th className="py-2 pr-3">Since</th><th className="py-2 pr-3">By</th><th /></tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {frozen.map((f) => (
                    <tr key={f.user_id}>
                      <td className="py-2 pr-3 font-medium text-gray-900">{f.name}<span className="block text-xs font-normal text-gray-500">{f.email}</span></td>
                      <td className="py-2 pr-3 text-gray-600">{f.roles.filter((r) => r === 'student' || r === 'teacher').join(', ') || f.roles.join(', ')}</td>
                      <td className="py-2 pr-3 text-gray-600">{f.reason || '—'}</td>
                      <td className="py-2 pr-3 text-gray-600">{fmtWhen(f.created_at)}</td>
                      <td className="py-2 pr-3 text-gray-600">{f.frozen_by || '—'}</td>
                      <td className="py-2 text-right"><button type="button" onClick={() => void unfreezeUser(f)} className="rounded-lg bg-sky-100 px-3 py-1.5 text-xs font-medium text-sky-800">Unfreeze</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

// ------------------------------------------------------------------ teacher info fields

function FieldsTab({ say, fail }: { say: Say; fail: Fail }) {
  const [avail, setAvail] = useState<{ key: string; label: string }[]>([])
  const [picked, setPicked] = useState<string[]>([])
  useEffect(() => {
    api.get<{ data: { available_fields: { key: string; label: string }[]; teacher_fields: string[] } }>('/admin/messages/settings')
      .then((r) => { setAvail(r.data.available_fields); setPicked(r.data.teacher_fields) })
      .catch((e: unknown) => fail(e, 'Could not load settings'))
  }, [fail])
  const save = async () => {
    try {
      const r = await api.put<{ data: { teacher_fields: string[] } }>('/admin/messages/settings', { teacher_fields: picked })
      setPicked(r.data.teacher_fields)
      say(true, 'Saved — students now see these teacher details')
    } catch (e) { fail(e, 'Could not save') }
  }
  return (
    <Card>
      <CardContent className="space-y-4 pt-6">
        <div>
          <h3 className="font-semibold text-gray-900">Teacher details students can see</h3>
          <p className="mt-1 text-sm text-gray-500">
            Shown to a student on <b>My Teachers</b> for the teachers of his subjects. The teacher&apos;s <b>name</b> and the
            subject(s) they teach the student are always shown.
          </p>
        </div>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {avail.map((f) => (
            <label key={f.key} className="flex cursor-pointer items-center gap-3 rounded-lg border border-gray-200 px-3 py-2.5 hover:bg-gray-50">
              <input type="checkbox" className="h-4 w-4" checked={picked.includes(f.key)}
                onChange={(e) => setPicked((prev) => (e.target.checked ? [...prev, f.key] : prev.filter((k) => k !== f.key)))} />
              <span className="text-sm text-gray-800">{f.label}</span>
            </label>
          ))}
        </div>
        <Button onClick={() => void save()}><Save className="mr-2 h-4 w-4" /> Save</Button>
      </CardContent>
    </Card>
  )
}
