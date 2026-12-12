'use client'

// Admin › Users › Bulk Password Reset (2026-12-11, Session 36).
// Pick who (students by class/group/session, teachers, staff, or any role, plus "field = value"), pick
// where each new password comes from (the user's own NID / mobile / WhatsApp / Student ID / any field,
// one fixed password, or random), preview, tick, reset. Passwords are set in small batches (bcrypt is slow).

import { useEffect, useMemo, useState } from 'react'
import { PanelLayout } from '@/components/layout'
import { Button, Card, CardContent, Input, Select } from '@/components/ui'
import { api } from '@/lib/api'
import { Download, KeyRound, Loader2, Search } from 'lucide-react'

type UType = 'student' | 'teacher' | 'staff' | 'role'
interface FieldOpt { key: string; label: string }
interface Options {
  fields: Record<UType, FieldOpt[]>
  roles: string[]
  values: Record<string, string[]>
}
interface PreviewRow { user_id: number; ident: string; name: string; info: string; status: string; password: string | null; ok: boolean; reason: string | null }
interface DoneRow { user_id: number; ident: string; name: string; info: string; password: string }

const TYPES = [
  { value: 'student', label: 'Students' },
  { value: 'teacher', label: 'Teachers' },
  { value: 'staff', label: 'Staff' },
  { value: 'role', label: 'Other users (by role)' },
]
const FORMATS = [
  { value: 'as_is', label: 'As it is (spaces removed)' },
  { value: 'digits', label: 'Digits only' },
  { value: 'last6', label: 'Last 6 digits' },
  { value: 'last8', label: 'Last 8 digits' },
  { value: 'lower', label: 'Lowercase' },
]
const DEFAULT_SOURCE: Record<UType, string> = { student: 'mobile', teacher: 'nid_number', staff: 'nid_number', role: 'random' }
const BATCH = 10

export default function BulkPasswordResetPage() {
  const [opts, setOpts] = useState<Options | null>(null)
  const [type, setType] = useState<UType>('student')
  const [role, setRole] = useState('')
  const [cls, setCls] = useState('')
  const [group, setGroup] = useState('')
  const [session, setSession] = useState('')
  const [designation, setDesignation] = useState('')
  const [matchField, setMatchField] = useState('')
  const [matchValue, setMatchValue] = useState('')
  const [pick, setPick] = useState('') // specific users: IDs / logins, comma, space or new line separated
  const [tickedOnly, setTickedOnly] = useState(false)
  const [source, setSource] = useState(DEFAULT_SOURCE.student)
  const [format, setFormat] = useState('as_is')
  const [fixed, setFixed] = useState('')
  const [mustChange, setMustChange] = useState(false)
  const [preview_, setPreview] = useState<{ key: string; rows: PreviewRow[] } | null>(null)
  const [sel, setSel] = useState<Set<number>>(new Set())
  const [q, setQ] = useState('')
  const [loading, setLoading] = useState(false)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [done, setDone] = useState<DoneRow[] | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    api.get<{ data: Options }>('/admin/password-reset/options')
      .then((r) => setOpts(r.data))
      .catch((e) => setMsg({ ok: false, text: e instanceof Error ? e.message : 'Could not load options' }))
  }, [])

  const fields = useMemo(() => opts?.fields[type] || [], [opts, type])
  const all = (label: string, list: string[] = []) => [{ value: '', label }, ...list.map((v) => ({ value: v, label: v }))]
  const sourceOpts = [
    ...fields.map((f) => ({ value: f.key, label: `Own ${f.label}` })),
    { value: 'fixed', label: 'One fixed password for all' },
    { value: 'random', label: 'Random password for each user' },
  ]
  const fromField = source !== 'fixed' && source !== 'random'

  const changeType = (t: UType) => {
    setType(t); setSource(DEFAULT_SOURCE[t]); setDone(null); setMsg(null)
    setCls(''); setGroup(''); setSession(''); setDesignation(''); setMatchField(''); setMatchValue(''); setPick(''); setRole('')
  }
  const body = () => {
    const filters: { field: string; value: string }[] = []
    if (type === 'student') {
      if (cls) filters.push({ field: 'class', value: cls })
      if (group) filters.push({ field: 'student_group', value: group })
      if (session) filters.push({ field: 'academic_session', value: session })
    }
    if ((type === 'teacher' || type === 'staff') && designation) filters.push({ field: 'designation', value: designation })
    if (matchField && matchValue.trim()) filters.push({ field: matchField, value: matchValue.trim() })
    const picked = pick.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean)
    if (picked.length) filters.push({ field: 'login', value: picked.join(',') })
    return { type, role, source, format, fixed_password: fixed, filters }
  }
  // Any change to "who" or "how" makes the preview stale: rows only show for the request they came from.
  const reqKey = JSON.stringify(body())
  const rows = preview_ && preview_.key === reqKey ? preview_.rows : null
  const setRows = (list: PreviewRow[] | null) => setPreview(list ? { key: reqKey, rows: list } : null)

  const preview = async () => {
    if (type === 'role' && !role) { setMsg({ ok: false, text: 'Choose a role.' }); return }
    setLoading(true); setMsg(null); setDone(null)
    try {
      const r = await api.post<{ data: { users: PreviewRow[]; total: number; ready: number } }>('/admin/password-reset/preview', body())
      const list = r.data?.users || []
      setRows(list)
      setSel(new Set(list.filter((u) => u.ok).map((u) => u.user_id)))
      if (!list.length) setMsg({ ok: false, text: 'No users match these choices.' })
    } catch (e) {
      setRows(null); setMsg({ ok: false, text: e instanceof Error ? e.message : 'Preview failed' })
    } finally { setLoading(false) }
  }

  const shown = useMemo(() => {
    if (!rows) return []
    const s = q.trim().toLowerCase()
    return rows.filter((r) => (!s || `${r.ident} ${r.name} ${r.info}`.toLowerCase().includes(s)) && (!tickedOnly || sel.has(r.user_id)))
  }, [rows, q, tickedOnly, sel])
  const shownOk = shown.filter((r) => r.ok)
  const allShownTicked = shownOk.length > 0 && shownOk.every((r) => sel.has(r.user_id))
  const toggleAllShown = () => setSel((prev) => {
    const n = new Set(prev)
    shownOk.forEach((r) => (allShownTicked ? n.delete(r.user_id) : n.add(r.user_id)))
    return n
  })
  const tickAll = () => setSel(new Set((rows || []).filter((r) => r.ok).map((r) => r.user_id)))
  const untickAll = () => { setSel(new Set()); setTickedOnly(false) }
  const toggle = (id: number) => setSel((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n })

  const sourceLabel = sourceOpts.find((o) => o.value === source)?.label || source
  const reset = async () => {
    const ids = (rows || []).filter((r) => r.ok && sel.has(r.user_id)).map((r) => r.user_id)
    if (!ids.length) return
    const what = fromField ? `their ${sourceLabel.replace(/^Own /, '')}` : source === 'fixed' ? 'the fixed password' : 'a random password'
    if (!window.confirm(`Reset the password of ${ids.length} user(s) to ${what}?\n\nTheir old passwords stop working immediately and they are signed out.`)) return
    setMsg(null); setDone(null); setProgress({ done: 0, total: ids.length })
    const out: DoneRow[] = []
    let failed = 0
    for (let i = 0; i < ids.length; i += BATCH) {
      const chunk = ids.slice(i, i + BATCH)
      try {
        const r = await api.post<{ data: { reset: DoneRow[]; skipped: unknown[] } }>('/admin/password-reset/apply', { ...body(), user_ids: chunk, must_change: mustChange })
        out.push(...(r.data?.reset || []))
        failed += chunk.length - (r.data?.reset || []).length
      } catch (e) {
        failed += chunk.length
        setMsg({ ok: false, text: e instanceof Error ? e.message : 'A batch failed' })
      }
      setProgress({ done: Math.min(i + BATCH, ids.length), total: ids.length })
    }
    setProgress(null); setDone(out)
    setMsg({ ok: failed === 0, text: `${out.length} password(s) reset${failed ? `, ${failed} not reset` : ''}. Download the list to share the new passwords.` })
  }

  const downloadCsv = () => {
    if (!done?.length) return
    const esc = (v: string) => `"${String(v).replace(/"/g, '""')}"`
    const lines = [['ID / Login', 'Name', 'Details', 'New password'].map(esc).join(','),
      ...done.map((d) => [d.ident, d.name, d.info, d.password].map(esc).join(','))]
    const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `new-passwords-${type === 'role' ? role : type}-${new Date().toISOString().slice(0, 10)}.csv`
    a.click(); URL.revokeObjectURL(a.href)
  }

  const selCount = (rows || []).filter((r) => r.ok && sel.has(r.user_id)).length
  const v = opts?.values || {}

  return (
    <PanelLayout role="admin" title="Bulk Password Reset">
      <div className="space-y-4">
        <Card>
          <CardContent className="space-y-4 pt-6">
            <div>
              <h3 className="font-semibold text-gray-900">1. Whose password?</h3>
              <p className="text-sm text-gray-500">Your own account is never changed. Frozen accounts stay frozen.</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Select label="User type" value={type} onChange={(e) => changeType(e.target.value as UType)} options={TYPES} />
              {type === 'role' && (
                <Select label="Role" value={role} onChange={(e) => setRole(e.target.value)} options={[{ value: '', label: 'Choose role' }, ...(opts?.roles || []).map((r) => ({ value: r, label: r }))]} />
              )}
              {type === 'student' && <>
                <Select label="Class" value={cls} onChange={(e) => setCls(e.target.value)} options={all('All classes', v.class)} />
                <Select label="Group" value={group} onChange={(e) => setGroup(e.target.value)} options={all('All groups', v.student_group)} />
                <Select label="Session" value={session} onChange={(e) => setSession(e.target.value)} options={all('All sessions', v.academic_session)} />
              </>}
              {(type === 'teacher' || type === 'staff') && (
                <Select label="Designation" value={designation} onChange={(e) => setDesignation(e.target.value)} options={all('All designations', type === 'teacher' ? v.teacher_designation : v.staff_designation)} />
              )}
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Select label="Also match a field (optional)" value={matchField} onChange={(e) => setMatchField(e.target.value)}
                options={[{ value: '', label: 'No extra filter' }, ...fields.map((f) => ({ value: f.key, label: f.label }))]} />
              {matchField && (
                <Input label="equals (comma = any of)" value={matchValue} onChange={(e) => setMatchValue(e.target.value)} placeholder="e.g. 271001, 271002" />
              )}
            </div>
            <div>
              <label htmlFor="pr-pick" className="block text-sm font-medium text-gray-700">Specific users only (optional)</label>
              <textarea id="pr-pick" rows={2} value={pick} onChange={(e) => setPick(e.target.value)}
                placeholder={type === 'student' ? 'Student IDs, e.g. 271001, 271002 (comma, space or one per line). Leave empty for everyone above.' : 'Login e-mails, comma, space or one per line. Leave empty for everyone above.'}
                className="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm shadow-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500" />
              <p className="mt-1 text-xs text-gray-500">You can also pick one, several or all in the list after Preview (tick boxes, Tick all / Untick all, search).</p>
            </div>

            <div className="border-t border-gray-100 pt-4">
              <h3 className="font-semibold text-gray-900">2. New password</h3>
              <p className="text-sm text-gray-500">Each user gets the value of their own field as the new password, or one password for all, or a random one.</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Select label="New password =" value={source} onChange={(e) => setSource(e.target.value)} options={sourceOpts} />
              {fromField && <Select label="Format" value={format} onChange={(e) => setFormat(e.target.value)} options={FORMATS} />}
              {source === 'fixed' && <Input label="Fixed password (min 4)" value={fixed} onChange={(e) => setFixed(e.target.value)} />}
              <label className="flex items-center gap-2 self-end pb-2 text-sm text-gray-700">
                <input type="checkbox" checked={mustChange} onChange={(e) => setMustChange(e.target.checked)} />
                Ask them to change it at next login
              </label>
            </div>
            <div>
              <Button onClick={preview} disabled={loading || !opts}>
                {loading ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Search className="mr-1 h-4 w-4" />}Preview users
              </Button>
            </div>
          </CardContent>
        </Card>

        {msg && <div className={`rounded-lg px-4 py-2 text-sm ${msg.ok ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-700'}`}>{msg.text}</div>}

        {done && done.length > 0 && (
          <Card>
            <CardContent className="flex flex-wrap items-center justify-between gap-3 pt-6">
              <p className="text-sm text-gray-700"><b>{done.length}</b> password(s) were reset. This list is shown only now.</p>
              <Button variant="outline" onClick={downloadCsv}><Download className="mr-1 h-4 w-4" />Download new passwords (CSV)</Button>
            </CardContent>
          </Card>
        )}

        {rows && rows.length > 0 && (
          <Card>
            <CardContent className="space-y-3 pt-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="font-semibold text-gray-900">
                  3. Check and reset <span className="text-sm font-normal text-gray-500">({rows.length} matched · {rows.filter((r) => r.ok).length} have a usable value · {selCount} ticked)</span>
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" variant="outline" onClick={tickAll}>Tick all</Button>
                  <Button size="sm" variant="outline" onClick={untickAll}>Untick all</Button>
                  <label className="flex items-center gap-1 text-sm text-gray-700">
                    <input type="checkbox" checked={tickedOnly} onChange={(e) => setTickedOnly(e.target.checked)} /> Ticked only
                  </label>
                  <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search list" aria-label="Search list"
                    className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm" />
                  <Button onClick={reset} disabled={!selCount || !!progress}>
                    {progress ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <KeyRound className="mr-1 h-4 w-4" />}
                    {progress ? `Resetting ${progress.done}/${progress.total}…` : `Reset ${selCount} password(s)`}
                  </Button>
                </div>
              </div>
              <div className="max-h-[60vh] overflow-auto rounded-lg border border-gray-200">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500">
                    <tr>
                      <th className="px-3 py-2"><input type="checkbox" checked={allShownTicked} onChange={toggleAllShown} aria-label="Tick all" /></th>
                      <th className="px-3 py-2">ID / Login</th><th className="px-3 py-2">Name</th><th className="px-3 py-2">Details</th><th className="px-3 py-2">New password</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {shown.map((r) => (
                      <tr key={r.user_id} className={r.ok ? '' : 'bg-gray-50 text-gray-400'}>
                        <td className="px-3 py-1.5"><input type="checkbox" disabled={!r.ok} checked={r.ok && sel.has(r.user_id)} onChange={() => toggle(r.user_id)} aria-label={`Tick ${r.name}`} /></td>
                        <td className="px-3 py-1.5 font-mono text-xs">{r.ident}</td>
                        <td className="px-3 py-1.5">{r.name}{r.status === 'frozen' && <span className="ml-2 rounded bg-blue-50 px-1.5 py-0.5 text-xs text-blue-700">frozen</span>}</td>
                        <td className="px-3 py-1.5 text-xs text-gray-600">{r.info || '—'}</td>
                        <td className="px-3 py-1.5 font-mono text-xs">{r.ok ? r.password : <span className="font-sans text-red-600">{r.reason} — skipped</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        )}
      </div>
    </PanelLayout>
  )
}
