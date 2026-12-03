'use client'

import { useState, useEffect } from 'react'
import { PanelLayout } from '@/components/layout'
import { Button, Select, Card, CardContent, DataTable, Badge } from '@/components/ui'
import { calculateGradeFromParts, type SubjectPart } from '@/types'
import { useExamNames } from '@/lib/catalog'
import { api } from '@/lib/api'
import { exportToExcel, exportToPDF } from '@/lib/export'



function MarkCell({ value, absent, min, max, onChange, onAbsentChange }: {
  value: number; absent: boolean; min: number; max: number
  onChange: (v: number) => void; onAbsentChange: (v: boolean) => void
}) {
  const isRed = absent || value < min || value > max
  return (
    <div className="flex items-center gap-1">
      <input
        type="number"
        className={`w-14 rounded border px-1 py-0.5 text-sm ${isRed ? 'bg-red-50 text-red-700 border-red-300' : ''}`}
        value={value}
        disabled={absent}
        min={0}
        max={max}
        onChange={(e) => onChange(Math.min(max, Math.max(0, Number(e.target.value) || 0)))}
      />
      <label className="flex items-center gap-0.5 text-xs whitespace-nowrap">
        <input type="checkbox" checked={absent} onChange={(e) => onAbsentChange(e.target.checked)} />
        Absent
      </label>
    </div>
  )
}

export default function TeacherUploadResultPage() {
  const EXAM_NAMES = useExamNames()
  const [year, setYear] = useState(String(new Date().getFullYear()))
  const [cls, setCls] = useState('')
  const [examName, setExamName] = useState('')
  const [subject, setSubject] = useState('')
  const [showGrid, setShowGrid] = useState(false)
  const [students, setStudents] = useState<any[]>([])
  const [dueNote, setDueNote] = useState('') // Session 100: students hidden by the admin's fee rule
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [availableSubjects, setAvailableSubjects] = useState<{ key: string; label: string; subject_id: number; subject_name: string; paper_name: string | null }[]>([])
  const [loadingSubjects, setLoadingSubjects] = useState(false)
  const [subjectError, setSubjectError] = useState("")
  const [partConfigs, setPartConfigs] = useState<SubjectPart[]>([])

  useEffect(() => {
    let active = true
    if (!year || !cls || !examName) {
      return () => { active = false }
    }

    type ExamSubjectsResponse = {
      status: number
      data: {
        subjects: Array<{
          key: string
          label: string
          subject_id: number
          subject_name: string
          paper_name: string | null
        }>
      }
    }
    api.get<ExamSubjectsResponse>(
      `/teacher/results/exam-subjects?year=${year}&class=${encodeURIComponent(cls)}&exam_name=${encodeURIComponent(examName)}`
    ).then((res) => {
      if (active) {
        setAvailableSubjects(res.data?.subjects || [])
        setSubject("")
        setStudents([])
        setShowGrid(false)
        setSubjectError("")
      }
    }).catch((error: unknown) => {
      if (active) {
        setSubjectError(error instanceof Error ? error.message : "Failed to load configured exam subjects")
        setAvailableSubjects([])
        setSubject("")
        setStudents([])
        setShowGrid(false)
      }
    }).finally(() => {
      if (active) setLoadingSubjects(false)
    })

    return () => { active = false }
  }, [year, cls, examName])

  const years = Array.from({ length: 25 }, (_, i) => ({ value: String(2026 + i), label: String(2026 + i) }))
  const examOptions = cls ? EXAM_NAMES[cls]?.map((e) => ({ value: e, label: e })) : []
  const subjectOptions = availableSubjects.map((s) => ({ value: s.key, label: s.label }))

  const reloadExamSubjects = () => {
    setExamName("")
    setSubject("")
    setAvailableSubjects([])
    setStudents([])
    setShowGrid(false)
  }

  const getColumns = () => {
    const cols = [
      { key: 'sl', label: 'SL No' },
      { key: 'student_id', label: 'Roll' },
      { key: 'name', label: 'Name' },
    ]
    partConfigs.forEach((p) => {
      cols.push({ key: p.part_name, label: p.part_name.toUpperCase() })
    })
    cols.push(
      { key: 'total', label: 'Total' },
      { key: 'grade', label: 'Grade' },
      { key: 'gpa', label: 'Grade Point' },
      { key: 'status', label: 'Status' },
    )
    return cols
  }

  const handleLoadStudents = async () => {
    if (!year || !cls || !examName || !subject) return
    setLoading(true)
    setShowGrid(false)
    try {
      const selected = availableSubjects.find((item) => item.key === subject)
      if (!selected) throw new Error("Choose a subject configured for this exam.")
      const res: any = await api.get(`/teacher/results/load-students?year=${year}&class=${encodeURIComponent(cls)}&exam_name=${encodeURIComponent(examName)}&subject=${encodeURIComponent(selected.subject_name)}&subject_id=${selected.subject_id}&paper_name=${encodeURIComponent(selected.paper_name || "")}`)
      const configs: SubjectPart[] = res.data?.part_configs || []
      setPartConfigs(configs)
      const data = res.data?.students || []
      setDueNote(res.data?.hidden_due ? `${res.data.hidden_due} student(s) are not listed: the admin allows mark entry only for "${res.data.mark_entry_rule_label}" students. Contact the admin / exam office.` : '')
      setStudents(data.map((s: any, i: number) => {
        const absentIn: string[] = [...(s.absent_in || [])]
        const rawParts: Record<string, number> = s.parts_data || {}
        const partsData: Record<string, number> = {}
        configs.forEach((p) => {
          const val = rawParts[p.part_name] !== undefined ? Number(rawParts[p.part_name]) : (Number(s[p.part_name]) || 0)
          partsData[p.part_name] = val
          if (val > 0 && absentIn.includes(p.part_name)) {
            const idx = absentIn.indexOf(p.part_name)
            if (idx !== -1) absentIn.splice(idx, 1)
          }
        })
        const gradeInfo = calculateGradeFromParts(partsData, configs, absentIn)
        const total = configs.reduce((sum, p) => sum + (partsData[p.part_name] ?? 0), 0)
        return { ...s, sl: i + 1, partsData: { ...partsData }, absentIn: [...absentIn], grade: gradeInfo.grade, gpa: gradeInfo.points, total }
      }))
      setShowGrid(true)
    } catch {
      setStudents([])
      setShowGrid(true)
    } finally {
      setLoading(false)
    }
  }

  const handleSave = async () => {
    setSaving(true)
    try {
      const marks = students.map((s) => ({
        student_id: s.student_id,
        parts_data: s.partsData || {},
        absent_in: s.absentIn || [],
      }))
      const selected = availableSubjects.find((item) => item.key === subject)
      if (!selected) throw new Error('Choose an exam-configured subject before saving.')
      const res: any = await api.post('/teacher/results/upload', {
        year, class: cls, exam_name: examName, subject: selected.subject_name, paper_name: selected.paper_name, subject_id: selected.subject_id, marks,
      })
      const d = res?.data || {}
      let msg = 'Results saved'
      if (d.skipped_locked) msg += `\n\n${d.skipped_locked} row(s) were already submitted/approved and were NOT changed.`
      if (d.skipped_due) msg += `\n${d.skipped_due} row(s) skipped by the fee rule.`
      alert(msg)
      handleLoadStudents()
    } catch (e: any) {
      alert(e.message)
    } finally {
      setSaving(false)
    }
  }

  const subjectName = () => availableSubjects.find((s) => s.key === subject)?.subject_name || subject

  const getExportColumns = () => {
    const cols = [
      { key: 'sl', label: 'SL No' },
      { key: 'student_id', label: 'Roll' },
      { key: 'name', label: 'Name' },
    ]
    partConfigs.forEach((p) => {
      cols.push({ key: p.part_name, label: p.part_name.toUpperCase() })
    })
    cols.push(
      { key: 'total', label: 'Total' },
      { key: 'grade', label: 'Grade' },
      { key: 'gpa', label: 'Grade Point' },
      { key: 'remarks', label: 'Remarks' },
    )
    return cols
  }

  const getExportData = () => students.map((s) => {
    // Session 143: reflect the on-screen list in the download — admin-absent & subject-absent students
    // show "Absent" instead of blank/0, with a Remarks column.
    const adminAbsent = !!s.admin_absent
    const subjAbsent = s.grade === 'Absent'
    const absent = adminAbsent || subjAbsent
    const row: any = {
      sl: s.sl,
      student_id: s.student_id,
      name: s.name,
      total: absent ? 'Absent' : s.total,
      grade: absent ? 'Absent' : s.grade,
      gpa: absent ? 'Absent' : Number(s.gpa).toFixed(2),
      remarks: adminAbsent ? 'Absent (admin)' : subjAbsent ? 'Absent' : '',
    }
    partConfigs.forEach((p) => {
      row[p.part_name] = adminAbsent || s.absentIn?.includes(p.part_name) ? 'A' : (s.partsData?.[p.part_name] ?? 0)
    })
    return row
  })

  const handleDownloadExcel = () => {
    const cols = getExportColumns()
    const data = getExportData()
    const filename = `marks_${cls}_${examName}_${subjectName()}_${year}`
    exportToExcel(data, cols, filename)
  }

  const handleDownloadPDF = () => {
    const cols = getExportColumns()
    const data = getExportData()
    const title = `Mark Sheet - ${examName} ${cls} ${year} - ${subjectName()}`
    const filename = `marks_${cls}_${examName}_${subjectName()}_${year}`
    exportToPDF(data, cols, title, filename)
  }

  const updateMark = (idx: number, partName: string, value: number) => {
    setStudents((prev) => {
      const updated = [...prev]
      const s = { ...updated[idx] }
      s.partsData = { ...s.partsData, [partName]: value }
      if (s.absentIn.includes(partName)) {
        s.absentIn = s.absentIn.filter((f: string) => f !== partName)
      }
      const gradeInfo = calculateGradeFromParts(s.partsData, partConfigs, s.absentIn)
      s.total = partConfigs.reduce((sum, p) => sum + (s.partsData[p.part_name] ?? 0), 0)
      s.grade = gradeInfo.grade
      s.gpa = gradeInfo.points
      updated[idx] = s
      return updated
    })
  }

  const toggleAbsent = (idx: number, partName: string) => {
    setStudents((prev) => {
      const updated = [...prev]
      const s = { ...updated[idx] }
      s.partsData = { ...s.partsData }
      if (s.absentIn.includes(partName)) {
        s.absentIn = s.absentIn.filter((f: string) => f !== partName)
        s.partsData[partName] = 0
      } else {
        s.absentIn = [...s.absentIn, partName]
        s.partsData[partName] = 0
      }
      const gradeInfo = calculateGradeFromParts(s.partsData, partConfigs, s.absentIn)
      s.total = partConfigs.reduce((sum, p) => sum + (s.partsData[p.part_name] ?? 0), 0)
      s.grade = gradeInfo.grade
      s.gpa = gradeInfo.points
      updated[idx] = s
      return updated
    })
  }

  const tableData = students.map((s, i) => {
    // Session 132: admin marked this student absent for this subject — marks are locked (backend also refuses).
    const adminAbsent = !!s.admin_absent
    const row: any = {
      sl: s.sl,
      student_id: s.student_id,
      name: <span>{s.name}{adminAbsent && <span className="ml-1 rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-medium text-red-700">Absent (admin)</span>}</span>,
    }
    partConfigs.forEach((p) => {
      const config = p
      row[p.part_name] = adminAbsent ? (
        <span className="text-xs italic text-red-500">locked</span>
      ) : (
        <MarkCell
          value={s.partsData?.[p.part_name] ?? 0}
          absent={s.absentIn.includes(p.part_name)}
          min={config.pass_mark}
          max={config.full_mark}
          onChange={(v) => updateMark(i, p.part_name, v)}
          onAbsentChange={() => toggleAbsent(i, p.part_name)}
        />
      )
    })
    if (adminAbsent) {
      row.total = <span className="text-sm font-medium text-red-600">—</span>
      row.grade = <span className="text-sm font-medium text-red-600">Absent</span>
      row.gpa = <span className="text-sm font-medium text-red-600">Absent</span>
      row.status = <span className="text-xs text-red-500">absent (admin)</span>
      return row
    }
    row.total = <span className={`text-sm font-medium ${s.grade === 'Absent' ? 'text-red-600' : ''}`}>{s.total}</span>
    row.grade = <span className={`text-sm font-medium ${s.grade === 'Absent' || s.grade === 'F' ? 'text-red-600' : ''}`}>{s.grade}</span>
    row.gpa = <span className={`text-sm font-medium ${s.grade === 'Absent' ? 'text-red-600' : ''}`}>{s.grade === 'Absent' ? 'Absent' : Number(s.gpa).toFixed(2)}</span>
    row.status = s.status ? <Badge variant={s.status === 'submitted' ? 'info' : s.status === 'approved' ? 'success' : 'default'}>{s.status}</Badge> : <span className="text-xs text-gray-400">unsaved</span>
    return row
  })

  return (
    <PanelLayout role="teacher" title="Upload Result">
      {dueNote && <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">{dueNote}</p>}
      <Card className="mb-6">
        <CardContent className="space-y-4 pt-6">
          {examName && !loadingSubjects && availableSubjects.length === 0 && !subjectError && (
            <p className="text-xs text-amber-600">No subjects are configured for this exam. Ask an admin to configure Exam Paper Selection.</p>
          )}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Select label="Year" options={years} value={year} onChange={(e) => { setYear(e.target.value); setSubject(""); setAvailableSubjects([]); setStudents([]); setShowGrid(false) }} />
            <Select label="Class" options={[{ value: '11th', label: '11th' }, { value: '12th', label: '12th' }]}
              value={cls} onChange={(e) => { setCls(e.target.value); setExamName(''); setSubject(''); setStudents([]); setShowGrid(false) }} placeholder="Select Class" />
            <Select label="Exam Name" options={examOptions} value={examName}
              onChange={(e) => { setExamName(e.target.value); setSubject(''); setStudents([]); setShowGrid(false) }} placeholder={cls ? 'Select Exam' : 'Select class first'} disabled={!cls} />
            <Select label="Subject" options={subjectOptions} value={subject}
              onChange={(e) => { setSubject(e.target.value); setStudents([]); setShowGrid(false) }} placeholder={loadingSubjects ? 'Loading configured subjects...' : subjectError ? 'Could not load subjects' : availableSubjects.length === 0 ? 'No subjects configured for this exam' : 'Select Subject'} disabled={loadingSubjects || availableSubjects.length === 0} />
          </div>
          {subjectError && <p className="text-sm text-red-600">{subjectError}</p>}
          <Button onClick={handleLoadStudents} disabled={!year || !cls || !examName || !subject || loading}>
            {loading ? 'Loading...' : 'Load Students'}
          </Button>
        </CardContent>
      </Card>

      {showGrid && (
        <Card>
          <CardContent className="pt-6">
            <DataTable key={`grid-${subject}`} columns={getColumns()} data={tableData} emptyMessage="No students enrolled in this subject" />
            <div className="sticky bottom-0 -mx-6 mt-4 flex flex-wrap gap-2 border-t border-gray-100 bg-white px-6 py-3">
              <Button onClick={handleSave} disabled={saving || students.length === 0}>
                {saving ? 'Saving...' : 'Save Results'}
              </Button>
              {students.length > 0 && (
                <>
                  <Button variant="secondary" onClick={async () => {
                    if (!year || !cls || !examName || !subject) return
                    // `subject` state is the Select key (e.g. "paper-5"); the API needs the subject NAME
                    // (same as Save), or the teacher gets "This subject is not assigned to you."
                    const selected = availableSubjects.find((item) => item.key === subject)
                    if (!selected) { alert('Choose an exam-configured subject before submitting.'); return }
                    if (!confirm('Submit all draft results to Exam Controller for approval? You cannot edit after submission.')) return
                    try {
                      await api.post('/teacher/results/submit', { year, class: cls, exam_name: examName, subject: selected.subject_name })
                      alert('Results submitted for approval')
                      handleLoadStudents()
                    } catch (e: any) { alert(e.message) }
                  }}>Submit to Exam Controller</Button>
                  <Button variant="secondary" onClick={handleDownloadExcel}>
                    Download Excel
                  </Button>
                  <Button variant="secondary" onClick={handleDownloadPDF}>
                    Download PDF
                  </Button>
                </>
              )}
            </div>
          </CardContent>
        </Card>
      )}
    </PanelLayout>
  )
}
