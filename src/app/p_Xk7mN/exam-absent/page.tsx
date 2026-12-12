'use client'

// Admin › Internal Exam Management › Absent Students (Session 132).
// Admin marks students absent for an exam + subject. Students are found by ID / name / mobile / father's
// number, or filtered to those with a payment due. An absent student can't be given marks by the teacher.

import { useEffect, useMemo, useState } from 'react'
import { PanelLayout } from '@/components/layout'
import { Button, Card, CardContent, Select, Input } from '@/components/ui'
import { api } from '@/lib/api'
import { useExamNames } from '@/lib/catalog'
import { Search, UserX, UserCheck, Loader2 } from 'lucide-react'

interface PickRow { id: number; student_id: string; name: string; section?: string; student_group?: string; mobile?: string; father_name?: string; has_due?: boolean; exam_due?: number | null; tuition_due?: number | null; is_absent?: boolean }
interface AbsentRow { id: number; subject: string; note?: string | null; student_db_id: number; student_id: string; name: string; section?: string; father_name?: string }

const CLASSES = [{ value: '11th', label: '11th' }, { value: '12th', label: '12th' }]
const YEARS = Array.from({ length: 6 }, (_, i) => ({ value: String(2024 + i), label: String(2024 + i) }))
// Payment categories (match backend DUES_FILTERS). Lets the admin pick students by any due type.
const DUE_FILTERS = [
  { value: 'all', label: 'All (no payment filter)' },
  { value: 'any_due', label: 'Any due' },
  { value: 'tuition_due', label: 'Tuition fee due' },
  { value: 'exam_due', label: 'Exam fee due' },
  { value: 'all_paid', label: 'All dues paid' },
  { value: 'exam_paid', label: 'Exam fee paid' },
  { value: 'tuition_paid', label: 'Tuition fee clear' },
]
const GROUPS = [
  { value: '', label: 'All groups' },
  { value: 'Science', label: 'Science' },
  { value: 'Business Studies', label: 'Business Studies' },
  { value: 'Humanities', label: 'Humanities' },
]
const ALL_SUBJECTS = '*' // sentinel: mark/remove absence across every subject of the exam

export default function ExamAbsentPage() {
  const EXAM_NAMES = useExamNames()
  const [year, setYear] = useState(String(new Date().getFullYear()))
  const [cls, setCls] = useState('')
  const [examName, setExamName] = useState('')
  const [subject, setSubject] = useState('')
  const [subjects, setSubjects] = useState<string[]>([])
  const [q, setQ] = useState('')
  const [dueFilter, setDueFilter] = useState('all')
  const [group, setGroup] = useState('')
  const [rows, setRows] = useState<PickRow[]>([])
  const [absents, setAbsents] = useState<AbsentRow[]>([])
  const [codes, setCodes] = useState('') // quick add: Student IDs, comma / space / new line separated
  const [codesNote, setCodesNote] = useState('')
  const [absentQ, setAbsentQ] = useState('') // search inside the "Already absent" list
  const [sel, setSel] = useState<Set<number>>(new Set())
  const [note, setNote] = useState('')
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  // Session 140: admin toggle — show absent students (locked) or hide them on teacher/EC mark-entry pages.
  const [absentVis, setAbsentVis] = useState<'show' | 'hide'>('show')
  const [visSaving, setVisSaving] = useState(false)
  useEffect(() => {
    api.get<{ data: { setting_key: string; setting_value: string }[] }>('/admin/settings')
      .then((r) => {
        const row = (r.data || []).find((s) => s.setting_key === 'teacher_absent_visibility')
        if (row) setAbsentVis(row.setting_value === 'hide' ? 'hide' : 'show')
      }).catch(() => {})
  }, [])
  const saveVis = async (v: 'show' | 'hide') => {
    setAbsentVis(v); setVisSaving(true); setMsg(null)
    try {
      await api.put('/admin/settings/teacher_absent_visibility', { setting_value: v })
      setMsg({ ok: true, text: v === 'hide' ? 'Absent students will now be HIDDEN on teacher/EC mark-entry pages.' : 'Absent students will now be SHOWN (locked) on teacher/EC mark-entry pages.' })
    } catch (e: unknown) { setMsg({ ok: false, text: e instanceof Error ? e.message : 'Could not save setting' }) }
    finally { setVisSaving(false) }
  }

  const examOptions = cls ? (EXAM_NAMES[cls] || []).map((e) => ({ value: e, label: e })) : []
  const ready = year && cls && examName

  const loadSubjects = (y: string, c: string, e: string) => {
    if (!y || !c || !e) { setSubjects([]); return }
    api.get<{ data: { subjects: string[] } }>(`/admin/exam-absents/subjects?year=${y}&class=${c}&exam_name=${encodeURIComponent(e)}`)
      .then((r) => setSubjects(r.data.subjects || [])).catch(() => setSubjects([]))
  }
  const loadAbsents = (subj = subject) => {
    if (!ready || !subj) { setAbsents([]); return }
    // "All subjects" → list every subject's absences (no subject filter).
    const sp = subj === ALL_SUBJECTS ? '' : `&subject=${encodeURIComponent(subj)}`
    api.get<{ data: { absents: AbsentRow[] } }>(`/admin/exam-absents?year=${year}&class=${cls}&exam_name=${encodeURIComponent(examName)}${sp}`)
      .then((r) => setAbsents(r.data.absents || [])).catch(() => setAbsents([]))
  }
  const loadStudents = async () => {
    if (!cls) { setMsg({ ok: false, text: 'Select a class first.' }); return }
    setLoading(true); setMsg(null); setSel(new Set())
    try {
      const u = `/admin/exam-absents/students?year=${year}&class=${cls}&exam_name=${encodeURIComponent(examName)}&subject=${encodeURIComponent(subject)}&q=${encodeURIComponent(q)}&due_filter=${dueFilter}&group=${encodeURIComponent(group)}`
      const r = await api.get<{ data: { students: PickRow[] } }>(u)
      setRows(r.data.students || [])
      loadAbsents()
    } catch (e: unknown) { setMsg({ ok: false, text: e instanceof Error ? e.message : 'Could not load' }) }
    finally { setLoading(false) }
  }

  const toggle = (id: number) => setSel((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n })
  const selectable = useMemo(() => rows.filter((r) => !r.is_absent), [rows])

  const codeList = codes.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean)
  // Mark absent by typed Student IDs, in the subject chosen above (a single subject or All subjects).
  const markAbsentByIds = async () => {
    if (!examName) { setMsg({ ok: false, text: 'Choose year, class and exam first.' }); return }
    if (!subject) { setMsg({ ok: false, text: 'Choose a subject (or All subjects) above.' }); return }
    if (!codeList.length) { setMsg({ ok: false, text: 'Type at least one Student ID.' }); return }
    const where = subject === ALL_SUBJECTS ? 'ALL subjects' : subject
    if (!window.confirm(`Mark ${codeList.length} student ID(s) ABSENT in ${where} of ${examName} (${cls}, ${year})?`)) return
    setBusy(true); setMsg(null)
    try {
      const r = await api.post<{ message: string; data: { not_found: string[] } }>('/admin/exam-absents', { year, class: cls, exam_name: examName, subject, student_codes: codeList, note: codesNote })
      const nf = r.data?.not_found || []
      setCodes(nf.join(', ')) // keep only the IDs that were not found, so they can be corrected
      await loadStudents() // clears the message, so set it after
      setMsg({ ok: nf.length === 0, text: r.message })
    } catch (e: unknown) { setMsg({ ok: false, text: e instanceof Error ? e.message : 'Failed' }) }
    finally { setBusy(false) }
  }
  const markAbsent = async () => {
    if (!subject) { setMsg({ ok: false, text: 'Choose a subject.' }); return }
    if (!sel.size) { setMsg({ ok: false, text: 'Select at least one student.' }); return }
    setBusy(true); setMsg(null)
    try {
      const r = await api.post<{ message: string }>('/admin/exam-absents', { year, class: cls, exam_name: examName, subject, student_ids: [...sel], note })
      setSel(new Set()); await loadStudents(); setMsg({ ok: true, text: r.message })
    } catch (e: unknown) { setMsg({ ok: false, text: e instanceof Error ? e.message : 'Failed' }) }
    finally { setBusy(false) }
  }
  // Rows of the "Already absent" list that match the search (ID, name, subject, note, father's name).
  const shownAbsents = useMemo(() => {
    const s = absentQ.trim().toLowerCase()
    if (!s) return absents
    return absents.filter((a) => `${a.student_id} ${a.name} ${a.subject} ${a.note || ''} ${a.father_name || ''}`.toLowerCase().includes(s))
  }, [absents, absentQ])
  // Mark only the rows found by the search present, each in its own subject.
  const markShownPresent = async () => {
    if (!shownAbsents.length) return
    if (!window.confirm(`Mark the ${shownAbsents.length} absence(s) found by the search as PRESENT? Marks can then be entered.`)) return
    setBusy(true); setMsg(null)
    try {
      const bySubj = new Map<string, number[]>()
      shownAbsents.forEach((a) => { if (a.student_db_id) bySubj.set(a.subject, [...(bySubj.get(a.subject) || []), a.student_db_id]) })
      for (const [subj, ids] of bySubj) {
        await api.delete('/admin/exam-absents', { year, class: cls, exam_name: examName, subject: subj, student_ids: [...new Set(ids)] })
      }
      const n = shownAbsents.length; setAbsentQ(''); await loadStudents()
      setMsg({ ok: true, text: `Marked present (${n}) — marks can now be entered for them.` })
    } catch (e: unknown) { setMsg({ ok: false, text: e instanceof Error ? e.message : 'Failed' }) }
    finally { setBusy(false) }
  }
  const removeAbsent = async (ids: number[], subj: string = subject) => {
    if (!ids.length) return
    const who = ids.length === 1 ? 'this student' : `${ids.length} students`
    const where = subj === ALL_SUBJECTS ? 'every subject of this exam' : subj
    if (!window.confirm(`Mark ${who} as PRESENT in ${where}? Marks can then be entered.`)) return
    setBusy(true); setMsg(null)
    try {
      await api.delete('/admin/exam-absents', { year, class: cls, exam_name: examName, subject: subj, student_ids: ids })
      await loadStudents(); setMsg({ ok: true, text: 'Marked present — marks can now be entered for them.' })
    } catch (e: unknown) { setMsg({ ok: false, text: e instanceof Error ? e.message : 'Failed' }) }
    finally { setBusy(false) }
  }

  const inputCls = 'h-10 rounded-lg border border-gray-300 bg-white px-3 text-sm focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-200'

  return (
    <PanelLayout role="admin" title="Absent Students">
      <div className="mx-auto max-w-5xl space-y-4">
        <p className="rounded-lg bg-blue-50 px-4 py-3 text-sm text-blue-900">
          Mark students absent for an exam subject. A student marked absent here <b>cannot be given marks</b> by the
          subject teacher. Find students by ID, name, mobile or father&apos;s number, or show only those with a payment due.
        </p>
        {msg && <p className={`rounded-lg px-3 py-2 text-sm ${msg.ok ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-700'}`}>{msg.text}</p>}

        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-3 pt-6">
            <div>
              <h3 className="font-semibold text-gray-900">Absent students on teacher pages</h3>
              <p className="text-sm text-gray-600">On the teacher / exam-controller Upload &amp; Update Result pages, should students marked absent appear in the list (locked, no marks) or be hidden entirely?</p>
            </div>
            <div className="flex overflow-hidden rounded-lg border border-gray-300">
              <button type="button" disabled={visSaving} onClick={() => saveVis('show')}
                className={`px-4 py-2 text-sm font-medium ${absentVis === 'show' ? 'bg-blue-600 text-white' : 'bg-white text-gray-700 hover:bg-gray-50'}`}>Show (locked)</button>
              <button type="button" disabled={visSaving} onClick={() => saveVis('hide')}
                className={`border-l border-gray-300 px-4 py-2 text-sm font-medium ${absentVis === 'hide' ? 'bg-blue-600 text-white' : 'bg-white text-gray-700 hover:bg-gray-50'}`}>Hide</button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-4 pt-6">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Select label="Year" options={YEARS} value={year} onChange={(e) => { setYear(e.target.value); loadSubjects(e.target.value, cls, examName) }} />
              <Select label="Class" options={CLASSES} value={cls} placeholder="Select class"
                onChange={(e) => { setCls(e.target.value); setExamName(''); setSubjects([]); setSubject('') }} />
              <Select label="Exam" options={examOptions} value={examName} placeholder={cls ? 'Select exam' : 'Select class first'} disabled={!cls}
                onChange={(e) => { setExamName(e.target.value); setSubject(''); loadSubjects(year, cls, e.target.value) }} />
              <Select label="Subject" options={subjects.length ? [{ value: ALL_SUBJECTS, label: 'All subjects' }, ...subjects.map((s) => ({ value: s, label: s }))] : []} value={subject} placeholder={subjects.length ? 'Select subject' : 'Pick exam first'} disabled={!subjects.length}
                onChange={(e) => { setSubject(e.target.value); loadAbsents(e.target.value) }} />
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-[220px] flex-1">
                <label className="mb-1 block text-sm font-medium text-gray-700">Find students</label>
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                  <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && loadStudents()}
                    placeholder="ID, name, mobile, father's number" className={`${inputCls} w-full pl-9`} />
                </div>
              </div>
              <Select label="Payment category" options={DUE_FILTERS} value={dueFilter} onChange={(e) => setDueFilter(e.target.value)} />
              <Select label="Group" options={GROUPS} value={group} onChange={(e) => setGroup(e.target.value)} />
              <Button onClick={loadStudents} disabled={loading || !cls} className="mb-0.5">
                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />} Find
              </Button>
            </div>
            {(dueFilter === 'exam_due' || dueFilter === 'exam_paid' || dueFilter === 'all_paid') && !examName && (
              <p className="text-xs text-amber-600">Pick an Exam above for exam-fee categories to be accurate.</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-3 pt-6">
            <div>
              <h3 className="font-semibold text-gray-900">Mark absent by Student ID</h3>
              <p className="text-sm text-gray-500">
                Type or paste Student IDs (comma, space or one per line). They are marked absent in{' '}
                <b>{!subject ? 'the subject chosen above' : subject === ALL_SUBJECTS ? 'ALL subjects' : subject}</b>
                {examName ? ` of ${examName} (${cls}, ${year})` : ''}. Pick &ldquo;All subjects&rdquo; or one subject in the Subject box above.
              </p>
            </div>
            <textarea value={codes} onChange={(e) => setCodes(e.target.value)} rows={2} aria-label="Student IDs to mark absent"
              placeholder="e.g. 271001, 271002, 271015" className={`${inputCls} h-auto w-full py-2`} />
            <div className="flex flex-wrap items-end gap-3">
              <input value={codesNote} onChange={(e) => setCodesNote(e.target.value)} placeholder="Note (optional)" aria-label="Note for these absences"
                className={`${inputCls} min-w-[200px] flex-1`} />
              <Button onClick={markAbsentByIds} disabled={busy || !subject || !codeList.length}>
                <UserX className="mr-1 h-4 w-4" />Mark {codeList.length || ''} absent{subject === ALL_SUBJECTS ? ' (all subjects)' : ''}
              </Button>
            </div>
          </CardContent>
        </Card>

        {rows.length > 0 && (
          <Card>
            <CardContent className="space-y-3 pt-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold text-gray-900">Students <span className="text-sm font-normal text-gray-500">({selectable.length} selectable)</span></h3>
                <div className="flex items-center gap-2">
                  <Input label="" placeholder="Note / date (optional)" value={note} onChange={(e) => setNote(e.target.value)} className="h-9" />
                  <Button onClick={markAbsent} disabled={busy || !sel.size || !subject}>
                    <UserX className="h-4 w-4" /> Mark absent ({sel.size})
                  </Button>
                </div>
              </div>
              {!subject && <p className="text-sm text-amber-700">Choose a subject above to mark absence.</p>}
              <div className="max-h-[420px] overflow-auto rounded-lg border border-gray-200">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500">
                    <tr>
                      <th className="w-10 px-3 py-2"><input type="checkbox" checked={selectable.length > 0 && selectable.every((r) => sel.has(r.id))}
                        onChange={(e) => setSel(e.target.checked ? new Set(selectable.map((r) => r.id)) : new Set())} /></th>
                      <th className="px-3 py-2">Student</th><th className="px-3 py-2">Father</th><th className="px-3 py-2">Mobile</th><th className="px-3 py-2">Due</th><th className="px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {rows.map((r) => (
                      <tr key={r.id} className={`${r.is_absent ? 'bg-red-50' : sel.has(r.id) ? 'bg-blue-50' : ''} ${!r.is_absent ? 'cursor-pointer hover:bg-blue-50' : ''}`} onClick={() => !r.is_absent && toggle(r.id)}>
                        <td className="px-3 py-2">{!r.is_absent && <input type="checkbox" checked={sel.has(r.id)} onChange={() => toggle(r.id)} onClick={(e) => e.stopPropagation()} />}</td>
                        <td className="px-3 py-2"><span className="font-medium text-gray-900">{r.name}</span><span className="block text-xs text-gray-500">{r.student_id}{r.section ? ` · ${r.section}` : ''}{r.student_group ? ` · ${r.student_group}` : ''}</span></td>
                        <td className="px-3 py-2 text-gray-600">{r.father_name || '—'}</td>
                        <td className="px-3 py-2 text-gray-600">{r.mobile || '—'}</td>
                        <td className="px-3 py-2">{r.has_due ? (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-800" title={`${r.tuition_due ? `Tuition ${r.tuition_due}` : ''}${r.tuition_due && r.exam_due ? ' · ' : ''}${r.exam_due ? `Exam ${r.exam_due}` : ''}`.trim() || 'Due'}>
                            Due{(r.tuition_due || r.exam_due) ? ` ৳${Number(r.tuition_due || 0) + Number(r.exam_due || 0)}` : ''}
                          </span>
                        ) : <span className="text-xs text-gray-400">—</span>}</td>
                        <td className="px-3 py-2">{r.is_absent ? <span className="rounded bg-red-100 px-1.5 py-0.5 text-xs font-medium text-red-700">Absent</span> : <span className="text-xs text-gray-400">—</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        )}

        {subject && absents.length > 0 && (
          <Card>
            <CardContent className="space-y-3 pt-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold text-gray-900">Already absent {subject === ALL_SUBJECTS ? '(all subjects)' : `in ${subject}`} <span className="text-sm font-normal text-gray-500">({absentQ.trim() ? `${shownAbsents.length} of ${absents.length}` : absents.length})</span></h3>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                    <input value={absentQ} onChange={(e) => setAbsentQ(e.target.value)} aria-label="Find in absent list"
                      placeholder={subject === ALL_SUBJECTS ? 'Find: ID, name, subject…' : 'Find: ID, name, note…'}
                      className="w-56 rounded-lg border border-gray-300 py-1.5 pl-8 pr-2 text-sm" />
                  </div>
                  {absentQ.trim() ? (
                    <Button size="sm" variant="outline" onClick={markShownPresent} disabled={busy || !shownAbsents.length}>
                      <UserCheck className="mr-1 h-4 w-4" />Mark found present ({shownAbsents.length})
                    </Button>
                  ) : (
                    <Button size="sm" variant="outline" onClick={() => removeAbsent([...new Set(absents.map((a) => a.student_db_id).filter(Boolean))])} disabled={busy}>
                      <UserCheck className="mr-1 h-4 w-4" />Mark all present
                    </Button>
                  )}
                </div>
              </div>
              <div className="overflow-auto rounded-lg border border-gray-200">
                <table className="w-full text-sm">
                  <thead className="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500"><tr><th className="px-3 py-2">Student</th>{subject === ALL_SUBJECTS && <th className="px-3 py-2">Subject</th>}<th className="px-3 py-2">Note</th><th className="px-3 py-2"></th></tr></thead>
                  <tbody className="divide-y divide-gray-100">
                    {shownAbsents.length === 0 && (
                      <tr><td colSpan={4} className="px-3 py-4 text-center text-gray-500">No absent student matches &ldquo;{absentQ}&rdquo;.</td></tr>
                    )}
                    {shownAbsents.map((a) => (
                      <tr key={a.id}>
                        <td className="px-3 py-2"><span className="font-medium text-gray-900">{a.name}</span><span className="block text-xs text-gray-500">{a.student_id}</span></td>
                        {subject === ALL_SUBJECTS && <td className="px-3 py-2 text-gray-700">{a.subject}</td>}
                        <td className="px-3 py-2 text-gray-600">{a.note || '—'}</td>
                        <td className="px-3 py-2 text-right">
                          <Button size="sm" variant="outline" onClick={() => removeAbsent([a.student_db_id], a.subject)} disabled={busy}>
                            <UserCheck className="mr-1 h-4 w-4 text-green-600" />Mark present
                          </Button>
                        </td>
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
