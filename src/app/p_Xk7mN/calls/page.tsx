'use client'

// Admin › Calls (Session 40): turn audio / video calls on or off for student ↔ teacher and
// teacher/staff ↔ teacher/staff, set the TURN relay (Metered.ca or any TURN server) and see every call.

import { useCallback, useEffect, useState } from 'react'
import { PanelLayout } from '@/components/layout'
import { Button, Card, CardContent } from '@/components/ui'
import { api } from '@/lib/api'
import { CheckCircle2, Phone, PhoneMissed, Search, Video } from 'lucide-react'

interface TypeCfg { enabled: boolean; video: boolean }
interface Turn { mode: 'none' | 'metered' | 'custom'; metered_domain: string; metered_key: string; urls: string; username: string; credential: string; has_key?: boolean; has_credential?: boolean }
interface Settings { st: TypeCfg; staff: TypeCfg; turn: Turn }
interface LogRow {
  id: number; type: 'st' | 'staff'; media: 'audio' | 'video'; status: string; end_reason: string | null
  caller: { name: string }; callee: { name: string }; created_at: string; answered_at: string | null; duration_sec: number | null
}

const inputCls = 'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500'
const fmtDur = (s: number | null) => (s === null ? '–' : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`)

export default function AdminCallsPage() {
  const [tab, setTab] = useState<'settings' | 'log'>('settings')
  return (
    <PanelLayout role="admin" title="Audio / Video Calls">
      <div className="mx-auto max-w-5xl space-y-4">
        <div className="flex gap-2">
          {([['settings', 'Settings'], ['log', 'Call Log']] as const).map(([k, l]) => (
            <button key={k} type="button" onClick={() => setTab(k)}
              className={`rounded-lg px-4 py-2 text-sm font-medium ${tab === k ? 'bg-blue-600 text-white' : 'bg-white text-gray-700 ring-1 ring-gray-200 hover:bg-gray-50'}`}>{l}</button>
          ))}
        </div>
        {tab === 'settings' ? <SettingsTab /> : <LogTab />}
      </div>
    </PanelLayout>
  )
}

function SettingsTab() {
  const [s, setS] = useState<Settings | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => {
    api.get<{ data: Settings }>('/admin/calls/settings').then((r) => setS(r.data)).catch((e: unknown) => setMsg({ ok: false, text: e instanceof Error ? e.message : 'Could not load' }))
  }, [])
  useEffect(() => { load() }, [load])

  if (!s) return <p className="py-8 text-center text-sm text-gray-500">{msg?.text || 'Loading…'}</p>
  const setType = (k: 'st' | 'staff', p: Partial<TypeCfg>) => setS({ ...s, [k]: { ...s[k], ...p } })
  const setTurn = (p: Partial<Turn>) => setS({ ...s, turn: { ...s.turn, ...p } })

  const save = async () => {
    setBusy(true); setMsg(null)
    try {
      await api.put('/admin/calls/settings', s)
      setMsg({ ok: true, text: 'Saved.' })
      load()
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : 'Could not save' }) } finally { setBusy(false) }
  }
  const test = async () => {
    setBusy(true); setMsg(null)
    try {
      await api.put('/admin/calls/settings', s)
      const r = await api.post<{ message: string }>('/admin/calls/test-turn', {})
      setMsg({ ok: true, text: r.message })
      load()
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : 'Test failed' }) } finally { setBusy(false) }
  }

  const typeCard = (k: 'st' | 'staff', title: string) => (
    <div className="rounded-lg border border-gray-200 p-4">
      <p className="mb-2 font-semibold text-gray-900">{title}</p>
      <label className="flex items-center gap-2 text-sm text-gray-800">
        <input type="checkbox" className="h-4 w-4" checked={s[k].enabled} onChange={(e) => setType(k, { enabled: e.target.checked })} />
        <Phone className="h-4 w-4 text-blue-600" /> Calls allowed
      </label>
      <label className={`mt-2 flex items-center gap-2 text-sm ${s[k].enabled ? 'text-gray-800' : 'text-gray-400'}`}>
        <input type="checkbox" className="h-4 w-4" disabled={!s[k].enabled} checked={s[k].video} onChange={(e) => setType(k, { video: e.target.checked })} />
        <Video className="h-4 w-4 text-purple-600" /> Video calls too (off = audio only)
      </label>
    </div>
  )

  return (
    <Card>
      <CardContent className="space-y-5 pt-6">
        <div className="grid gap-3 sm:grid-cols-2">
          {typeCard('st', 'Student ↔ Teacher')}
          {typeCard('staff', 'Teacher / Staff ↔ Teacher / Staff')}
        </div>
        <p className="text-xs text-gray-500">The same people who can message each other can call each other. A user whose messaging is frozen (Messages › Freeze) cannot call either. Calls are not recorded.</p>

        <div className="space-y-3 rounded-lg border border-gray-200 p-4">
          <div>
            <p className="font-semibold text-gray-900">Relay server (TURN)</p>
            <p className="text-xs text-gray-500">Needed so calls connect on mobile data. Without it only free STUN is used, and many mobile-data calls fail to connect.</p>
          </div>
          <select className={inputCls} value={s.turn.mode} onChange={(e) => setTurn({ mode: e.target.value as Turn['mode'] })}>
            <option value="none">None (free STUN only)</option>
            <option value="metered">Metered.ca (recommended — free plan)</option>
            <option value="custom">Other TURN server</option>
          </select>
          {s.turn.mode === 'metered' && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700" htmlFor="m-domain">App domain</label>
                <input id="m-domain" className={inputCls} value={s.turn.metered_domain} onChange={(e) => setTurn({ metered_domain: e.target.value })} placeholder="yourapp.metered.live" />
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700" htmlFor="m-key">API key</label>
                <input id="m-key" className={inputCls} type="password" autoComplete="new-password" value={s.turn.metered_key} onChange={(e) => setTurn({ metered_key: e.target.value })}
                  placeholder={s.turn.has_key ? 'Saved — leave empty to keep' : 'Paste the TURN credential API key'} />
              </div>
              <p className="text-xs text-gray-500 sm:col-span-2">
                Sign up free at metered.ca → TURN Server → create an app → copy the app domain (…metered.live) and an API key (TURN Credentials). The key stays on the server.
              </p>
            </div>
          )}
          {s.turn.mode === 'custom' && (
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="sm:col-span-3">
                <label className="mb-1 block text-sm font-medium text-gray-700" htmlFor="c-urls">TURN address(es)</label>
                <input id="c-urls" className={inputCls} value={s.turn.urls} onChange={(e) => setTurn({ urls: e.target.value })} placeholder="turn:turn.example.com:3478, turns:turn.example.com:443?transport=tcp" />
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700" htmlFor="c-user">Username</label>
                <input id="c-user" className={inputCls} value={s.turn.username} onChange={(e) => setTurn({ username: e.target.value })} />
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700" htmlFor="c-cred">Password</label>
                <input id="c-cred" className={inputCls} type="password" autoComplete="new-password" value={s.turn.credential} onChange={(e) => setTurn({ credential: e.target.value })}
                  placeholder={s.turn.has_credential ? 'Saved — leave empty to keep' : ''} />
              </div>
            </div>
          )}
        </div>

        {msg && <p className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm ${msg.ok ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-700'}`}>{msg.ok && <CheckCircle2 className="h-4 w-4" />}{msg.text}</p>}
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void save()} disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>
          <Button variant="outline" onClick={() => void test()} disabled={busy}>Save &amp; test relay</Button>
        </div>
      </CardContent>
    </Card>
  )
}

function LogTab() {
  const [rows, setRows] = useState<LogRow[] | null>(null)
  const [q, setQ] = useState('')
  const [type, setType] = useState('')
  const [status, setStatus] = useState('')
  const [err, setErr] = useState('')

  useEffect(() => {
    let alive = true
    const t = window.setTimeout(() => {
      api.get<{ data: LogRow[] }>(`/admin/calls/log?q=${encodeURIComponent(q)}&type=${type}&status=${status}`)
        .then((r) => { if (alive) { setRows(r.data); setErr('') } })
        .catch((e: unknown) => { if (alive) setErr(e instanceof Error ? e.message : 'Could not load') })
    }, 250)
    return () => { alive = false; window.clearTimeout(t) }
  }, [q, type, status])

  const label = (r: LogRow) => r.answered_at ? (r.status === 'active' ? 'In progress' : 'Answered')
    : r.status === 'ringing' ? 'Ringing' : r.status === 'rejected' ? 'Declined' : r.status === 'cancelled' ? 'Cancelled' : 'Missed'

  return (
    <Card>
      <CardContent className="space-y-3 pt-6">
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name" aria-label="Search name" className={`${inputCls} pl-9`} />
          </div>
          <select aria-label="Call type" className={inputCls} value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">All calls</option>
            <option value="st">Student ↔ Teacher</option>
            <option value="staff">Teacher / Staff ↔ Teacher / Staff</option>
          </select>
          <select aria-label="Result" className={inputCls} value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Answered and missed</option>
            <option value="answered">Answered only</option>
            <option value="missed">Missed / declined only</option>
          </select>
        </div>
        {err && <p className="text-sm text-red-600">{err}</p>}
        <div className="overflow-x-auto rounded-lg border border-gray-200">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
              <tr><th className="px-3 py-2.5">When</th><th className="px-3 py-2.5">Caller → Called</th><th className="px-3 py-2.5">Type</th><th className="px-3 py-2.5">Result</th><th className="px-3 py-2.5 text-right">Duration</th></tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {(rows || []).map((r) => (
                <tr key={r.id} className="hover:bg-gray-50">
                  <td className="whitespace-nowrap px-3 py-2 text-xs text-gray-600">{r.created_at}</td>
                  <td className="px-3 py-2 text-gray-900">{r.caller.name} <span className="text-gray-400">→</span> {r.callee.name}
                    <span className="block text-[11px] text-gray-500">{r.type === 'staff' ? 'Teacher / staff' : 'Student ↔ teacher'}</span></td>
                  <td className="px-3 py-2">{r.media === 'video' ? <span className="inline-flex items-center gap-1 text-purple-700"><Video className="h-4 w-4" /> Video</span> : <span className="inline-flex items-center gap-1 text-blue-700"><Phone className="h-4 w-4" /> Audio</span>}</td>
                  <td className="px-3 py-2">{r.answered_at ? <span className="text-green-700">{label(r)}</span> : <span className="inline-flex items-center gap-1 text-red-700"><PhoneMissed className="h-4 w-4" /> {label(r)}</span>}</td>
                  <td className="px-3 py-2 text-right font-mono text-gray-800">{fmtDur(r.duration_sec)}</td>
                </tr>
              ))}
              {rows && rows.length === 0 && <tr><td colSpan={5} className="px-3 py-8 text-center text-gray-500">No calls yet.</td></tr>}
              {!rows && !err && <tr><td colSpan={5} className="px-3 py-8 text-center text-gray-500">Loading…</td></tr>}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  )
}
