'use client'

// Admin -> Exam Management -> Result Summary (Session 73)
// Year / Class / Exam / Group, include failed students or not, sort by merit position / ID / roll / name.
// GPA, fail, absent and optional rules come from the backend transcript builder.

import { useMemo, useRef, useState, type CSSProperties } from 'react'
import { PanelLayout } from '@/components/layout'
import { Button, Select, Card, CardContent } from '@/components/ui'
import { useExamNames } from '@/lib/catalog'
import { api } from '@/lib/api'
import { useGroupOptions } from '@/lib/catalog'
import { Printer } from 'lucide-react'
import { COLLEGE_ADDRESS, COLLEGE_NAME, useCollegeLogo } from '@/components/transcript/TranscriptGenerator'
import { PositionScopeSelect } from '@/components/transcript/PositionScope'
import { DUE_FILTER_OPTIONS, DueBadges, dueFilterLabel, type DueStatus } from '@/lib/dues'
import { SummarySettings } from '@/components/summary/SummarySettings'
import { normalizeSummaryConfig, summaryVars, useSummaryConfig, type SummaryConfig } from '@/components/summary/summaryConfig'
import { DesignPicker } from '@/components/designs/DesignPicker'
import { usePickedDesign } from '@/lib/designLibrary'

interface SubjectCell {
  subject: string
  code: string
  total: number
  grade: string
  gpa: number
  absent: boolean
  is_optional: boolean
}

interface Row {
  student_id: string
  name: string
  group: string | null
  class_roll: string
  subjects: SubjectCell[]
  total_marks: number
  gpa: number
  gpa_without_optional: number
  grade: string
  passed: boolean
  failed_subjects: string[]
  position: number | null
  merit_index: number
  dues?: DueStatus | null
}

interface GroupStat { group: string; appeared: number; passed: number; failed: number; gpa5: number }

interface Summary {
  position_scope?: 'all' | 'group'
  due_filter?: string
  exam: { id: number; year: string; class: string; exam_name: string }
  group: string
  stats: {
    registered: number
    appeared: number
    no_result: number
    passed: number
    failed: number
    pass_rate: number
    gpa5: number
    grade_distribution: Record<string, number>
    by_group: GroupStat[]
  }
  rows: Row[]
}

const GROUPS_BEFORE = [{ value: '', label: 'All Groups' }]
const FAIL_OPTIONS = [
  { value: 'yes', label: 'Show failed students' },
  { value: 'no', label: 'Hide failed students' },
  { value: 'only', label: 'Only failed students' },
]
const SORT_OPTIONS = [
  { value: 'position', label: 'Merit Position (this exam)' },
  { value: 'id', label: 'Student ID' },
  { value: 'roll', label: 'Class Roll' },
  { value: 'name', label: 'Name (A–Z)' },
]
const GRADES = ['A+', 'A', 'A-', 'B', 'C', 'D', 'F']

const cmpNum = (a: string, b: string) => {
  const na = Number(a), nb = Number(b)
  if (a !== '' && b !== '' && !Number.isNaN(na) && !Number.isNaN(nb)) return na - nb
  return a.localeCompare(b)
}
const fmtMarks = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1))

// Session 56: sample report shown while the design panel is open and no summary is generated yet.
const sampleRow = (i: number, name: string, group: string, marks: number[], gpa: number, grade: string, passed: boolean, position: number | null): Row => ({
  student_id: String(273001 + i), name, group, class_roll: String(i + 1),
  subjects: [['Bangla-1', '101'], ['English-1', '107'], ['ICT', '275']].map(([subject, code], k) => {
    const total = marks[k]
    const g = total >= 80 ? 'A+' : total >= 70 ? 'A' : total >= 60 ? 'A-' : total >= 50 ? 'B' : total >= 40 ? 'C' : total >= 33 ? 'D' : 'F'
    return { subject, code, total, grade: g, gpa: 0, absent: false, is_optional: false }
  }),
  total_marks: marks.reduce((a, b) => a + b, 0), gpa, gpa_without_optional: gpa, grade, passed,
  failed_subjects: passed ? [] : ['ICT'], position, merit_index: i, dues: null,
})
const SAMPLE_SUMMARY: Summary = {
  exam: { id: 0, year: String(new Date().getFullYear()), class: '12th', exam_name: 'Pre-Test' },
  group: '',
  stats: {
    registered: 5, appeared: 5, no_result: 0, passed: 4, failed: 1, pass_rate: 80, gpa5: 1,
    grade_distribution: { 'A+': 1, A: 2, 'A-': 1, B: 0, C: 0, D: 0, F: 1 },
    by_group: [
      { group: 'Science', appeared: 3, passed: 3, failed: 0, gpa5: 1 },
      { group: 'Humanities', appeared: 2, passed: 1, failed: 1, gpa5: 0 },
    ],
  },
  rows: [
    sampleRow(0, 'Sample Student One', 'Science', [88, 84, 91], 5, 'A+', true, 1),
    sampleRow(1, 'Sample Student Two', 'Science', [78, 72, 80], 4.5, 'A', true, 2),
    sampleRow(2, 'Sample Student Three', 'Humanities', [71, 70, 74], 4, 'A', true, 3),
    sampleRow(3, 'Sample Student Four', 'Science', [62, 64, 66], 3.5, 'A-', true, 4),
    sampleRow(4, 'Sample Student Five', 'Humanities', [45, 41, 22], 0, 'F', false, null),
  ],
}

export default function ResultSummaryPage() {
  const GROUPS = useGroupOptions(GROUPS_BEFORE)
  const EXAM_NAMES = useExamNames()
  const [year, setYear] = useState(String(new Date().getFullYear()))
  const [cls, setCls] = useState('')
  const [examName, setExamName] = useState('')
  const [group, setGroup] = useState('')
  const [dueFilter, setDueFilter] = useState('all') // Session 43: payment filter
  const [failMode, setFailMode] = useState('yes')
  const [sortBy, setSortBy] = useState('position')
  const [showSubjects, setShowSubjects] = useState(true)
  const [data, setData] = useState<Summary | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const logoSrc = useCollegeLogo()
  // Session 56: saved design + the draft being edited (draft wins while the design panel is open).
  const [savedCfg, reloadCfg] = useSummaryConfig()
  const [draftCfg, setDraftCfg] = useState<SummaryConfig | null>(null)
  // Session 59: a saved design picked for this print; the editor (draft) still wins while it is open.
  const pick = usePickedDesign<SummaryConfig>('summary')
  const pickedCfg = useMemo(() => (pick.picked ? normalizeSummaryConfig(pick.picked.data) : null), [pick.picked])
  const cfg = draftCfg ?? pickedCfg ?? savedCfg
  const view = data ?? (draftCfg ? SAMPLE_SUMMARY : null)
  // Session 57: drag the watermark (move) or its corner (resize) in the report while designing.
  const reportRef = useRef<HTMLDivElement>(null)
  const startWmDrag = (e: React.PointerEvent, mode: 'move' | 'size') => {
    if (!draftCfg || !reportRef.current) return
    e.preventDefault(); e.stopPropagation()
    const rect = reportRef.current.getBoundingClientRect()
    const start = { sx: e.clientX, sy: e.clientY, ...draftCfg.watermark }
    const c = (n: number, lo: number, hi: number) => Math.round(Math.max(lo, Math.min(hi, n)) * 10) / 10
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - start.sx, dy = ev.clientY - start.sy
      const patch = mode === 'move'
        ? { x: c(start.x + (dx / rect.width) * 100, 0, 100), y: c(start.y + (dy / rect.height) * 100, 0, 100) }
        : { size: c(start.size + ((dx * 2) / rect.width) * 100, 20, 100) }
      setDraftCfg((d) => (d ? { ...d, watermark: { ...d.watermark, ...patch } } : d))
    }
    // no text selection while dragging
    const prevSelect = document.body.style.userSelect
    document.body.style.userSelect = 'none'
    window.getSelection()?.removeAllRanges()
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up)
      document.body.style.userSelect = prevSelect
      window.getSelection()?.removeAllRanges()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  const years = Array.from({ length: 25 }, (_, i) => ({ value: String(2026 + i), label: String(2026 + i) }))
  const examOptions = cls ? EXAM_NAMES[cls]?.map((e) => ({ value: e, label: e })) : []

  const generate = async () => {
    if (!cls || !examName || !year) return
    setLoading(true)
    setError('')
    try {
      const res = await api.post<{ data: Summary }>('/admin/result-summary', {
        year, class: cls, exam_name: examName, ...(group && { group }), due_filter: dueFilter,
      })
      setData(res.data)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load result summary')
      setData(null)
    } finally {
      setLoading(false)
    }
  }

  // Filter (failed students) + sort, done in the browser so changing them is instant
  const rows = useMemo(() => {
    if (!view) return []
    const list = view.rows.filter((r) => (failMode === 'no' ? r.passed : failMode === 'only' ? !r.passed : true))
    const sorted = [...list]
    if (sortBy === 'position') sorted.sort((a, b) => a.merit_index - b.merit_index)
    if (sortBy === 'id') sorted.sort((a, b) => cmpNum(a.student_id, b.student_id))
    if (sortBy === 'roll') sorted.sort((a, b) => cmpNum(a.class_roll || '', b.class_roll || '') || cmpNum(a.student_id, b.student_id))
    if (sortBy === 'name') sorted.sort((a, b) => a.name.localeCompare(b.name))
    return sorted
  }, [view, failMode, sortBy])

  // Subject columns: every subject that appears, ordered by code
  const subjectCols = useMemo(() => {
    const map = new Map<string, string>()
    for (const r of rows) for (const s of r.subjects) if (!map.has(s.subject)) map.set(s.subject, s.code)
    return [...map.entries()]
      .sort((a, b) => cmpNum(a[1] || '999999', b[1] || '999999') || a[0].localeCompare(b[0]))
      .map(([subject, code]) => ({ subject, code }))
  }, [rows])

  const st = view?.stats
  const sortLabel = SORT_OPTIONS.find((o) => o.value === sortBy)?.label
  const failLabel = FAIL_OPTIONS.find((o) => o.value === failMode)?.label

  return (
    <PanelLayout role="admin" title="Result Summary">
      <Card className="mb-6 no-print">
        <CardContent className="space-y-4 pt-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Select label="Year" options={years} value={year} onChange={(e) => { setYear(e.target.value); setData(null) }} />
            <Select label="Class" options={[{ value: '11th', label: '11th' }, { value: '12th', label: '12th' }]}
              value={cls} onChange={(e) => { setCls(e.target.value); setExamName(''); setData(null) }} placeholder="Select Class" />
            <Select label="Exam Name" options={examOptions} value={examName}
              onChange={(e) => { setExamName(e.target.value); setData(null) }}
              placeholder={cls ? 'Select Exam' : 'Select class first'} disabled={!cls} />
            <Select label="Group" options={GROUPS} value={group} onChange={(e) => { setGroup(e.target.value); setData(null) }} />
            <Select label="Payment" options={DUE_FILTER_OPTIONS} value={dueFilter} onChange={(e) => { setDueFilter(e.target.value); setData(null) }} />
            <Select label="Failed Students" options={FAIL_OPTIONS} value={failMode} onChange={(e) => setFailMode(e.target.value)} />
            <Select label="Sort By" options={SORT_OPTIONS} value={sortBy} onChange={(e) => setSortBy(e.target.value)} />
            <label className="flex items-end gap-2 pb-2 text-sm text-gray-700">
              <input type="checkbox" checked={showSubjects} onChange={(e) => setShowSubjects(e.target.checked)} className="h-4 w-4" />
              Show subject-wise marks
            </label>
          </div>
          <DesignPicker list={pick.list} pickedId={pick.pickedId} setPickedId={pick.setPickedId}
            loaded={pick.loaded} failed={pick.failed}
            note={draftCfg ? 'The design editor is open, so the report shows the editor\'s design. Close it to see this saved design.' : 'The report and Print / PDF use this saved design. Choose Default design to go back.'} />
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={generate} disabled={loading || !cls || !examName}>
              {loading ? 'Loading...' : 'Generate Summary'}
            </Button>
            {data && rows.length > 0 && (
              <Button variant="secondary" onClick={() => window.print()}>
                <Printer className="mr-1 h-4 w-4" /> Print / PDF
              </Button>
            )}
          </div>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <PositionScopeSelect editable onChanged={() => { if (data) void generate() }} />
          <p className="text-xs text-gray-500">
            Merit position: counted as chosen above (all groups together, or each group separately), the same as on the transcript. Passed students
            only, by GPA, then total marks (equal GPA and equal total share a position).
            Failed students have no position and are listed after passed students.
          </p>
        </CardContent>
      </Card>

      <SummarySettings saved={savedCfg} draft={draftCfg} setDraft={setDraftCfg} onSaved={() => { reloadCfg(); setDraftCfg(null) }} />

      {view && st && (
        <div className="report" ref={reportRef} style={summaryVars(cfg) as CSSProperties}>
          {cfg.watermark.opacity > 0 && logoSrc && (
            <div className={`r-wm${draftCfg ? ' edit' : ''}`} style={{ left: `${cfg.watermark.x}%`, top: `${cfg.watermark.y}%`, width: `${cfg.watermark.size}%` }}
              onPointerDown={draftCfg ? (e) => startWmDrag(e, 'move') : undefined} title={draftCfg ? 'Drag to move the watermark' : undefined}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={logoSrc} alt="" aria-hidden draggable={false} style={{ opacity: cfg.watermark.opacity }} />
              {draftCfg && <span className="wm-handle no-print" onPointerDown={(e) => startWmDrag(e, 'size')} title="Drag to resize the watermark" />}
            </div>
          )}
          {!data && <p className="sample-tag no-print">Sample preview — generate a summary to see real results</p>}
          <div className="r-head">
            {cfg.show.logo && logoSrc && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={logoSrc} alt="Logo" className="r-logo" />
            )}
            <div>
              <h2 className="r-college">{COLLEGE_NAME}</h2>
              {cfg.show.address && <p className="r-addr">{COLLEGE_ADDRESS}</p>}
              {cfg.title.trim() && <p className="r-title">{cfg.title}</p>}
              <p className="r-exam">
                {view.exam.exam_name} Examination {view.exam.year} · Class {view.exam.class} · {view.group || 'All Groups'}{view.position_scope === 'group' ? ' · Position within own group' : ''}{view.due_filter && view.due_filter !== 'all' ? ` · ${dueFilterLabel(view.due_filter)}` : ''}
              </p>
            </div>
          </div>

          {cfg.show.stats && <div className="stats">
            <div className="stat"><span>Registered</span><b>{st.registered}</b></div>
            <div className="stat"><span>Appeared</span><b>{st.appeared}</b></div>
            <div className="stat ok"><span>Passed</span><b>{st.passed}</b></div>
            <div className="stat bad"><span>Failed</span><b>{st.failed}</b></div>
            <div className="stat main"><span>Pass Rate</span><b>{st.pass_rate}%</b></div>
            <div className="stat main"><span>GPA 5.00</span><b>{st.gpa5}</b></div>
          </div>}

          {(cfg.show.grades || (cfg.show.groups && st.by_group.length > 1)) && <div className="mini-tables">
            {cfg.show.grades && <table className="mini">
              <thead>
                <tr><th colSpan={GRADES.length}>Grade Distribution</th></tr>
                <tr>{GRADES.map((g) => <th key={g}>{g}</th>)}</tr>
              </thead>
              <tbody>
                <tr>{GRADES.map((g) => <td key={g}>{st.grade_distribution[g] ?? 0}</td>)}</tr>
              </tbody>
            </table>}
            {cfg.show.groups && st.by_group.length > 1 && (
              <table className="mini">
                <thead>
                  <tr><th>Group</th><th>Appeared</th><th>Passed</th><th>Failed</th><th>Pass %</th><th>GPA 5</th></tr>
                </thead>
                <tbody>
                  {st.by_group.map((g) => (
                    <tr key={g.group}>
                      <td className="l">{g.group}</td><td>{g.appeared}</td><td>{g.passed}</td><td>{g.failed}</td>
                      <td>{g.appeared ? ((g.passed * 100) / g.appeared).toFixed(2) : '0.00'}%</td><td>{g.gpa5}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>}

          {cfg.show.note && <p className="r-note">
            {failLabel} · Sorted by {sortLabel} · Showing {rows.length} of {st.appeared} student(s)
            {st.no_result > 0 && <> · {st.no_result} registered student(s) have no result for this exam</>}
          </p>}

          <div className="tbl-wrap">
            <table className="sum">
              <thead>
                <tr>
                  <th>SL</th>
                  <th>Position</th>
                  <th>Student ID</th>
                  <th>Roll</th>
                  <th className="l">Name</th>
                  {!view.group && <th>Group</th>}
                  {showSubjects && subjectCols.map((c) => (
                    <th key={c.subject} className="subj" title={c.subject}>
                      {c.code ? <>{c.code}<br /></> : null}<span>{c.subject}</span>
                    </th>
                  ))}
                  <th>Total Marks</th>
                  <th>GPA</th>
                  <th>Grade</th>
                  <th>Result</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  const bySubject = new Map(r.subjects.map((s) => [s.subject, s]))
                  return (
                    <tr key={r.student_id} className={r.passed ? '' : 'fail'}>
                      <td>{i + 1}</td>
                      <td className="b">{r.position ?? '–'}</td>
                      <td>{r.student_id}</td>
                      <td>{r.class_roll || '–'}</td>
                      <td className="l nm">{r.name}{dueFilter !== 'all' || r.dues?.all_clear === false ? <span className="no-print"><DueBadges dues={r.dues} compact /></span> : null}</td>
                      {!view.group && <td>{r.group || '–'}</td>}
                      {showSubjects && subjectCols.map((c) => {
                        const s = bySubject.get(c.subject)
                        if (!s) return <td key={c.subject} className="na">–</td>
                        const f = s.grade.toUpperCase() === 'F'
                        return (
                          <td key={c.subject} className={f ? 'fcell' : ''}>
                            {s.absent ? 'A' : fmtMarks(s.total)}
                            <small>{s.grade}{s.is_optional ? '*' : ''}</small>
                          </td>
                        )
                      })}
                      <td className="rs">{fmtMarks(r.total_marks)}</td>
                      <td className="rs">{r.gpa.toFixed(2)}</td>
                      <td className="rs">{r.grade}</td>
                      <td>
                        {r.passed ? <span className="pass">Passed</span> : (
                          <span className="failtxt" title={r.failed_subjects.join(', ')}>
                            Failed{r.failed_subjects.length > 0 && ` (${r.failed_subjects.length})`}
                          </span>
                        )}
                      </td>
                    </tr>
                  )
                })}
                {rows.length === 0 && (
                  <tr><td colSpan={20} className="empty">No students match these options</td></tr>
                )}
              </tbody>
            </table>
          </div>
          {showSubjects && cfg.show.legend && <p className="r-foot">* Optional subject. A = absent. Red cells = failed subject.</p>}

          {cfg.show.signatures && <div className="signs">
            <div className="sign"><div className="line" />{cfg.sign1}</div>
            <div className="sign"><div className="line" />{cfg.sign2}</div>
          </div>}
        </div>
      )}

      <style jsx>{`
        .report {
          position: relative;
          overflow: hidden;
          background: #fff;
          border: 1px solid #e2e8f0;
          border-radius: 12px;
          padding: 20px;
          font-family: var(--sm-font);
          color: #0f172a;
        }
        .report > :not(.r-wm) { position: relative; z-index: 1; }
        /* a faint overlay on top (Session 57), so shaded table rows can't hide it */
        .r-wm { position: absolute; transform: translate(-50%, -50%); z-index: 2; pointer-events: none; }
        .r-wm img { display: block; width: 100%; height: auto; }
        .r-wm.edit { z-index: 5; pointer-events: auto; cursor: move; outline: 2px dashed #d97706; touch-action: none; user-select: none; }
        .wm-handle { position: absolute; right: -7px; bottom: -7px; width: 14px; height: 14px; border-radius: 3px; background: #fff; border: 2px solid #d97706; cursor: nwse-resize; }
        .sample-tag { margin: 0 0 8px; text-align: center; font-size: 11px; color: #92400e; background: #fef3c7; border-radius: 6px; padding: 3px; font-family: Arial, sans-serif; }
        .r-head {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 14px;
          text-align: center;
          padding-bottom: 10px;
          border-bottom: 2px solid var(--sm-accent);
        }
        .r-logo { height: 62px; width: 62px; object-fit: contain; }
        .r-college { margin: 0; font-size: var(--sm-college-fs); color: var(--sm-college-c, inherit); font-weight: var(--sm-college-fw); font-style: var(--sm-college-fst); font-family: var(--sm-college-ff, inherit); }
        .r-addr { margin: 0; font-size: var(--sm-address-fs); color: var(--sm-address-c, inherit); font-weight: var(--sm-address-fw); font-style: var(--sm-address-fst); font-family: var(--sm-address-ff, inherit); }
        .r-title {
          display: inline-block;
          margin: 6px 0 0;
          background: var(--sm-title-bg);
          font-size: var(--sm-title-fs); color: var(--sm-title-c, inherit); font-weight: var(--sm-title-fw); font-style: var(--sm-title-fst); font-family: var(--sm-title-ff, inherit);
          letter-spacing: 3px;
          padding: 2px 18px;
          border-radius: 999px;
        }
        .r-exam { margin: 4px 0 0; font-size: var(--sm-exam-fs); color: var(--sm-exam-c, inherit); font-weight: var(--sm-exam-fw); font-style: var(--sm-exam-fst); font-family: var(--sm-exam-ff, inherit); }
        .stats { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; margin: 12px 0 10px; }
        .stat {
          display: inline-flex;
          align-items: baseline;
          gap: 7px;
          border: 1px solid #93c5fd;
          background: #eff6ff;
          border-radius: 999px;
          padding: 3px 14px;
          font-family: var(--sm-stats-ff, inherit);
          font-style: var(--sm-stats-fst);
        }
        .stat span { font-size: calc(var(--sm-stats-fs) * 0.73); font-weight: 600; text-transform: uppercase; color: var(--sm-stats-c, var(--sm-accent)); letter-spacing: 0.3px; }
        .stat b { font-size: var(--sm-stats-fs); font-weight: var(--sm-stats-fw); color: var(--sm-stats-c, inherit); }
        .stat.ok { background: #f0fdf4; border-color: #86efac; }
        .stat.ok span, .stat.ok b { color: #166534; }
        .stat.bad { background: #fef2f2; border-color: #fca5a5; }
        .stat.bad span, .stat.bad b { color: #b91c1c; }
        .stat.main { background: var(--sm-accent); border-color: var(--sm-accent); }
        .stat.main span, .stat.main b { color: #fff; }
        .mini-tables { display: flex; flex-wrap: wrap; justify-content: center; gap: 14px; margin-bottom: 8px; }
        .mini { border-collapse: collapse; font-size: var(--sm-mini-fs); color: var(--sm-mini-c, inherit); font-weight: var(--sm-mini-fw); font-style: var(--sm-mini-fst); font-family: var(--sm-mini-ff, inherit); }
        .mini th, .mini td { border: 1px solid #94a3b8; padding: 2px 9px; text-align: center; }
        .mini thead th { background: var(--sm-accent); color: #fff; }
        .mini thead tr + tr th { background: #dbeafe; color: var(--sm-accent); }
        .mini .l { text-align: left; }
        .r-note { margin: 6px 0; font-size: var(--sm-note-fs); color: var(--sm-note-c, inherit); font-weight: var(--sm-note-fw); font-style: var(--sm-note-fst); font-family: var(--sm-note-ff, inherit); }
        .tbl-wrap { overflow-x: auto; }
        .sum { width: 100%; border-collapse: collapse; font-size: var(--sm-tbody-fs); }
        .sum th, .sum td { border: 1px solid #94a3b8; padding: 3px 5px; text-align: center; vertical-align: middle; }
        .sum th { background: var(--sm-thead-bg); font-size: var(--sm-thead-fs); color: var(--sm-thead-c, inherit); font-weight: var(--sm-thead-fw); font-style: var(--sm-thead-fst); font-family: var(--sm-thead-ff, inherit); line-height: 1.15; }
        .sum td { color: var(--sm-tbody-c, inherit); font-weight: var(--sm-tbody-fw); font-style: var(--sm-tbody-fst); font-family: var(--sm-tbody-ff, inherit); }
        .sum th.subj { font-size: calc(var(--sm-thead-fs) * 0.875); min-width: 46px; }
        .sum th.subj span { font-weight: normal; font-size: calc(var(--sm-thead-fs) * 0.79); }
        .sum tbody tr:nth-child(even) { background: #f1f5f9; }
        .sum tr.fail { background: #fef2f2 !important; }
        .sum td small { margin-left: 3px; font-size: 0.8em; color: #475569; }
        .sum td { white-space: nowrap; }
        .sum td.fcell { color: #b91c1c; font-weight: 700; }
        .sum td.fcell small { color: #b91c1c; }
        .sum td.na { color: #94a3b8; }
        .l { text-align: left !important; }
        .sum td.nm { white-space: nowrap; font-size: var(--sm-name-fs); color: var(--sm-name-c, inherit); font-weight: var(--sm-name-fw); font-style: var(--sm-name-fst); font-family: var(--sm-name-ff, inherit); }
        .sum td.rs { font-size: var(--sm-result-fs); color: var(--sm-result-c, inherit); font-weight: var(--sm-result-fw); font-style: var(--sm-result-fst); font-family: var(--sm-result-ff, inherit); }
        .b { font-weight: 700; }
        .pass { color: #166534; font-weight: 700; }
        .failtxt { color: #b91c1c; font-weight: 700; }
        .empty { padding: 14px !important; color: #64748b; font-style: italic; }
        .r-foot { margin: 4px 0 0; font-size: var(--sm-note-fs); color: var(--sm-note-c, inherit); font-weight: var(--sm-note-fw); font-style: var(--sm-note-fst); font-family: var(--sm-note-ff, inherit); font-size: calc(var(--sm-note-fs) * 0.92); }
        .signs { display: flex; justify-content: space-between; margin-top: 46px; font-size: var(--sm-signs-fs); color: var(--sm-signs-c, inherit); font-weight: var(--sm-signs-fw); font-style: var(--sm-signs-fst); font-family: var(--sm-signs-ff, inherit); }
        .sign { text-align: center; }
        .line { width: 190px; border-top: 1px solid #0f172a; margin-bottom: 4px; }
        @media print {
          /* margin 0 = the browser prints no URL / date / page title at the edges; the white border
             is the report's own padding, repeated on every printed page (box-decoration-break) */
          :global(html), :global(body) { margin: 0 !important; padding: 0 !important; }
          :global(aside), :global(header) { display: none !important; }
          :global(.flex-1.overflow-auto) { overflow: visible !important; padding: 0 !important; }
          :global(.flex.min-h-screen), :global(.flex.flex-1.flex-col) { display: block !important; }
          :global(body) { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          :global(.no-print) { display: none !important; }
          .report { border: none; border-radius: 0; padding: 10mm; overflow: visible; -webkit-box-decoration-break: clone; box-decoration-break: clone; }
          .r-wm { position: fixed; outline: none !important; }
          .tbl-wrap { overflow: visible; }
          .sum thead { display: table-header-group; }
          .sum tr { break-inside: avoid; }
          .sum th, .sum td { padding: 2px 4px; }
          .r-logo { height: 50px; width: 50px; }
          .stats { margin: 8px 0 6px; }
          .signs { margin-top: 34px; break-inside: avoid; }
        }
      `}</style>
      {/* paper size follows the saved / previewed design */}
      <style jsx global>{`
        @media print { @page { size: A4 ${cfg.orientation}; margin: 0; } }
      `}</style>
    </PanelLayout>
  )
}
