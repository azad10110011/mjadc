'use client'

// "My two-factor authentication" card (Session 147) — used on Admin › Two-Factor and on the
// Password & 2FA page of every non-student panel (teacher, staff, exam controller, administration, principal).
// Set up (QR), create new backup codes, turn off (only when 2FA is not required for this account).

import { useCallback, useEffect, useState } from 'react'
import { ShieldCheck, ShieldOff, ShieldAlert, RefreshCw, Loader2 } from 'lucide-react'
import { Button, Card, CardContent } from '@/components/ui'
import { api } from '@/lib/api'
import { BackupCodesList, SetupInstructions } from '@/components/auth/TwoFactorDialog'

interface Status { enabled: boolean; enabled_at: string | null; backup_remaining: number; required: boolean }

const inputCls = 'h-10 w-full rounded-lg border border-gray-300 px-3 text-sm focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-200'

export function MyTwoFactorCard({ onChange }: { onChange?: () => void }) {
  const [st, setSt] = useState<Status | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [setup, setSetup] = useState<{ secret: string; otpauth: string } | null>(null)
  const [code, setCode] = useState('')
  const [codes, setCodes] = useState<string[] | null>(null)
  const [action, setAction] = useState<'off' | 'codes' | null>(null)
  const [password, setPassword] = useState('')

  const load = useCallback(() => api.get<{ data: Status }>('/auth/2fa/status')
    .then((r) => setSt(r.data))
    .catch((e: unknown) => setMsg({ ok: false, text: e instanceof Error ? e.message : 'Could not load' })), [])
  useEffect(() => { load() }, [load])

  const fail = (e: unknown) => setMsg({ ok: false, text: e instanceof Error ? e.message : 'Failed' })
  const changed = () => { load(); onChange?.() }

  const startSetup = async () => {
    setBusy(true); setMsg(null); setCodes(null)
    try { const r = await api.post<{ data: { secret: string; otpauth: string } }>('/auth/2fa/setup', {}); setSetup(r.data); setCode('') }
    catch (e) { fail(e) } finally { setBusy(false) }
  }
  const enable = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setMsg(null)
    try {
      const r = await api.post<{ data: { backup_codes: string[]; token: string } }>('/auth/2fa/enable', { code })
      if (r.data.token) localStorage.setItem('token', r.data.token) // this device stays signed in
      setSetup(null); setCodes(r.data.backup_codes); setCode('')
      setMsg({ ok: true, text: 'Two-factor authentication is ON. Save your backup codes below.' })
      changed()
    } catch (err) { fail(err) } finally { setBusy(false) }
  }
  const submitAction = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setMsg(null)
    try {
      if (action === 'off') {
        await api.post('/auth/2fa/disable', { code, password })
        setMsg({ ok: true, text: 'Two-factor authentication is OFF for your account.' })
        setCodes(null)
      } else {
        const r = await api.post<{ data: { backup_codes: string[] } }>('/auth/2fa/backup-codes', { code })
        setCodes(r.data.backup_codes)
        setMsg({ ok: true, text: 'New backup codes created. The old ones no longer work.' })
      }
      setAction(null); setCode(''); setPassword(''); changed()
    } catch (err) { fail(err) } finally { setBusy(false) }
  }

  return (
    <Card>
      <CardContent className="space-y-4 pt-6">
        {msg && <p role="status" className={`rounded-lg px-3 py-2 text-sm ${msg.ok ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-700'}`}>{msg.text}</p>}
        {!st ? (
          <div className="flex justify-center py-6"><Loader2 className="h-6 w-6 animate-spin text-gray-400" /></div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                {st.enabled ? <ShieldCheck className="h-8 w-8 text-green-600" /> : <ShieldOff className="h-8 w-8 text-gray-400" />}
                <div>
                  <h3 className="font-semibold text-gray-900">My two-factor authentication</h3>
                  <p className="text-sm text-gray-600">
                    {st.enabled
                      ? <>On{st.enabled_at ? ` since ${new Date(st.enabled_at.replace(' ', 'T')).toLocaleDateString()}` : ''} · {st.backup_remaining} backup code(s) left</>
                      : 'Off'}
                    {st.required && <span className="block text-xs text-gray-500">Required for your account</span>}
                  </p>
                </div>
              </div>
              {st.enabled ? (
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="secondary" onClick={() => { setAction('codes'); setCode(''); setMsg(null) }} disabled={busy}><RefreshCw className="h-4 w-4" /> New backup codes</Button>
                  {!st.required && (
                    <Button size="sm" variant="outline" onClick={() => { setAction('off'); setCode(''); setPassword(''); setMsg(null) }} disabled={busy}>Turn off</Button>
                  )}
                </div>
              ) : !setup && (
                <Button onClick={startSetup} disabled={busy}><ShieldCheck className="h-4 w-4" /> Set up 2FA</Button>
              )}
            </div>
            {st.enabled && st.backup_remaining <= 2 && (
              <p className="flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800"><ShieldAlert className="h-4 w-4" /> Few backup codes left — create new ones.</p>
            )}

            {setup && !st.enabled && (
              <form onSubmit={enable} className="space-y-3 border-t border-gray-100 pt-4">
                <SetupInstructions secret={setup.secret} otpauth={setup.otpauth} />
                <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code"
                  placeholder="6-digit code" aria-label="6-digit code" className={`${inputCls} text-center font-mono text-lg tracking-[0.3em]`} />
                <div className="flex gap-2">
                  <Button type="submit" disabled={busy || code.length !== 6}>{busy ? 'Checking…' : 'Turn on 2FA'}</Button>
                  <Button type="button" variant="ghost" onClick={() => setSetup(null)}>Cancel</Button>
                </div>
              </form>
            )}

            {action && (
              <form onSubmit={submitAction} className="space-y-3 border-t border-gray-100 pt-4">
                <p className="text-sm text-gray-700">{action === 'off' ? 'To turn 2FA off, confirm your password and a current code.' : 'Enter a current code to create 10 new backup codes.'}</p>
                {action === 'off' && (
                  <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" aria-label="Password" autoComplete="current-password" className={inputCls} />
                )}
                <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase().slice(0, 9))} placeholder="6-digit code or backup code" aria-label="Code"
                  autoComplete="one-time-code" className={`${inputCls} font-mono tracking-widest`} />
                <div className="flex gap-2">
                  <Button type="submit" variant={action === 'off' ? 'danger' : 'primary'} disabled={busy || code.length < 6 || (action === 'off' && !password)}>
                    {action === 'off' ? 'Turn off 2FA' : 'Create new codes'}
                  </Button>
                  <Button type="button" variant="ghost" onClick={() => setAction(null)}>Cancel</Button>
                </div>
              </form>
            )}

            {codes && (
              <div className="space-y-2 border-t border-gray-100 pt-4">
                <p className="text-sm font-medium text-gray-900">Backup codes — each works once. Save them now; they won&apos;t be shown again.</p>
                <BackupCodesList codes={codes} />
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}
