'use client'

// Unified public verification page (Session 134). Opened by scanning ANY QR (ID card / transcript / admit
// card). The QR carries only an opaque code: /verify/?c=<code>. No student or DB id is ever in the URL.

import { useSearchParams } from 'next/navigation'
import { Suspense, useEffect, useState } from 'react'
import { api } from '@/lib/api'
import { photoUrl } from '@/lib/photo'
import { BadgeCheck, ShieldAlert, CheckCircle2, XCircle, ShieldCheck } from 'lucide-react'
import {
  COLLEGE_ADDRESS, COLLEGE_NAME, partText, totalText, useCollegeLogo, type TranscriptData,
} from '@/components/transcript/TranscriptGenerator'

/* eslint-disable @typescript-eslint/no-explicit-any */
type Result = { verified: boolean; kind?: string; message?: string } & Record<string, any>

function Shell({ title, children }: { title: string; children: React.ReactNode }) {
  const logoSrc = useCollegeLogo()
  return (
    <div className="min-h-screen bg-gradient-to-b from-blue-50 to-slate-100 px-4 py-8">
      <div className="mx-auto max-w-xl">
        <div className="overflow-hidden rounded-2xl border-2 border-blue-900 bg-white shadow-lg">
          <div className="border-b-2 border-blue-900 bg-gradient-to-b from-blue-100 to-blue-50 px-4 py-5 text-center">
            <div className="flex items-center justify-center gap-3">
              {logoSrc && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={logoSrc} alt="Logo" className="h-14 w-14 object-contain" />
              )}
              <div>
                <h1 className="font-serif text-lg font-bold leading-tight text-blue-900 sm:text-xl">{COLLEGE_NAME}</h1>
                <p className="text-xs text-gray-600">{COLLEGE_ADDRESS}</p>
              </div>
            </div>
            <p className="mt-3 inline-flex items-center gap-1 rounded-full bg-blue-900 px-4 py-0.5 text-xs font-bold tracking-[0.2em] text-white">
              <ShieldCheck className="h-3.5 w-3.5" /> {title}
            </p>
          </div>
          <div className="p-5">{children}</div>
        </div>
        <p className="mt-4 text-center text-xs text-gray-500">Verified by the {COLLEGE_NAME} system.</p>
      </div>
    </div>
  )
}

function NotValid({ message }: { message?: string }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-amber-300 bg-amber-50 p-6 text-center">
      <ShieldAlert className="h-12 w-12 text-amber-600" />
      <p className="text-base font-semibold text-amber-900">{message || 'This QR code is not valid.'}</p>
    </div>
  )
}

function IdResult({ d }: { d: Result }) {
  const genuine = d.active !== false && d.expired !== true
  const niceExpire = d.expire_date ? new Date(d.expire_date + 'T00:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : ''
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        {d.photo_path ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photoUrl(d.photo_path)} alt={d.name} className="h-20 w-20 rounded-lg border-2 border-blue-900 object-cover" />
        ) : null}
        <div>
          <p className="text-lg font-bold text-gray-900">{d.name}</p>
          <p className="text-sm text-gray-500">{d.role_label}{d.identifier ? ` · ${d.identifier}` : ''}</p>
          {d.detail && <p className="text-sm text-gray-500">{d.detail}</p>}
          {d.session && <p className="text-xs text-gray-400">Session {d.session}</p>}
        </div>
      </div>
      <div className={`flex items-center gap-3 rounded-xl p-4 ${genuine ? 'border border-green-300 bg-green-50' : 'border border-amber-300 bg-amber-50'}`}>
        {genuine ? <CheckCircle2 className="h-8 w-8 text-green-600" /> : <XCircle className="h-8 w-8 text-amber-600" />}
        <div>
          <p className={`font-bold ${genuine ? 'text-green-800' : 'text-amber-800'}`}>
            {genuine ? 'Genuine ID card' : d.expired ? 'Card expired' : 'No longer active'}
          </p>
          <p className={`text-sm ${genuine ? 'text-green-700' : 'text-amber-700'}`}>
            {genuine ? `Verified against college records${d.as_of ? ` on ${d.as_of}` : ''}.${niceExpire ? ` Valid till ${niceExpire}.` : ''}`
              : (d.message || (d.expired ? `This ID card expired${niceExpire ? ` on ${niceExpire}` : ''}.` : 'This card holder is no longer active.'))}
          </p>
        </div>
      </div>
      {d.blood_group && <p className="text-center text-sm text-gray-500">Blood group: <span className="font-medium text-gray-700">{d.blood_group}</span></p>}
    </div>
  )
}

function AdmitResult({ d }: { d: Result }) {
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        {d.photo_path ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photoUrl(d.photo_path)} alt={d.name} className="h-20 w-16 rounded-md border-2 border-blue-900 object-cover" />
        ) : null}
        <div>
          <p className="text-lg font-bold text-gray-900">{d.name}</p>
          <p className="text-sm text-gray-500">{d.class}{d.group ? ` · ${d.group}` : ''}</p>
          <p className="text-xs text-gray-400">{d.exam_name} {d.year}</p>
        </div>
      </div>
      <dl className="grid grid-cols-1 gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
        <div className="flex gap-1"><dt className="font-semibold text-blue-900">Father:</dt><dd className="text-gray-800">{d.father_name || 'N/A'}</dd></div>
        <div className="flex gap-1"><dt className="font-semibold text-blue-900">Mother:</dt><dd className="text-gray-800">{d.mother_name || 'N/A'}</dd></div>
      </dl>
      <div className={`flex items-center gap-3 rounded-xl p-4 ${d.fee_paid ? 'border border-green-300 bg-green-50' : 'border border-red-300 bg-red-50'}`}>
        {d.fee_paid ? <CheckCircle2 className="h-8 w-8 text-green-600" /> : <XCircle className="h-8 w-8 text-red-600" />}
        <div>
          <p className={`font-bold ${d.fee_paid ? 'text-green-800' : 'text-red-800'}`}>
            {d.fee_paid ? 'Exam Fee Paid' : (d.due > 0 ? `Exam Fee Due — ৳${d.due}` : 'Exam Fee Not Paid')}
          </p>
          {!d.fee_paid && d.will_pay_within && <p className="text-sm font-semibold text-red-700">Will pay within: {d.will_pay_within}</p>}
          {d.fee_paid && <p className="text-sm text-green-700">No dues remaining.</p>}
        </div>
      </div>
    </div>
  )
}

function TranscriptResult({ t }: { t: TranscriptData & Record<string, any> }) {
  const rows: [string, string][] = [
    ["Father's Name", t.father_name || 'N/A'], ["Mother's Name", t.mother_name || 'N/A'],
    ['Class', t.class], ['Group', t.group || 'N/A'],
    ['Academic Session', t.academic_session || 'N/A'], ['Exam', `${t.exam_name} ${t.year}`],
  ]
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3 rounded-xl border border-green-300 bg-green-50 p-3">
        <BadgeCheck className="h-9 w-9 shrink-0 text-green-600" />
        <div><p className="font-bold text-green-800">Verified Transcript</p><p className="text-xs text-green-700">Authentic and issued by the college.</p></div>
      </div>
      <div className="flex items-center gap-4">
        {t.photo_path ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photoUrl(t.photo_path)} alt={t.name} className="h-24 w-20 shrink-0 rounded-md border-2 border-blue-900 object-cover" />
        ) : null}
        <div className="min-w-0"><p className="text-lg font-bold text-gray-900">{t.name}</p><p className="font-mono text-sm text-gray-600">Roll / ID: {t.student_id}</p></div>
      </div>
      <dl className="grid grid-cols-1 gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
        {rows.map(([k, v]) => <div key={k} className="flex gap-1"><dt className="font-semibold text-blue-900">{k}:</dt><dd className="text-gray-800">{v}</dd></div>)}
      </dl>
      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded-lg bg-blue-900 p-2 text-white"><p className="text-[10px] font-semibold uppercase">GPA</p><p className="text-xl font-bold">{t.overall_gpa.toFixed(2)}</p></div>
        <div className="rounded-lg bg-blue-900 p-2 text-white"><p className="text-[10px] font-semibold uppercase">Grade</p><p className="text-xl font-bold">{t.overall_grade}</p></div>
        <div className="rounded-lg border border-blue-200 bg-blue-50 p-2"><p className="text-[10px] font-semibold uppercase text-blue-900">Without Opt.</p><p className="text-xl font-bold text-gray-900">{t.gpa_without_optional.toFixed(2)}</p></div>
      </div>
      <div className="overflow-x-auto rounded-lg border border-slate-300">
        <table className="w-full text-xs sm:text-sm">
          <thead className="bg-blue-900 text-white"><tr>
            <th className="px-1.5 py-1.5 text-left">Subject</th><th className="px-1 py-1.5">CQ</th><th className="px-1 py-1.5">MCQ</th><th className="px-1 py-1.5">Prac.</th><th className="px-1 py-1.5">Total</th><th className="px-1 py-1.5">Grade</th><th className="px-1 py-1.5">GP</th>
          </tr></thead>
          <tbody>
            {t.subjects.map((s, i) => (
              <tr key={`${s.subject}-${i}`} className="border-t border-slate-200 even:bg-blue-50">
                <td className="px-1.5 py-1.5 font-medium">{s.subject}{s.code && <span className="ml-1 text-[10px] text-gray-500">({s.code})</span>}{s.is_optional && <span className="block text-[10px] font-semibold text-blue-700">Optional</span>}</td>
                <td className="px-1 py-1.5 text-center">{partText(s.parts?.cq)}</td>
                <td className="px-1 py-1.5 text-center">{partText(s.parts?.mcq)}</td>
                <td className="px-1 py-1.5 text-center">{partText(s.parts?.practical)}</td>
                <td className="px-1 py-1.5 text-center font-semibold">{totalText(s)}</td>
                <td className="px-1 py-1.5 text-center font-semibold">{s.grade}</td>
                <td className="px-1 py-1.5 text-center">{s.gpa.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function TITLE(kind?: string) {
  return kind === 'transcript' ? 'TRANSCRIPT VERIFICATION' : kind === 'admit' ? 'ADMIT CARD VERIFICATION' : 'ID CARD VERIFICATION'
}

function VerifyContent() {
  const search = useSearchParams()
  const [data, setData] = useState<Result | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const c = search.get('c')
    if (!c) { const tm = setTimeout(() => { setError('This QR code is not valid.'); setLoading(false) }, 0); return () => clearTimeout(tm) }
    api.get<{ data: Result }>(`/public/verify?c=${encodeURIComponent(c)}`)
      .then((res) => setData(res.data))
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Verification failed'))
      .finally(() => setLoading(false))
  }, [search])

  return (
    <Shell title={TITLE(data?.kind)}>
      {loading && <p className="py-8 text-center text-gray-500">Verifying…</p>}
      {!loading && error && <NotValid message={error} />}
      {data && !data.verified && <NotValid message={data.message} />}
      {data && data.verified && data.kind === 'id' && <IdResult d={data} />}
      {data && data.verified && data.kind === 'admit' && <AdmitResult d={data} />}
      {data && data.verified && data.kind === 'transcript' && <TranscriptResult t={data as any} />}
    </Shell>
  )
}

export default function UnifiedVerifyPage() {
  return (
    <Suspense fallback={<div className="p-6 text-center">Loading…</div>}>
      <VerifyContent />
    </Suspense>
  )
}
