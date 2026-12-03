'use client'

import { useState, useEffect, useMemo } from 'react'
import { PanelLayout } from '@/components/layout'
import { Button, Input, Textarea, Card, CardContent, DataTable } from '@/components/ui'
import { api } from '@/lib/api'

interface Audience {
  id: number
  name: string
  email: string
}

interface SentNotification {
  id: number
  title: string
  body: string
  link: string | null
  target_label: string
  recipient_count: number
  device_count: number
  read_count: number
  author?: string
  created_at: string
}

type TargetType =
  | 'all_teachers'
  | 'all_students'
  | 'all'
  | 'select_teachers'
  | 'select_students'

const TARGETS: { value: TargetType; label: string }[] = [
  { value: 'all_teachers', label: 'All Teachers' },
  { value: 'all_students', label: 'All Students' },
  { value: 'all', label: 'All Teachers & Students' },
  { value: 'select_teachers', label: 'Specific Teacher(s)' },
  { value: 'select_students', label: 'Specific Student(s)' },
]

export default function AdminNotificationsPage() {
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [link, setLink] = useState('')
  const [target, setTarget] = useState<TargetType>('all_teachers')
  const [picked, setPicked] = useState<number[]>([])
  const [audience, setAudience] = useState<Audience[]>([])
  const [search, setSearch] = useState('')
  const [sending, setSending] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [history, setHistory] = useState<SentNotification[]>([])

  const isSelect = target === 'select_teachers' || target === 'select_students'

  const fetchHistory = () => {
    api.get<{ data: SentNotification[] }>('/admin/notifications')
      .then((res) => setHistory(res.data || []))
      .catch(() => {})
  }

  useEffect(() => { fetchHistory() }, [])

  // Load the pick list when a "specific" target is chosen.
  useEffect(() => {
    if (!isSelect) return
    let active = true
    const role = target === 'select_teachers' ? 'teacher' : 'student'
    api.get<{ data: Audience[] }>(`/admin/notifications/audience?role=${role}`)
      .then((res) => { if (active) setAudience(res.data || []) })
      .catch(() => { if (active) setAudience([]) })
    return () => { active = false }
  }, [target, isSelect])

  // Switching target resets the current selection + search (handled here, not in the effect).
  const changeTarget = (t: TargetType) => {
    setTarget(t)
    setPicked([])
    setSearch('')
    setAudience([])
  }

  const filteredAudience = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return audience
    return audience.filter((a) =>
      a.name.toLowerCase().includes(q) || (a.email || '').toLowerCase().includes(q))
  }, [audience, search])

  const togglePick = (id: number) => {
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))
  }

  const resetForm = () => {
    setTitle(''); setBody(''); setLink(''); setPicked([])
  }

  const send = async () => {
    setMsg(null)
    if (!title.trim()) { setMsg({ ok: false, text: 'Please enter a title.' }); return }
    if (!body.trim()) { setMsg({ ok: false, text: 'Please enter a message.' }); return }
    if (isSelect && picked.length === 0) {
      setMsg({ ok: false, text: 'Please select at least one recipient.' }); return
    }
    if (!confirm('Send this notification now? It will be delivered immediately.')) return
    setSending(true)
    try {
      const res = await api.post<{ message: string; data: { recipient_count: number; device_count: number } }>(
        '/admin/notifications',
        {
          title: title.trim(),
          body: body.trim(),
          link: link.trim() || undefined,
          target_type: target,
          user_ids: isSelect ? picked : undefined,
        }
      )
      setMsg({ ok: true, text: res.message || 'Sent.' })
      resetForm()
      fetchHistory()
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Failed to send.' })
    } finally {
      setSending(false)
    }
  }

  const columns = [
    { key: 'created_at', label: 'Sent' },
    { key: 'title', label: 'Title' },
    { key: 'target_label', label: 'Audience' },
    { key: 'delivery', label: 'Delivery' },
    { key: 'author', label: 'By' },
  ]

  const rows = history.map((n) => ({
    id: n.id,
    created_at: new Date(n.created_at).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' }),
    title: (
      <div>
        <div className="font-medium text-gray-900">{n.title}</div>
        <div className="max-w-md truncate text-xs text-gray-500">{n.body}</div>
        {n.link && <a href={n.link} target="_blank" rel="noreferrer" className="text-xs text-blue-600 underline">{n.link}</a>}
      </div>
    ),
    target_label: n.target_label,
    delivery: (
      <div className="text-xs text-gray-600">
        <div>{n.recipient_count} recipient(s)</div>
        <div>{n.read_count}/{n.recipient_count} read</div>
        <div>{n.device_count} device push</div>
      </div>
    ),
    author: n.author || '—',
  }))

  return (
    <PanelLayout role="admin" title="Push Notifications">
      <div className="mx-auto max-w-5xl space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Push Notifications</h1>
          <p className="text-sm text-gray-500">
            Send a message or a notice link to teachers and/or students. It appears in their app
            Notifications and, on the mobile app, as a system notification.
          </p>
        </div>

        <Card>
          <CardContent className="space-y-4 pt-6">
            <Input
              label="Title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Exam routine published"
              maxLength={150}
            />
            <Textarea
              label="Message"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Write the message…"
              rows={4}
              maxLength={4000}
            />
            <Input
              label="Link (optional)"
              value={link}
              onChange={(e) => setLink(e.target.value)}
              placeholder="https://mjadc.ac.bd/notices  — opens when the notification is tapped"
            />

            <div className="space-y-1">
              <label className="block text-sm font-medium text-gray-700">Send to</label>
              <div className="flex flex-wrap gap-2">
                {TARGETS.map((t) => (
                  <button
                    key={t.value}
                    type="button"
                    onClick={() => changeTarget(t.value)}
                    className={
                      'rounded-full border px-3 py-1.5 text-sm transition ' +
                      (target === t.value
                        ? 'border-blue-600 bg-blue-600 text-white'
                        : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50')
                    }
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            {isSelect && (
              <div className="rounded-lg border border-gray-200 p-3">
                <div className="mb-2 flex items-center justify-between gap-3">
                  <Input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={`Search ${target === 'select_teachers' ? 'teachers' : 'students'} by name or ID…`}
                    className="flex-1"
                  />
                  <span className="whitespace-nowrap text-sm text-gray-500">{picked.length} selected</span>
                </div>
                <div className="max-h-64 space-y-1 overflow-y-auto">
                  {filteredAudience.length === 0 && (
                    <p className="py-4 text-center text-sm text-gray-400">No matching recipients.</p>
                  )}
                  {filteredAudience.map((a) => (
                    <label
                      key={a.id}
                      className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 hover:bg-gray-50"
                    >
                      <input
                        type="checkbox"
                        checked={picked.includes(a.id)}
                        onChange={() => togglePick(a.id)}
                        className="h-4 w-4"
                      />
                      <span className="text-sm text-gray-800">{a.name}</span>
                      <span className="text-xs text-gray-400">{a.email}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            {msg && (
              <div
                className={
                  'rounded-lg px-3 py-2 text-sm ' +
                  (msg.ok ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700')
                }
              >
                {msg.text}
              </div>
            )}

            <div className="flex gap-2">
              <Button onClick={send} disabled={sending}>
                {sending ? 'Sending…' : 'Send Notification'}
              </Button>
              <Button variant="outline" onClick={resetForm} disabled={sending}>
                Clear
              </Button>
            </div>
          </CardContent>
        </Card>

        <div>
          <h2 className="mb-2 text-lg font-semibold text-gray-900">Sent History</h2>
          <DataTable columns={columns} data={rows} emptyMessage="No notifications sent yet" />
        </div>
      </div>
    </PanelLayout>
  )
}
