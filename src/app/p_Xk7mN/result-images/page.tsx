'use client'

// Admin / Exam Controller › Result Images (Session 123). Every teacher's result-sheet pictures (uploaded from
// the mobile app), filterable by year, class, exam, subject and teacher. Admin can delete.
// Session 25: admin and exam controller can also upload a result picture here for ANY subject (not just
// their own), choosing year + class + exam + any configured subject.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { PanelLayout } from '@/components/layout'
import { Card, CardContent } from '@/components/ui'
import { AuthImage, ImagePicker, ImageViewer } from '@/components/media/PrivateImages'
import { useAuth } from '@/contexts/AuthContext'
import { api } from '@/lib/api'
import { isAdminUser } from '@/lib/permissions'
import { useExamNames } from '@/lib/catalog'

interface Pic { id: number; user_id: number; teacher: string | null; year: number; class: string; exam_name: string; subject: string; note: string | null; created_at: string }
interface SubjectItem { key: string; label: string; subject_name: string; paper_name: string | null }
const sel = 'h-10 rounded-lg border border-gray-300 bg-white px-2 text-sm focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-200'
const inputCls = 'h-11 w-full rounded-lg border border-gray-300 bg-white px-3 text-base focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-200'
const when = (s: string) => { const d = new Date(s.replace(' ', 'T')); return isNaN(d.getTime()) ? s : d.toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) }
const uniq = (a: string[]) => Array.from(new Set(a.filter(Boolean))).sort((x, y) => x.localeCompare(y, undefined, { numeric: true }))

export default function ResultImagesPage() {
  const { user } = useAuth()
  const admin = isAdminUser(user)
  const EXAM_NAMES = useExamNames()
  const thisYear = new Date().getFullYear()
  const [pics, setPics] = useState<Pic[]>([])
  const [f, setF] = useState({ year: '', class: '', exam: '', subject: '', teacher: '' })
  const [viewing, setViewing] = useState<Pic | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  // Upload form (admin / exam controller — any subject)
  const [uYear, setUYear] = useState(String(thisYear))
  const [uClass, setUClass] = useState('')
  const [uExam, setUExam] = useState('')
  const [subjects, setSubjects] = useState<SubjectItem[]>([])
  const [uSubject, setUSubject] = useState('')
  const [note, setNote] = useState('')
  const [progress, setProgress] = useState('')

  const load = useCallback(() => api.get<{ data: Pic[] }>('/result-images').then((r) => setPics(r.data))
    .catch((e: unknown) => setMsg({ ok: false, text: e instanceof Error ? e.message : 'Could not load' })), [])
  useEffect(() => { load() }, [load])

  // All subjects configured for the chosen exam (as_ec=1 lifts the teacher-only filter for an exam controller;
  // a pure admin is unrestricted on the server regardless).
  useEffect(() => {
    if (!uYear || !uClass || !uExam) return
    let alive = true
    api.get<{ data: { subjects: SubjectItem[] } }>(`/teacher/results/exam-subjects?year=${uYear}&class=${encodeURIComponent(uClass)}&exam_name=${encodeURIComponent(uExam)}&as_ec=1`)
      .then((r) => { if (alive) setSubjects(r.data.subjects || []) })
      .catch((e: unknown) => { if (alive) setMsg({ ok: false, text: e instanceof Error ? e.message : 'Could not load subjects' }) })
    return () => { alive = false }
  }, [uYear, uClass, uExam])

  const subjectValue = (s: SubjectItem) => (s.paper_name ? `${s.subject_name} - ${s.paper_name}` : s.subject_name)
  const ready = !!(uYear && uClass && uExam && uSubject)
  const years = [thisYear + 1, thisYear, thisYear - 1, thisYear - 2]

  const upload = async (files: File[]) => {
    if (!ready) { setMsg({ ok: false, text: 'Choose year, class, exam and subject first.' }); return }
    let done = 0
    setMsg(null)
    for (const file of files) {
      setProgress(`Uploading ${done + 1} of ${files.length}…`)
      const fd = new FormData()
      fd.append('year', uYear); fd.append('class', uClass); fd.append('exam_name', uExam); fd.append('subject', uSubject)
      if (note.trim()) fd.append('note', note.trim())
      fd.append('image', file)
      try { await api.upload('/result-images', fd); done++ }
      catch (e: unknown) { setMsg({ ok: false, text: e instanceof Error ? e.message : 'Upload failed' }); break }
    }
    setProgress('')
    if (done) { setMsg({ ok: true, text: `${done} result picture(s) saved.` }); setNote(''); load() }
  }

  const opts = useMemo(() => ({
    year: uniq(pics.map((p) => String(p.year))), class: uniq(pics.map((p) => p.class)), exam: uniq(pics.map((p) => p.exam_name)),
    subject: uniq(pics.map((p) => p.subject)), teacher: uniq(pics.map((p) => p.teacher || '')),
  }), [pics])
  const shown = pics.filter((p) => (!f.year || String(p.year) === f.year) && (!f.class || p.class === f.class) && (!f.exam || p.exam_name === f.exam)
    && (!f.subject || p.subject === f.subject) && (!f.teacher || p.teacher === f.teacher))

  const remove = async (p: Pic) => {
    if (!confirm('Delete this result picture?')) return
    try { await api.delete(`/result-images/${p.id}`); setViewing(null); setMsg({ ok: true, text: 'Picture deleted' }); load() }
    catch (e: unknown) { setMsg({ ok: false, text: e instanceof Error ? e.message : 'Delete failed' }) }
  }

  const dd = (key: keyof typeof f, label: string, values: string[]) => (
    <select aria-label={label} value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value })} className={sel}>
      <option value="">All {label.toLowerCase()}</option>
      {values.map((v) => <option key={v} value={v}>{v}</option>)}
    </select>
  )

  return (
    <PanelLayout role="admin" title="Result Images">
      <div className="space-y-4">
        <p className="rounded-lg bg-blue-50 px-4 py-3 text-sm text-blue-900">Result-sheet pictures teachers took in the MJADC app. You can also add pictures here for any subject.</p>
        {msg && <p role="status" className={`rounded-lg px-3 py-2 text-sm ${msg.ok ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-700'}`}>{msg.text}</p>}

        <Card>
          <CardContent className="space-y-3 pt-6">
            <h3 className="font-semibold text-gray-900">Upload result picture (any subject)</h3>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <label className="text-sm font-medium text-gray-700">Year
                <select value={uYear} onChange={(e) => { setUYear(e.target.value); setUSubject('') }} className={`${inputCls} mt-1`}>
                  {years.map((y) => <option key={y} value={y}>{y}</option>)}
                </select>
              </label>
              <label className="text-sm font-medium text-gray-700">Class
                <select value={uClass} onChange={(e) => { setUClass(e.target.value); setUExam(''); setUSubject(''); setSubjects([]) }} className={`${inputCls} mt-1`}>
                  <option value="">Choose</option><option value="11th">11th</option><option value="12th">12th</option>
                </select>
              </label>
              <label className="text-sm font-medium text-gray-700">Exam
                <select value={uExam} onChange={(e) => { setUExam(e.target.value); setUSubject('') }} disabled={!uClass} className={`${inputCls} mt-1`}>
                  <option value="">{uClass ? 'Choose exam' : 'Choose class first'}</option>
                  {(EXAM_NAMES[uClass] || []).map((e) => <option key={e} value={e}>{e}</option>)}
                </select>
              </label>
              <label className="text-sm font-medium text-gray-700">Subject
                <select value={uSubject} onChange={(e) => setUSubject(e.target.value)} disabled={!uExam} className={`${inputCls} mt-1`}>
                  <option value="">{uExam ? (subjects.length ? 'Choose subject' : 'No subjects configured for this exam') : 'Choose exam first'}</option>
                  {subjects.map((s) => <option key={s.key} value={subjectValue(s)}>{s.label}</option>)}
                </select>
              </label>
            </div>
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={255} placeholder="Note (optional), e.g. Section A, page 1" aria-label="Note" className={inputCls} />
            <ImagePicker onFiles={upload} disabled={!ready || !!progress} />
            {!ready && <p className="text-center text-xs text-gray-500">Choose year, class, exam and subject to add pictures.</p>}
            {progress && <p className="text-center text-sm text-blue-700">{progress}</p>}
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-3 pt-6">
            <div className="flex flex-wrap gap-2">
              {dd('year', 'Years', opts.year)}{dd('class', 'Classes', opts.class)}{dd('exam', 'Exams', opts.exam)}
              {dd('subject', 'Subjects', opts.subject)}{dd('teacher', 'Teachers', opts.teacher)}
            </div>
            <p className="text-sm text-gray-600">Showing <b>{shown.length}</b> of {pics.length} picture(s)</p>
            {shown.length ? (
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                {shown.map((p) => (
                  <li key={p.id} className="overflow-hidden rounded-xl border border-gray-200">
                    <AuthImage path={`/result-images/file/${p.id}`} alt={p.subject} className="aspect-[3/4] w-full" onClick={() => setViewing(p)} />
                    <div className="p-2">
                      <p className="truncate text-sm font-medium text-gray-900">{p.subject}</p>
                      <p className="truncate text-xs text-gray-600">{p.teacher || '—'}</p>
                      <p className="truncate text-xs text-gray-500">{p.exam_name} {p.year} · {p.class}</p>
                      <p className="text-xs text-gray-400">{when(p.created_at)}</p>
                    </div>
                  </li>
                ))}
              </ul>
            ) : <p className="py-8 text-center text-sm text-gray-500">No result pictures{pics.length ? ' match these filters' : ' yet'}.</p>}
          </CardContent>
        </Card>
      </div>
      {viewing && (
        <ImageViewer
          path={`/result-images/file/${viewing.id}`}
          title={`${viewing.subject} — ${viewing.teacher || ''}`}
          subtitle={`${viewing.exam_name} ${viewing.year} · ${viewing.class}${viewing.note ? ' · ' + viewing.note : ''} · ${when(viewing.created_at)}`}
          filename={`result-${viewing.exam_name}-${viewing.year}-${viewing.subject}-${viewing.id}.jpg`.replace(/\s+/g, '-')}
          onClose={() => setViewing(null)}
          actions={admin ? <button type="button" onClick={() => remove(viewing)} className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white"><Trash2 className="h-4 w-4" /> Delete</button> : undefined}
        />
      )}
    </PanelLayout>
  )
}
