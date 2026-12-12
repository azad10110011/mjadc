'use client'

// Admin › Internal Exam Management › Upload Marks (bulk) — Session 34.
// Admin picks Year + Class + Exam + ANY exam-configured subject, then enters marks in the grid or
// downloads an Excel template, fills it and uploads it back. Saving uses the same API as teachers / EC
// (POST /teacher/results/upload, as_ec=1); admin entries go to the Exam Controller's review queue and
// admin may change marks at any stage. The admin's fee rule does not limit the admin's own entry.

import { useEffect, useMemo, useRef, useState } from 'react'
import * as XLSX from 'xlsx'
import { Download, FileSpreadsheet, Save, Upload, UserCheck } from 'lucide-react'
import { PanelLayout } from '@/components/layout'
import { Button, Card, CardContent, Select } from '@/components/ui'
import { calculateGradeFromParts, type SubjectPart } from '@/types'
import { useExamNames } from '@/lib/catalog'
import { api } from '@/lib/api'
import { applyWorkbook, templateWorkbook, type ImportResult, type MarkRow } from '@/lib/bulkMarks'

interface ExamSubjectItem { key: string; label: string; subject_id: number; subject_name: string; paper_name: string | null }
interface LoadedStudent {
  id?: number; student_id: string; name: string; student_group: string | null; class_roll: string | null
  status: string | null; admin_absent: boolean
  parts_data: Record<string, number> | null; absent_in: string[] | null
}
type Row = MarkRow & { status: string | null; db_id?: number }

const STATUS_LABEL: Record<string, string> = { draft: 'Draft', submitted: 'Submitted', approved: 'Approved', published: 'Published' }

export default function AdminUploadResultPage() {
  const EXAM_NAMES = useExamNames()
  const [year, setYear] = useState(String(new Date().getFullYear()))
  const [cls, setCls] = useState('')
  const [examName, setExamName] = useState('')
  const [subject, setSubject] = useState('')
  const [subjects, setSubjects] = useState<ExamSubjectItem[]>([])
  const [subjectsState, setSubjectsState] = useState<'idle' | 'loading' | 'error'>('idle')
  const [parts, setParts] = useState<SubjectPart[]>([])
  const [rows, setRows] = useState<Row[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [imp, setImp] = useState<Omit<ImportResult, 'rows'> | null>(null)
  const [dirty, setDirty] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const reset = () => { setRows(null); setParts([]); setImp(null); setDirty(false); setMsg(null) }

  useEffect(() => {
    if (!year || !cls || !examName) return
    let live = true
    const t = window.setTimeout(() => { if (live) { setSubjectsState('loading'); setSubjects([]); setSubject('') } }, 0)
    api.get<{ data: { subjects: ExamSubjectItem[] } }>(
      `/teacher/results/exam-subjects?year=${year}&class=${encodeURIComponent(cls)}&exam_name=${encodeURIComponent(examName)}&as_ec=1`,
    ).then((r) => { if (live) { setSubjects(r.data?.subjects || []); setSubjectsState('idle') } })
      .catch(() => { if (live) setSubjectsState('error') })
    return () => { live = false; window.clearTimeout(t) }
  }, [year, cls, examName])

  const selected = subjects.find((s) => s.key === subject)
  const years = Array.from({ length: 25 }, (_, i) => ({ value: String(2026 + i), label: String(2026 + i) }))

  const [presentBusy, setPresentBusy] = useState<string | null>(null)
  const markPresent = async (r: Row) => {
    if (!selected || !r.db_id) return
    if (dirty && !window.confirm('You have unsaved marks. Marking present reloads the list and discards them. Continue?')) return
    if (!window.confirm(`Mark ${r.name} (${r.student_id}) as present in ${selected.subject_name}? Marks can then be entered.`)) return
    setPresentBusy(r.student_id)
    try {
      await api.delete('/admin/exam-absents', { year, class: cls, exam_name: examName, subject: selected.subject_name, student_ids: [r.db_id] })
      await load()
      setMsg({ ok: true, text: `${r.name} marked present — marks can now be entered.` })
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Could not mark present' })
    } finally { setPresentBusy(null) }
  }

  const load = async () => {
    if (!selected) return
    setLoading(true); setMsg(null); setImp(null); setDirty(false)
    try {
      const qs = new URLSearchParams({
        year, class: cls, exam_name: examName, subject: selected.subject_name,
        subject_id: String(selected.subject_id), paper_name: selected.paper_name || '', as_ec: '1',
      })
      const r = await api.get<{ data: { students: LoadedStudent[]; part_configs: SubjectPart[] } }>(`/teacher/results/load-students?${qs}`)
      const cfg = r.data?.part_configs || []
      setParts(cfg)
      setRows((r.data?.students || []).map((s) => {
        const pd: Record<string, number> = {}
        cfg.forEach((p) => { pd[p.part_name] = Number(s.parts_data?.[p.part_name] ?? 0) || 0 })
        return {
          student_id: s.student_id, name: s.name, student_group: s.student_group, class_roll: s.class_roll,
          partsData: pd, absentIn: [...(s.absent_in || [])], admin_absent: !!s.admin_absent, status: s.status, db_id: s.id,
        }
      }))
    } catch (e) {
      setRows(null)
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Could not load students' })
    } finally { setLoading(false) }
  }

  const graded = useMemo(() => (rows || []).map((r) => {
    const total = parts.reduce((s, p) => s + (r.partsData[p.part_name] ?? 0), 0)
    const g = calculateGradeFromParts(r.partsData, parts, r.absentIn)
    return { ...r, total, grade: g.grade, gpa: g.points }
  }), [rows, parts])

  const setMark = (i: number, part: string, v: string, full: number) => {
    setRows((prev) => prev && prev.map((r, k) => (k !== i ? r : {
      ...r,
      partsData: { ...r.partsData, [part]: v === '' ? 0 : Math.min(full, Math.max(0, Number(v) || 0)) },
      absentIn: r.absentIn.filter((x) => x !== part),
    })))
    setDirty(true)
  }
  const toggleAbsent = (i: number, part: string) => {
    setRows((prev) => prev && prev.map((r, k) => (k !== i ? r : {
      ...r,
      partsData: { ...r.partsData, [part]: 0 },
      absentIn: r.absentIn.includes(part) ? r.absentIn.filter((x) => x !== part) : [...r.absentIn, part],
    })))
    setDirty(true)
  }

  const title = `${examName} · ${cls} · ${year} · ${selected?.label || ''}`
  const fileName = `Marks_${[cls, examName, selected?.label, year].join('_').replace(/[^\wঀ-৿-]+/g, '_')}`

  const downloadTemplate = () => {
    if (!rows) return
    XLSX.writeFile(templateWorkbook(rows, parts, `Marks — ${title}`), `${fileName}.xlsx`)
  }

  const onFile = async (f: File | undefined) => {
    if (fileRef.current) fileRef.current.value = ''
    if (!f || !rows) return
    setMsg(null)
    try {
      const res = applyWorkbook(await f.arrayBuffer(), rows, parts)
      setRows(res.rows.map((r, i) => ({ ...r, status: rows[i].status })))
      const { rows: _drop, ...info } = res
      void _drop
      setImp(info)
      if (res.filled) setDirty(true)
      setMsg({ ok: res.filled > 0, text: res.filled ? `${res.filled} student(s) filled from the file. Check the marks, then press Save.` : 'No marks were taken from the file.' })
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Could not read the file' })
    }
  }

  const save = async () => {
    if (!selected || !rows) return
    setSaving(true); setMsg(null)
    try {
      const r = await api.post<{ data: { message: string; saved_count: number } }>('/teacher/results/upload', {
        year, class: cls, exam_name: examName,
        subject: selected.subject_name, subject_id: selected.subject_id, paper_name: selected.paper_name,
        status: 'draft', as_ec: 1,
        marks: rows.filter((r) => !r.admin_absent).map((r) => ({ student_id: r.student_id, parts_data: r.partsData, absent_in: r.absentIn })),
      })
      setMsg({ ok: true, text: `${r.data?.message || 'Saved'} (${r.data?.saved_count ?? 0} student(s))` })
      setDirty(false)
      void load()
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Could not save' })
    } finally { setSaving(false) }
  }

  return (
    <PanelLayout role="admin" title="Upload Marks (Bulk)">
      <div className="space-y-4">
        <Card>
          <CardContent className="space-y-4 pt-6">
            <p className="text-sm text-gray-600">
              Choose the class, exam and any subject. Type the marks below, or download the Excel template, fill it and upload it.
            </p>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Select label="Year" options={years} value={year} onChange={(e) => { setYear(e.target.value); setSubject(''); reset() }} />
              <Select label="Class" options={[{ value: '11th', label: '11th' }, { value: '12th', label: '12th' }]} value={cls}
                onChange={(e) => { setCls(e.target.value); setExamName(''); setSubject(''); reset() }} placeholder="Select Class" />
              <Select label="Exam Name" options={(cls ? EXAM_NAMES[cls] || [] : []).map((x) => ({ value: x, label: x }))} value={examName}
                onChange={(e) => { setExamName(e.target.value); setSubject(''); reset() }}
                placeholder={cls ? 'Select Exam' : 'Select class first'} disabled={!cls} />
              <Select label="Subject" options={subjects.map((s) => ({ value: s.key, label: s.label }))} value={subject}
                onChange={(e) => { setSubject(e.target.value); reset() }}
                placeholder={!examName ? 'Select exam first' : subjectsState === 'loading' ? 'Loading…' : subjectsState === 'error' ? 'Could not load subjects' : subjects.length ? 'Select Subject' : 'No subjects configured for this exam'}
                disabled={!examName || subjectsState === 'loading' || !subjects.length} />
            </div>
            {examName && subjectsState === 'idle' && !subjects.length && (
              <p className="text-xs text-amber-700">No subjects are configured for this exam. Set them in Exam Paper Selection first.</p>
            )}
            <Button onClick={() => void load()} disabled={!selected || loading}>{loading ? 'Loading…' : 'Load Students'}</Button>
          </CardContent>
        </Card>

        {msg && <p role="status" className={`rounded-lg px-3 py-2 text-sm ${msg.ok ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-700'}`}>{msg.text}</p>}
        {imp && (imp.unknown.length > 0 || imp.errors.length > 0 || imp.skippedAbsent > 0 || imp.missingParts.length > 0) && (
          <div className="space-y-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            {imp.missingParts.length > 0 && <p>Columns not found in the file (left unchanged): <b>{imp.missingParts.join(', ')}</b></p>}
            {imp.skippedAbsent > 0 && <p>{imp.skippedAbsent} student(s) are marked absent by the admin for this exam — skipped.</p>}
            {imp.unknown.length > 0 && <p>Not in this list (not saved): {imp.unknown.slice(0, 30).join(', ')}{imp.unknown.length > 30 ? ` … +${imp.unknown.length - 30}` : ''}</p>}
            {imp.errors.length > 0 && (
              <div><p>Wrong cells (kept as they were):</p><ul className="ml-4 list-disc">{imp.errors.slice(0, 20).map((e) => <li key={e}>{e}</li>)}</ul>{imp.errors.length > 20 && <p>… +{imp.errors.length - 20} more</p>}</div>
            )}
          </div>
        )}

        {rows && (
          <Card>
            <CardContent className="space-y-3 pt-6">
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="secondary" onClick={downloadTemplate} disabled={!rows.length}><Download className="mr-2 h-4 w-4" /> Download Excel template</Button>
                <Button variant="secondary" onClick={() => fileRef.current?.click()} disabled={!rows.length}><Upload className="mr-2 h-4 w-4" /> Upload Excel</Button>
                <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => void onFile(e.target.files?.[0])} />
                <Button onClick={() => void save()} disabled={saving || !rows.length}><Save className="mr-2 h-4 w-4" /> {saving ? 'Saving…' : `Save marks (${rows.filter((r) => !r.admin_absent).length})`}</Button>
                {dirty && <span className="text-xs font-medium text-amber-700">Not saved yet</span>}
                <span className="ml-auto flex items-center gap-1 text-xs text-gray-500"><FileSpreadsheet className="h-4 w-4" /> {title}</span>
              </div>
              {!rows.length ? <p className="py-6 text-center text-sm text-gray-500">No students take this subject.</p> : (
                <div className="overflow-x-auto">
                  <table className="min-w-full text-sm">
                    <thead className="bg-gray-50 text-left text-xs uppercase text-gray-600">
                      <tr>
                        <th className="px-2 py-2">#</th><th className="px-2 py-2">Student ID</th><th className="px-2 py-2">Name</th><th className="px-2 py-2">Group</th>
                        {parts.map((p) => <th key={p.part_name} className="px-2 py-2">{p.part_name} <span className="font-normal normal-case text-gray-400">/{p.full_mark}</span></th>)}
                        <th className="px-2 py-2">Total</th><th className="px-2 py-2">Grade</th><th className="px-2 py-2">GPA</th><th className="px-2 py-2">Stage</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {graded.map((r, i) => (
                        <tr key={r.student_id} className={r.admin_absent ? 'bg-gray-50 text-gray-400' : ''}>
                          <td className="px-2 py-1.5">{i + 1}</td>
                          <td className="px-2 py-1.5 font-mono text-xs">{r.student_id}</td>
                          <td className="px-2 py-1.5">{r.name}</td>
                          <td className="px-2 py-1.5 text-xs">{r.student_group || '-'}</td>
                          {parts.map((p) => {
                            const abs = r.absentIn.includes(p.part_name)
                            const v = r.partsData[p.part_name] ?? 0
                            const red = abs || v < p.pass_mark
                            return (
                              <td key={p.part_name} className="px-2 py-1.5">
                                {r.admin_absent ? (
                                  <span className="flex items-center gap-1 text-xs">Absent (admin)
                                    {p === parts[0] && r.db_id ? (
                                      <button type="button" onClick={() => markPresent(r)} disabled={presentBusy === r.student_id}
                                        className="inline-flex items-center gap-0.5 rounded border border-green-300 bg-green-50 px-1.5 py-0.5 text-green-700 hover:bg-green-100 disabled:opacity-50">
                                        <UserCheck className="h-3 w-3" />{presentBusy === r.student_id ? '…' : 'Mark present'}
                                      </button>
                                    ) : null}
                                  </span>
                                ) : (
                                  <div className="flex items-center gap-1">
                                    <input type="number" min={0} max={p.full_mark} value={v} disabled={abs}
                                      onChange={(e) => setMark(i, p.part_name, e.target.value, p.full_mark)}
                                      className={`w-16 rounded border px-1 py-0.5 ${red ? 'border-red-300 bg-red-50 text-red-700' : 'border-gray-300'}`} />
                                    <label className="flex items-center gap-0.5 text-xs whitespace-nowrap">
                                      <input type="checkbox" checked={abs} onChange={() => toggleAbsent(i, p.part_name)} /> A
                                    </label>
                                  </div>
                                )}
                              </td>
                            )
                          })}
                          <td className="px-2 py-1.5 font-medium">{r.admin_absent ? '-' : r.total}</td>
                          <td className={`px-2 py-1.5 font-medium ${r.grade === 'F' || r.grade === 'Absent' ? 'text-red-600' : ''}`}>{r.admin_absent ? 'Absent' : r.grade}</td>
                          <td className="px-2 py-1.5">{r.admin_absent || r.grade === 'Absent' ? '-' : Number(r.gpa).toFixed(2)}</td>
                          <td className="px-2 py-1.5 text-xs">{r.status ? STATUS_LABEL[r.status] || r.status : 'New'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </PanelLayout>
  )
}
