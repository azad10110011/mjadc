'use client'

// Second sign-in step for Google Authenticator 2FA (Session 146; every non-student account since Session 147).
// Rendered by AuthProvider, so EVERY login screen (admin, teacher/staff, mobile app) gets it without
// changes: login() waits until this dialog finishes or is cancelled.
// When the admin setting requires 2FA and this admin has not set it up, the same dialog sets it up.

import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { ShieldCheck, Copy, Check, KeyRound, Smartphone } from 'lucide-react'
import { api } from '@/lib/api'
import type { User } from '@/types'

export interface MfaChallenge {
  challenge: string
  setupRequired: boolean
  secret?: string
  otpauth?: string
}

interface VerifyData { token: string; user: User; backup_codes?: string[]; backup_remaining?: number }

export function formatSecret(secret: string) {
  return secret.replace(/(.{4})/g, '$1 ').trim()
}

export function BackupCodesList({ codes }: { codes: string[] }) {
  const [copied, setCopied] = useState(false)
  const text = codes.join('\n')
  const copy = () => {
    navigator.clipboard?.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500) }).catch(() => {})
  }
  const download = () => {
    const blob = new Blob([`MJADC 2FA backup codes\nEach code works once.\n\n${text}\n`], { type: 'text/plain' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = 'mjadc-2fa-backup-codes.txt'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 2000)
  }
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2 rounded-lg border border-gray-200 bg-gray-50 p-3 font-mono text-sm tracking-wider text-gray-900">
        {codes.map((c) => <span key={c}>{c}</span>)}
      </div>
      <div className="flex gap-2">
        <button type="button" onClick={copy} className="inline-flex items-center gap-1 rounded-lg border border-gray-300 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50">
          {copied ? <Check className="h-4 w-4 text-green-600" /> : <Copy className="h-4 w-4" />} {copied ? 'Copied' : 'Copy'}
        </button>
        <button type="button" onClick={download} className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50">Download .txt</button>
      </div>
    </div>
  )
}

/** QR (drawn on this device — the secret never leaves it), the key as text, and an "open app" link for phones. */
export function SetupInstructions({ secret, otpauth }: { secret: string; otpauth: string }) {
  const [qr, setQr] = useState('')
  useEffect(() => {
    let alive = true
    QRCode.toDataURL(otpauth, { margin: 1, width: 200, errorCorrectionLevel: 'M' })
      .then((u) => { if (alive) setQr(u) })
      .catch(() => {})
    return () => { alive = false }
  }, [otpauth])
  return (
    <div className="space-y-3 text-sm text-gray-700">
      <ol className="list-decimal space-y-1 pl-5">
        <li>Install <b>Google Authenticator</b> on your phone.</li>
        <li>Tap <b>+</b> → <b>Scan a QR code</b> and scan this code.</li>
        <li>Type the 6-digit code it shows below.</li>
      </ol>
      <div className="flex justify-center">
        {qr
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={qr} alt="2FA QR code" className="h-48 w-48 rounded-lg border border-gray-200 bg-white p-1" />
          : <div className="h-48 w-48 animate-pulse rounded-lg bg-gray-100" />}
      </div>
      <div className="rounded-lg bg-gray-50 p-3">
        <p className="text-xs text-gray-500">Can&apos;t scan? Choose <b>Enter a setup key</b> and type:</p>
        <p className="mt-1 break-all font-mono text-sm font-semibold tracking-wider text-gray-900">{formatSecret(secret)}</p>
      </div>
      <a href={otpauth} className="flex items-center justify-center gap-2 rounded-lg border border-blue-200 bg-blue-50 py-2 text-sm font-medium text-blue-700 sm:hidden">
        <Smartphone className="h-4 w-4" /> On this phone? Open in Authenticator
      </a>
    </div>
  )
}

export function TwoFactorDialog({ prompt, onSuccess, onCancel }: {
  prompt: MfaChallenge
  onSuccess: (token: string, user: User) => void
  onCancel: () => void
}) {
  const [code, setCode] = useState('')
  const [useBackup, setUseBackup] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState<VerifyData | null>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      const r = await api.post<{ data: VerifyData }>('/auth/2fa/verify', { challenge: prompt.challenge, code: code.trim() })
      if (r.data.backup_codes?.length) {
        setDone(r.data) // first-time set-up: show the backup codes before entering
        return
      }
      onSuccess(r.data.token, r.data.user)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Verification failed')
      setCode('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-start justify-center overflow-y-auto bg-black/50 px-4 py-6 sm:items-center">
      <div role="dialog" aria-modal="true" aria-labelledby="mfa-title" className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl">
        <div className="mb-4 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-100"><ShieldCheck className="h-5 w-5 text-blue-700" /></div>
          <div>
            <h2 id="mfa-title" className="text-lg font-bold text-gray-900">{done ? 'Save your backup codes' : prompt.setupRequired ? 'Set up two-factor sign-in' : 'Two-factor verification'}</h2>
            <p className="text-xs text-gray-500">{done ? '2FA is now on for your account' : 'Google Authenticator'}</p>
          </div>
        </div>

        {done ? (
          <div className="space-y-4">
            <p className="text-sm text-gray-700">If you lose your phone, each of these codes lets you sign in <b>once</b>. Keep them somewhere safe — they are shown only now.</p>
            <BackupCodesList codes={done.backup_codes || []} />
            <button type="button" onClick={() => onSuccess(done.token, done.user)}
              className="w-full rounded-lg bg-blue-700 py-2.5 font-semibold text-white hover:bg-blue-800">I saved them — continue</button>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            {prompt.setupRequired && prompt.secret && prompt.otpauth && (
              <>
                <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">Two-factor sign-in is required for your account. Set it up once to continue.</p>
                <SetupInstructions secret={prompt.secret} otpauth={prompt.otpauth} />
              </>
            )}
            {!prompt.setupRequired && (
              <p className="text-sm text-gray-700">
                {useBackup ? 'Enter one of your backup codes (e.g. ABCD-EFGH).' : 'Open Google Authenticator and enter the 6-digit code for MJADC.'}
              </p>
            )}
            <input
              autoFocus value={code} onChange={(e) => setCode(useBackup ? e.target.value.toUpperCase() : e.target.value.replace(/\D/g, '').slice(0, 6))}
              inputMode={useBackup ? 'text' : 'numeric'} autoComplete="one-time-code" placeholder={useBackup ? 'XXXX-XXXX' : '123456'}
              maxLength={useBackup ? 9 : 6} aria-label={useBackup ? 'Backup code' : '6-digit code'}
              className="w-full rounded-lg border border-gray-300 px-3 py-3 text-center font-mono text-2xl tracking-[0.3em] focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-200" />
            {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
            <button type="submit" disabled={busy || (useBackup ? code.replace(/[^A-Z0-9]/g, '').length !== 8 : code.length !== 6)}
              className="w-full rounded-lg bg-blue-700 py-2.5 font-semibold text-white hover:bg-blue-800 disabled:opacity-50">
              {busy ? 'Checking…' : prompt.setupRequired ? 'Turn on & sign in' : 'Verify & sign in'}
            </button>
            <div className="flex items-center justify-between text-sm">
              {!prompt.setupRequired ? (
                <button type="button" onClick={() => { setUseBackup((b) => !b); setCode(''); setError('') }} className="inline-flex items-center gap-1 text-blue-700 hover:underline">
                  <KeyRound className="h-3.5 w-3.5" /> {useBackup ? 'Use authenticator code' : 'Use a backup code'}
                </button>
              ) : <span />}
              <button type="button" onClick={onCancel} className="text-gray-500 hover:underline">Cancel</button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
