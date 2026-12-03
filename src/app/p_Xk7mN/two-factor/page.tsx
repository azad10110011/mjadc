'use client'

// Admin › Two-Factor Authentication — Google Authenticator.
//   Session 146: admin accounts.  Session 147: every account except students.
//   - My 2FA (shared card).
//   - Who must use 2FA: Optional / Admins / Everyone except students.
//   - Every non-student account: 2FA on/off, reset for someone who lost their phone.

import { useEffect, useMemo, useState } from 'react'
import { Loader2, Search } from 'lucide-react'
import { PanelLayout } from '@/components/layout'
import { Button, Card, CardContent } from '@/components/ui'
import { api } from '@/lib/api'
import { MyTwoFactorCard } from '@/components/auth/MyTwoFactorCard'

type Scope = 'optional' | 'admins' | 'all'
interface UserRow { id: number; name: string; email: string; roles: string[]; enabled: boolean; enabled_at: string | null; backup_remaining: number; is_me: boolean; required: boolean }
interface Overview { scope: Scope; required: boolean; me_enabled: boolean; users: UserRow[] }

const SCOPES: { value: Scope; label: string; text: string }[] = [
  { value: 'optional', label: 'Optional', text: 'Nobody is forced — each person chooses.' },
  { value: 'admins', label: 'Admins', text: 'Every admin must use 2FA.' },
  { value: 'all', label: 'Everyone except students', text: 'Every teacher, staff, exam controller, administration, principal and admin account must use 2FA. Students are not affected.' },
]
const ROLE_LABEL: Record<string, string> = {
  admin: 'Admin', principal: 'Principal', administration: 'Administration', exam_controller: 'Exam Controller',
  teacher: 'Teacher', staff: 'Staff', student: 'Student',
}

export default function TwoFactorPage() {
  const [ov, setOv] = useState<Overview | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [q, setQ] = useState('')
  const [show, setShow] = useState<'all' | 'off' | 'on'>('all')

  const load = () => api.get<{ data: Overview }>('/admin/2fa').then((r) => setOv(r.data)).catch((e: unknown) => setMsg({ ok: false, text: e instanceof Error ? e.message : 'Could not load' }))
  useEffect(() => { load() }, [])
  const fail = (e: unknown) => setMsg({ ok: false, text: e instanceof Error ? e.message : 'Failed' })

  const setScope = async (scope: Scope) => {
    if (!ov || scope === ov.scope) return
    if (scope !== 'optional') {
      const who = scope === 'all' ? 'EVERY account except students' : 'EVERY admin'
      if (!confirm(`Require 2FA for ${who}?\n\nThose without 2FA will be signed out and must set it up (scan a QR code with Google Authenticator) at their next sign-in, on the website or the app.`)) return
    }
    setBusy(true); setMsg(null)
    try { const r = await api.put<{ message: string }>('/admin/2fa/settings', { scope }); setMsg({ ok: true, text: r.message }); load() }
    catch (e) { fail(e) } finally { setBusy(false) }
  }
  const reset = async (u: UserRow) => {
    if (!confirm(`Reset 2FA for ${u.name} (${u.email})?\n\nUse this only if they lost their phone AND their backup codes.`)) return
    setBusy(true); setMsg(null)
    try { const r = await api.post<{ message: string }>('/admin/2fa/reset', { user_id: u.id }); setMsg({ ok: true, text: r.message }); load() }
    catch (e) { fail(e) } finally { setBusy(false) }
  }

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase()
    return (ov?.users || []).filter((u) =>
      (show === 'all' || (show === 'on') === u.enabled) &&
      (!s || u.name.toLowerCase().includes(s) || u.email.toLowerCase().includes(s)))
  }, [ov, q, show])
  const onCount = ov?.users.filter((u) => u.enabled).length ?? 0

  return (
    <PanelLayout role="admin" title="Two-Factor Authentication">
      <div className="mx-auto max-w-4xl space-y-4">
        <p className="rounded-lg bg-blue-50 px-4 py-3 text-sm text-blue-900">
          With two-factor authentication (2FA), signing in needs the password <b>and</b> a 6-digit code from
          the <b>Google Authenticator</b>{' '}app on the person&apos;s phone — so a stolen password alone is not enough.
        </p>

        <MyTwoFactorCard onChange={load} />

        {msg && <p role="status" className={`rounded-lg px-3 py-2 text-sm ${msg.ok ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-700'}`}>{msg.text}</p>}

        {!ov ? (
          <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-gray-400" /></div>
        ) : (
          <Card>
            <CardContent className="space-y-4 pt-6">
              <div className="space-y-2">
                <h3 className="font-semibold text-gray-900">Who must use 2FA</h3>
                <div className="grid gap-2 sm:grid-cols-3">
                  {SCOPES.map((s) => {
                    const active = ov.scope === s.value
                    const locked = s.value !== 'optional' && !ov.me_enabled
                    return (
                      <button key={s.value} type="button" disabled={busy || active || locked} onClick={() => setScope(s.value)}
                        className={`rounded-lg border p-3 text-left text-sm transition-colors disabled:cursor-not-allowed ${active ? 'border-blue-600 bg-blue-50 ring-1 ring-blue-600' : 'border-gray-300 bg-white hover:bg-gray-50'} ${locked && !active ? 'opacity-50' : ''}`}>
                        <span className="block font-semibold text-gray-900">{s.label}{active ? ' ✓' : ''}</span>
                        <span className="mt-0.5 block text-xs text-gray-600">{s.text}</span>
                      </button>
                    )
                  })}
                </div>
                {!ov.me_enabled && ov.scope === 'optional' && <p className="text-xs text-amber-700">Set up 2FA for yourself first (above) to make it required.</p>}
              </div>

              <div className="flex flex-wrap items-center gap-2 border-t border-gray-100 pt-4">
                <h3 className="mr-auto font-semibold text-gray-900">Accounts <span className="text-sm font-normal text-gray-500">· {onCount} of {ov.users.length} use 2FA</span></h3>
                <div className="relative w-full sm:w-56">
                  <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-gray-400" />
                  <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or email" aria-label="Search"
                    className="h-9 w-full rounded-lg border border-gray-300 pl-8 pr-3 text-sm focus:border-blue-600 focus:outline-none" />
                </div>
                <select value={show} onChange={(e) => setShow(e.target.value as 'all' | 'off' | 'on')} aria-label="Show"
                  className="h-9 rounded-lg border border-gray-300 px-2 text-sm">
                  <option value="all">All</option>
                  <option value="off">2FA off</option>
                  <option value="on">2FA on</option>
                </select>
              </div>

              <div className="overflow-x-auto rounded-lg border border-gray-200">
                <table className="w-full text-sm">
                  <thead className="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500">
                    <tr><th className="px-3 py-2">Name</th><th className="px-3 py-2">Role</th><th className="px-3 py-2">2FA</th><th className="px-3 py-2">Backup codes</th><th className="px-3 py-2"></th></tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {rows.map((u) => (
                      <tr key={u.id}>
                        <td className="px-3 py-2"><span className="font-medium text-gray-900">{u.name}{u.is_me ? ' (you)' : ''}</span><span className="block text-xs text-gray-500">{u.email}</span></td>
                        <td className="px-3 py-2 text-xs text-gray-600">{u.roles.filter((r) => r !== 'student').map((r) => ROLE_LABEL[r] || r).join(', ')}</td>
                        <td className="px-3 py-2">{u.enabled
                          ? <span className="rounded bg-green-100 px-1.5 py-0.5 text-xs font-medium text-green-800">On</span>
                          : u.required
                            ? <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-800" title="Sets it up at next sign-in">Pending</span>
                            : <span className="rounded bg-gray-100 px-1.5 py-0.5 text-xs font-medium text-gray-600">Off</span>}</td>
                        <td className="px-3 py-2 text-gray-600">{u.enabled ? u.backup_remaining : '—'}</td>
                        <td className="px-3 py-2 text-right">
                          {u.enabled && !u.is_me && (
                            <Button size="sm" variant="ghost" onClick={() => reset(u)} disabled={busy || !ov.me_enabled}
                              title={!ov.me_enabled ? 'Only an admin who uses 2FA can reset others' : 'For someone who lost their phone and backup codes'}>Reset</Button>
                          )}
                        </td>
                      </tr>
                    ))}
                    {rows.length === 0 && <tr><td colSpan={5} className="px-3 py-6 text-center text-gray-500">No accounts match.</td></tr>}
                  </tbody>
                </table>
              </div>
              <p className="text-xs text-gray-500"><b>Pending</b> = 2FA is required but not set up yet; they set it up at their next sign-in.</p>
            </CardContent>
          </Card>
        )}
      </div>
    </PanelLayout>
  )
}
