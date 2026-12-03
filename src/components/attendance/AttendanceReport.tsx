'use client'

// Attendance Report (Session 30) — download PDF / Excel.
// Teacher: one of their subjects + class (+ optional dates/group) → summary + day-by-day register.
// Admin:   "All subjects + Average" for a class (every student × every subject %, average, overall)
//          or "One subject" (all teachers, or one teacher) like the teacher report.

import { useEffect, useMemo, useState } from 'react'
import { PanelLayout } from '@/components/layout'
import { Button, Card, CardContent } from '@/components/ui'
import { api } from '@/lib/api'
import { useGroups } from '@/lib/catalog'
import {
  type Register, type Summary, type ReportMeta,
  registerRows, summaryRows, subjectAverages, registerWorkbook, summaryWorkbook, registerPdf, summaryPdf,
  saveWorkbook, pctText, periodText,
} from '@/lib/attendanceReport'
import { FileSpreadsheet, FileText, Printer, Search } from 'lucide-react'

interface Teacher { id: number; name: string; subjects: string[] }
type Kind = 'all' | 'one'

const selectCls = 'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500'
const pctBadge = (v: number | null | undefined) =>
  v === null || v === undefined ? 'text-gray-400' : v < 60 ? 'bg-red-100 text-red-700' : v < 75 ? 'bg-amber-100 text-amber-800' : 'bg-green-100 text-green-700'

export function AttendanceReport({ mode }: { mode: 'teacher' | 'admin' }) {
  const isAdmin = mode === 'admin'
  const groups = useGroups()
  const [kind, setKind] = useState<Kind>(isAdmin ? 'all' : 'one')
  const [cls, setCls] = useState('11th')
  const [group, setGroup] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [subjects, setSubjects] = useState<string[]>([])
  const [subject, setSubject] = useState('')
  const [teachers, setTeachers] = useState<Teacher[]>([])
  const [teacherId, setTeacherId] = useState('')

  const [reg, setReg] = useState<Register | null>(null)
  const [sum, setSum] = useState<Summary | null>(null)
  const [shownMeta, setShownMeta] = useState<ReportMeta | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  // subject list: teacher → own subjects; admin → subjects that have attendance in this class
  useEffect(() => {
    let alive = true
    const url = isAdmin ? `/admin/attendance/subjects?class=${encodeURIComponent(cls)}` : '/teacher/subjects'
    api.get<{ data: string[] }>(url).then((r) => {
      if (!alive) return
      const list = r.data || []
      setSubjects(list)
      setSubject((cur) => (list.includes(cur) ? cur : list[0] || ''))
    }).catch(() => { if (alive) setSubjects([]) })
    return () => { alive = false }
  }, [isAdmin, cls])

  useEffect(() => {
    if (!isAdmin) return
    api.get<{ data: Teacher[] }>('/admin/attendance/teachers').then((r) => setTeachers(r.data || [])).catch(() => {})
  }, [isAdmin])

  const subjectTeachers = useMemo(() => teachers.filter((t) => t.subjects.includes(subject)), [teachers, subject])
  const teacherName = teachers.find((t) => String(t.id) === teacherId)?.name.trim()

  const badRange = !!from && !!to && from > to
  const canShow = !!cls && !badRange && (kind === 'all' || !!subject)

  const show = async () => {
    if (!canShow) return
    setBusy(true); setError('')
    const range = `${from ? `&from=${from}` : ''}${to ? `&to=${to}` : ''}`
    const meta: ReportMeta = { cls, group: group || undefined, from: from || undefined, to: to || undefined }
    try {
      if (kind === 'all') {
        const r = await api.get<{ data: Summary }>(`/admin/attendance/summary?class=${encodeURIComponent(cls)}${range}`)
        setSum(r.data); setReg(null)
      } else {
        const t = isAdmin && teacherId ? `&teacher_id=${teacherId}` : ''
        const r = await api.get<{ data: Register }>(`/teacher/attendance/report?subject=${encodeURIComponent(subject)}&class=${encodeURIComponent(cls)}${range}${t}`)
        setReg(r.data); setSum(null)
        meta.subject = subject
        if (isAdmin) meta.teacher = teacherName || 'All teachers'
      }
      setShownMeta(meta)
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to load attendance')
      setReg(null); setSum(null); setShownMeta(null)
    } finally {
      setBusy(false)
    }
  }

  // group filter is applied here, so changing it needs no reload
  const byGroup = <T extends { student_group: string | null }>(xs: T[]) => (group ? xs.filter((s) => s.student_group === group) : xs)
  const regData = useMemo(() => (reg ? { ...reg, students: byGroup(reg.students) } : null), [reg, group]) // eslint-disable-line react-hooks/exhaustive-deps
  const sumData = useMemo(() => {
    if (!sum) return null
    const students = byGroup(sum.students)
    const subs = sum.subjects.filter((s) => students.some((x) => x.cells?.[s]))
    return { subjects: subs, students }
  }, [sum, group]) // eslint-disable-line react-hooks/exhaustive-deps
  const rRows = useMemo(() => (regData ? registerRows(regData) : []), [regData])
  const sRows = useMemo(() => (sumData ? summaryRows(sumData) : []), [sumData])
  const sAvg = useMemo(() => (sumData ? subjectAverages(sRows, sumData.subjects) : null), [sRows, sumData])
  const meta: ReportMeta | null = shownMeta ? { ...shownMeta, group: group || undefined } : null

  const [search, setSearch] = useState('')
  const q = search.trim().toLowerCase()
  const match = (s: { name: string; student_id: string }) => !q || s.name.toLowerCase().includes(q) || String(s.student_id).includes(q)

  const hasData = (regData && rRows.length > 0) || (sumData && sRows.length > 0)
  const excel = () => {
    if (!meta) return
    if (regData) saveWorkbook(registerWorkbook(regData, rRows, meta), meta)
    else if (sumData) saveWorkbook(summaryWorkbook(sumData, sRows, meta), meta)
  }
  const pdf = async (m: 'download' | 'print') => {
    if (!meta) return
    setBusy(true)
    try {
      if (regData) await registerPdf(regData, rRows, meta, m)
      else if (sumData) await summaryPdf(sumData, sRows, meta, m)
    } finally { setBusy(false) }
  }

  const resetShown = () => { setReg(null); setSum(null); setShownMeta(null) }

  return (
    <PanelLayout role={isAdmin ? 'admin' : 'teacher'} title="Attendance Report">
      <div className="mx-auto max-w-6xl space-y-5">
        <Card>
          <CardContent className="space-y-4 pt-6">
            {isAdmin && (
              <div className="inline-flex overflow-hidden rounded-lg border border-gray-300 text-sm" role="radiogroup" aria-label="Report type">
                {([['all', 'All subjects + Average'], ['one', 'One subject (day by day)']] as const).map(([k, label]) => (
                  <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => { setKind(k); resetShown() }}
                    className={`px-4 py-2 font-medium ${kind === k ? 'bg-blue-700 text-white' : 'bg-white text-gray-700 hover:bg-gray-50'}`}>{label}</button>
                ))}
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label htmlFor="rep-class" className="mb-1 block text-sm font-medium text-gray-700">Class</label>
                <select id="rep-class" className={selectCls} value={cls} onChange={(e) => { setCls(e.target.value); resetShown() }}>
                  <option value="11th">11th</option>
                  <option value="12th">12th</option>
                </select>
              </div>
              {kind === 'one' && (
                <div>
                  <label htmlFor="rep-subject" className="mb-1 block text-sm font-medium text-gray-700">Subject</label>
                  <select id="rep-subject" className={selectCls} value={subject} onChange={(e) => { setSubject(e.target.value); setTeacherId(''); resetShown() }}>
                    <option value="">{subjects.length ? 'Select Subject' : isAdmin ? 'No attendance in this class yet' : 'No subjects assigned'}</option>
                    {subjects.map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                </div>
              )}
              {isAdmin && kind === 'one' && (
                <div>
                  <label htmlFor="rep-teacher" className="mb-1 block text-sm font-medium text-gray-700">Teacher</label>
                  <select id="rep-teacher" className={selectCls} value={teacherId} onChange={(e) => { setTeacherId(e.target.value); resetShown() }}>
                    <option value="">All teachers of this subject</option>
                    {subjectTeachers.map((t) => <option key={t.id} value={t.id}>{t.name.trim()}</option>)}
                  </select>
                </div>
              )}
              <div>
                <label htmlFor="rep-group" className="mb-1 block text-sm font-medium text-gray-700">Group</label>
                <select id="rep-group" className={selectCls} value={group} onChange={(e) => setGroup(e.target.value)}>
                  <option value="">All groups</option>
                  {groups.map((g) => <option key={g} value={g}>{g}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="rep-from" className="mb-1 block text-sm font-medium text-gray-700">From <span className="font-normal text-gray-400">(optional)</span></label>
                <input id="rep-from" type="date" className={selectCls} value={from} onChange={(e) => { setFrom(e.target.value); resetShown() }} />
              </div>
              <div>
                <label htmlFor="rep-to" className="mb-1 block text-sm font-medium text-gray-700">To <span className="font-normal text-gray-400">(optional)</span></label>
                <input id="rep-to" type="date" className={selectCls} value={to} onChange={(e) => { setTo(e.target.value); resetShown() }} />
              </div>
            </div>
            {badRange && <p className="text-sm text-red-600">“From” is after “To”.</p>}

            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={show} disabled={!canShow || busy}><Search className="mr-1 h-4 w-4" /> {busy && !hasData ? 'Loading…' : 'Show Report'}</Button>
              {hasData && (
                <>
                  <Button variant="outline" onClick={excel}><FileSpreadsheet className="mr-1 h-4 w-4" /> Excel</Button>
                  <Button variant="outline" onClick={() => pdf('download')} disabled={busy}><FileText className="mr-1 h-4 w-4" /> PDF</Button>
                  <Button variant="secondary" onClick={() => pdf('print')} disabled={busy}><Printer className="mr-1 h-4 w-4" /> Print</Button>
                </>
              )}
            </div>
          </CardContent>
        </Card>

        {error && <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
        {shownMeta && !hasData && !error && (
          <p className="rounded-lg bg-gray-50 px-4 py-3 text-sm text-gray-600">No attendance found for this selection.</p>
        )}

        {hasData && meta && (
          <Card>
            <CardContent className="space-y-3 pt-6">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h3 className="font-semibold text-gray-900">
                    {regData ? `${meta.subject} · ${meta.cls}` : `All subjects · ${meta.cls}`}{meta.group ? ` · ${meta.group}` : ''}
                  </h3>
                  <p className="text-xs text-gray-500">
                    {periodText(meta, regData?.dates)}
                    {regData && ` · ${regData.dates.length} classes taken`}
                    {meta.teacher && ` · ${meta.teacher}`}
                    {` · ${regData ? rRows.length : sRows.length} students`}
                    {sAvg && ` · class average ${pctText(sAvg.average)}`}
                  </p>
                </div>
                <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search students"
                  placeholder="Search name or ID" className="w-full rounded-lg border border-gray-300 px-3 py-1.5 text-sm sm:w-56" />
              </div>

              <div className="overflow-x-auto rounded-lg border border-gray-200">
                {regData ? (
                  <table className="w-full text-sm">
                    <thead className="bg-gray-50 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                      <tr>
                        <th className="w-12 px-3 py-2.5">SL</th><th className="px-3 py-2.5">Student ID</th><th className="px-3 py-2.5">Name</th>
                        <th className="px-3 py-2.5 text-center">Classes</th><th className="px-3 py-2.5 text-center">Present</th>
                        <th className="px-3 py-2.5 text-center">Absent</th><th className="px-3 py-2.5 text-center">%</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {rRows.map((r, i) => match(r.s) && (
                        <tr key={r.s.id}>
                          <td className="px-3 py-2 text-gray-500">{i + 1}</td>
                          <td className="px-3 py-2 font-mono text-gray-700">{r.s.student_id}</td>
                          <td className="px-3 py-2 text-gray-900">{r.s.name}</td>
                          <td className="px-3 py-2 text-center">{r.held}</td>
                          <td className="px-3 py-2 text-center text-green-700">{r.present}</td>
                          <td className="px-3 py-2 text-center text-red-600">{r.absent}</td>
                          <td className="px-3 py-2 text-center"><span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${pctBadge(r.pct)}`}>{pctText(r.pct)}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : sumData && sAvg && (
                  <table className="w-full text-sm">
                    <thead className="bg-gray-50 text-xs font-medium uppercase tracking-wider text-gray-500">
                      <tr>
                        <th className="sticky left-0 bg-gray-50 px-3 py-2.5 text-left">Student</th>
                        {sumData.subjects.map((s) => <th key={s} className="min-w-[84px] px-2 py-2.5 text-center normal-case">{s}</th>)}
                        <th className="px-3 py-2.5 text-center">Average</th>
                        <th className="px-3 py-2.5 text-center">Overall</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {sRows.map((r) => match(r.s) && (
                        <tr key={r.s.id}>
                          <td className="sticky left-0 bg-white px-3 py-2">
                            <div className="font-mono text-xs text-gray-500">{r.s.student_id}</div>
                            <div className="whitespace-nowrap text-gray-900">{r.s.name}</div>
                          </td>
                          {sumData.subjects.map((s) => {
                            const c = r.cells[s]
                            return (
                              <td key={s} className="px-2 py-2 text-center" title={c ? `${c.attended} of ${c.held} classes` : 'No record'}>
                                {c ? <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${pctBadge(c.pct)}`}>{c.pct}%</span> : <span className="text-gray-300">–</span>}
                              </td>
                            )
                          })}
                          <td className="px-3 py-2 text-center"><span className={`rounded-full px-2 py-0.5 text-xs font-bold ${pctBadge(r.average)}`}>{pctText(r.average)}</span></td>
                          <td className="px-3 py-2 text-center text-xs text-gray-700" title={`${r.attended} of ${r.held} classes`}>{pctText(r.overall)}</td>
                        </tr>
                      ))}
                      <tr className="bg-indigo-50 font-semibold">
                        <td className="sticky left-0 bg-indigo-50 px-3 py-2 text-gray-900">Subject average</td>
                        {sumData.subjects.map((s) => <td key={s} className="px-2 py-2 text-center text-xs">{pctText(sAvg.per[s])}</td>)}
                        <td className="px-3 py-2 text-center text-xs">{pctText(sAvg.average)}</td>
                        <td />
                      </tr>
                    </tbody>
                  </table>
                )}
              </div>
              <p className="text-xs text-gray-500">
                {regData
                  ? 'The PDF and Excel also include the day-by-day register (P / A for each date).'
                  : 'Average = mean of the student’s subject percentages · Overall = all subjects together (attended ÷ taken). Red below 60%, amber below 75%.'}
              </p>
            </CardContent>
          </Card>
        )}
      </div>
    </PanelLayout>
  )
}
