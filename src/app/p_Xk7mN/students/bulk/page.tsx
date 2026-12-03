'use client'

// Student Management › Bulk Add / Update (Session 29) — admin only.
//  Add new students : fill the template (every field of Add Student incl. admin's custom fields), upload, check, import.
//                     Student ID is built from HSC batch + group + roll like the form; login = Student ID,
//                     first password = mobile (changed at first login).
//  Update students  : pick the fields to change (e.g. selective subjects, blood group, names…), download the sheet
//                     — optionally pre-filled with current data for a class/group/batch — edit and upload.
//                     Only filled cells change; a cell with just "-" clears that field.
// Every upload is checked first (nothing is saved); then only rows without problems are imported.

import { useEffect, useMemo, useState } from 'react'
import * as XLSX from 'xlsx'
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Loader2, Upload, X } from 'lucide-react'
import Link from 'next/link'
import { PanelLayout } from '@/components/layout'
import { Button, Card, CardContent } from '@/components/ui'
import { api } from '@/lib/api'
import { buildTypedRows, FIXED, LIST_FIELDS, RANGE_FIELDS, splitValues, type Mode, type Row } from '@/lib/bulkTyped'

interface Col {
  key: string; label: string; type: string; options: string[]; required: boolean; required_id: boolean; custom: boolean; help: string
}
interface Meta { columns: Col[]; groups: string[]; group_codes: Record<string, string>; blood_groups: string[]; subjects_by_group: Record<string, string[]>; compulsory: string[] }
interface Result { row: number; student_id: string; name: string; status: string; errors: string[]; changes: string[] }

const STATUS: Record<string, { label: string; cls: string }> = {
  will_create: { label: 'Ready to add', cls: 'bg-blue-50 text-blue-800' },
  will_update: { label: 'Ready to update', cls: 'bg-blue-50 text-blue-800' },
  created: { label: 'Added', cls: 'bg-green-50 text-green-800' },
  updated: { label: 'Updated', cls: 'bg-green-50 text-green-800' },
  no_change: { label: 'No change', cls: 'bg-gray-100 text-gray-600' },
  error: { label: 'Problem — skipped', cls: 'bg-red-50 text-red-700' },
}
/** Boxes that start ticked "Same for all" (usually one value for a whole batch). */
const SAME_DEFAULT = new Set(['academic_session', 'student_group', 'class'])
const PLACEHOLDER: Record<string, string> = {
  class_roll: '1, 2, 3, 4   or a range: 1-50',
  student_id: '271001, 271002   or a range: 271001-271050',
  academic_session: '2027',
  student_group: 'Science',
  name: 'Rahim Uddin, Karim Ali, Salma Akter',
  mobile: '01711111111, 01822222222, 01933333333',
  gender: 'Male, Male, Female',
  selective_subjects: '174 175 176 177 178 179 ; 174 175 176 177 265 266   (codes or names)',
  optional_subject: '265 266, 178 179, 265 266',
  present_address: 'Kalia, Narail ; Lohagara, Narail',
  permanent_address: 'Kalia, Narail ; Lohagara, Narail',
  date_of_birth: '25/12/2008, 03/01/2009',
}

const CHECK_CHUNK = 150
const IMPORT_CHUNK: Record<Mode, number> = { create: 20, update: 60 }

const norm = (s: string) => s.replace(/\*/g, '').replace(/\s+/g, ' ').trim().toLowerCase()
const pad = (n: number) => String(n).padStart(2, '0')
/** A cell value as text (dates → YYYY-MM-DD, numbers without exponent). */
function cellText(v: unknown): string {
  if (v === null || v === undefined) return ''
  if (v instanceof Date) return isNaN(v.getTime()) ? '' : `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`
  if (typeof v === 'number') return Number.isInteger(v) ? v.toFixed(0) : String(v)
  if (typeof v === 'boolean') return v ? 'Yes' : 'No'
  return String(v).trim()
}

export default function BulkStudentsPage() {
  const [meta, setMeta] = useState<Meta | null>(null)
  const [mode, setMode] = useState<Mode>('create')
  const [pick, setPick] = useState<Record<string, boolean>>({}) // update: columns to include
  const [prefill, setPrefill] = useState({ on: true, cls: '', group: '', batch: '' })
  const [fileName, setFileName] = useState('')
  const [rows, setRows] = useState<Row[]>([])
  const [ignored, setIgnored] = useState<string[]>([])
  const [results, setResults] = useState<Result[]>([])
  const [phase, setPhase] = useState<'idle' | 'checking' | 'checked' | 'importing' | 'done'>('idle')
  const [progress, setProgress] = useState('')
  const [onlyProblems, setOnlyProblems] = useState(false)
  const [error, setError] = useState('')
  const [downloading, setDownloading] = useState(false)
  // typed entry
  const [method, setMethod] = useState<'file' | 'typed'>('file')
  const [typed, setTyped] = useState<Record<string, { text: string; same: boolean }>>({})
  const [extraKeys, setExtraKeys] = useState<string[]>([])

  useEffect(() => {
    api.get<{ data: Meta }>('/admin/students-bulk/columns')
      .then((r) => setMeta(r.data))
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Could not load the columns'))
  }, [])

  const reset = () => { setRows([]); setResults([]); setFileName(''); setIgnored([]); setPhase('idle'); setProgress(''); setError('') }
  const switchMode = (m: Mode) => { if (m !== mode) { setMode(m); reset(); setTyped({}); setExtraKeys([]) } }

  const cols = useMemo(() => meta?.columns || [], [meta])
  const updatable = cols.filter((c) => c.key !== 'student_id')
  const chosenCols = mode === 'create' ? cols : [cols.find((c) => c.key === 'student_id')!, ...updatable.filter((c) => pick[c.key])].filter(Boolean)
  const header = (c: Col) => c.label + (mode === 'create' && (c.required || c.required_id) ? ' *' : '')

  // ------------------------------------------------------------- template
  const helpSheet = (): XLSX.WorkSheet => {
    const m = meta!
    const aoa: (string | number)[][] = [
      [mode === 'create' ? 'HOW TO ADD STUDENTS' : 'HOW TO UPDATE STUDENTS'],
      [],
      ...(mode === 'create' ? [
        ['• Fill one student per row on the "Students" sheet. Columns marked * are needed.'],
        ['• Student ID: leave empty — it is built from HSC Batch + Group + Class Roll (e.g. 2027, Science, 7 → ' + `27${m.group_codes.Science || '1'}007).`],
        ['• Login = Student ID. First password = Mobile. The student must change it at first login.'],
        ['• Compulsory subjects (' + m.compulsory.join(', ') + ') are added automatically.'],
      ] : [
        ['• Student ID finds the student. Fill only the cells you want to change — empty cells are left as they are.'],
        ['• To clear a value, type just a dash:  -'],
      ]),
      ['• Selective Subjects: separate with commas, e.g.  Physics, Chemistry, Biology'],
      ['• Dates: day first, e.g. 25/12/2008 (or 2008-12-25). Mobile: 11 digits starting with 01.'],
      [],
      ['Column', 'Needed', 'Allowed values / notes'],
      ...chosenCols.map((c) => [c.label, c.required ? 'Yes' : c.required_id ? 'For Student ID' : '', [c.options.join(', '), c.help].filter(Boolean).join(' — ')]),
      [],
      ['Group', 'ID digit', 'Subjects (selective / optional)'],
      ...m.groups.map((g) => [g, m.group_codes[g] || '', (m.subjects_by_group[g] || []).join(', ')]),
    ]
    const ws = XLSX.utils.aoa_to_sheet(aoa)
    ws['!cols'] = [{ wch: 28 }, { wch: 14 }, { wch: 110 }]
    return ws
  }

  const downloadTemplate = async () => {
    if (!meta) return
    if (mode === 'update' && chosenCols.length < 2) { setError('Tick at least one field to update.'); return }
    setError('')
    setDownloading(true)
    try {
      const head = chosenCols.map(header)
      let body: (string | number)[][] = []
      if (mode === 'update' && prefill.on) {
        const r = await api.get<{ data: Record<string, unknown>[] }>('/admin/students')
        const list = r.data.filter((s) =>
          (!prefill.cls || s.class === prefill.cls) && (!prefill.group || s.student_group === prefill.group) && (!prefill.batch || String(s.academic_session ?? '') === prefill.batch))
        body = list.map((s) => {
          let cf: Record<string, unknown> = {}
          try { cf = typeof s.custom_fields === 'string' ? JSON.parse(s.custom_fields) || {} : (s.custom_fields as Record<string, unknown>) || {} } catch { cf = {} }
          return chosenCols.map((c) => {
            if (c.custom) return cellText(cf[c.label])
            const v = s[c.key]
            if (c.key === 'selective_subjects') return Array.isArray(v) ? (v as string[]).join(', ') : ''
            if (c.key === 'gender') return v === 'female' ? 'Female' : v === 'male' ? 'Male' : ''
            if (c.key === 'date_of_birth' && v) { const d = String(v).slice(0, 10).split('-'); return d.length === 3 ? `${d[2]}/${d[1]}/${d[0]}` : String(v) }
            return cellText(v)
          })
        })
        if (!body.length) { setError('No students match that class / group / batch.'); return }
      }
      const ws = XLSX.utils.aoa_to_sheet([head, ...body])
      ws['!cols'] = chosenCols.map((c) => ({ wch: Math.max(12, Math.min(40, header(c).length + 4)) }))
      // Student ID, mobiles and rolls as text so Excel keeps leading zeros
      const textCols = new Set(['student_id', 'mobile', 'parent_mobile', 'whatsapp', 'class_roll', 'academic_session'])
      const range = XLSX.utils.decode_range(ws['!ref'] || 'A1')
      chosenCols.forEach((c, ci) => {
        if (!textCols.has(c.key)) return
        for (let r = 1; r <= Math.max(range.e.r, 500); r++) {
          const ref = XLSX.utils.encode_cell({ r, c: ci })
          const cell = ws[ref] || (ws[ref] = { t: 's', v: '' })
          cell.t = 's'; cell.v = String(cell.v ?? ''); cell.z = '@'
        }
      })
      ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(range.e.r, 500), c: chosenCols.length - 1 } })
      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, 'Students')
      XLSX.utils.book_append_sheet(wb, helpSheet(), 'Help')
      const tag = mode === 'create' ? 'Add' : `Update${prefill.on && prefill.cls ? '-' + prefill.cls : ''}${prefill.on && prefill.group ? '-' + prefill.group.replace(/\s+/g, '') : ''}`
      XLSX.writeFile(wb, `Students-${tag}-Template.xlsx`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not make the template')
    } finally {
      setDownloading(false)
    }
  }

  // ------------------------------------------------------------- read file
  const readFile = async (f: File) => {
    reset()
    setFileName(f.name)
    try {
      const wb = XLSX.read(await f.arrayBuffer(), { type: 'array', cellDates: true })
      const sheetName = wb.SheetNames.find((n) => n.toLowerCase() === 'students') || wb.SheetNames[0]
      const aoa = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheetName], { header: 1, raw: true, defval: '' })
      if (aoa.length < 2) { setError('The sheet has no student rows.'); return }
      const heads = (aoa[0] as unknown[]).map((h) => cellText(h))
      const map: (Col | null)[] = heads.map((h) => cols.find((c) => norm(c.label) === norm(h) || norm(c.key) === norm(h)) || null)
      setIgnored(heads.filter((h, i) => h && !map[i]))
      if (!map.some((c) => c?.key === 'student_id') && mode === 'update') { setError('The sheet needs a "Student ID" column to update students.'); return }
      if (!map.some(Boolean)) { setError('None of the column headings match. Use the template from step 1.'); return }
      const out: Row[] = []
      aoa.slice(1).forEach((line, i) => {
        const row: Row = { __row: i + 2 }
        let any = false
        ;(line as unknown[]).forEach((v, ci) => {
          const c = map[ci]
          if (!c) return
          const t = cellText(v)
          if (t !== '') { row[c.key] = t; any = true }
        })
        if (any) out.push(row)
      })
      if (!out.length) { setError('The sheet has no student rows.'); return }
      if (out.length > 3000) { setError('Please import at most 3000 students per file.'); return }
      setRows(out)
      await check(out)
    } catch (e) {
      setError(e instanceof Error ? `Could not read the file: ${e.message}` : 'Could not read the file')
    }
  }

  // ------------------------------------------------------------- check (dry run) + import
  const send = async (list: Row[], dry: boolean, chunk: number, label: string): Promise<Result[]> => {
    const out: Result[] = []
    let seen: Record<string, number> = {}
    for (let i = 0; i < list.length; i += chunk) {
      setProgress(`${label} ${Math.min(i + chunk, list.length)} of ${list.length}…`)
      const r = await api.post<{ data: { results: Result[]; seen_ids: Record<string, number> } }>('/admin/students-bulk',
        { mode, dry_run: dry, rows: list.slice(i, i + chunk), seen_ids: seen })
      out.push(...r.data.results)
      seen = r.data.seen_ids || seen
      if (!dry) setResults((prev) => mergeResults(prev, r.data.results))
    }
    return out
  }

  const check = async (list: Row[]) => {
    setPhase('checking')
    setError('')
    try {
      const res = await send(list, true, CHECK_CHUNK, 'Checking')
      setResults(res)
      setPhase('checked')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Check failed')
      setPhase('idle')
    } finally { setProgress('') }
  }

  const importRows = async () => {
    const okRows = new Set(results.filter((r) => r.status === 'will_create' || r.status === 'will_update').map((r) => r.row))
    const list = rows.filter((r) => okRows.has(Number(r.__row)))
    if (!list.length) return
    if (!confirm(mode === 'create' ? `Add ${list.length} new student(s)?` : `Update ${list.length} student(s)?`)) return
    setPhase('importing')
    setError('')
    try {
      await send(list, false, IMPORT_CHUNK[mode], mode === 'create' ? 'Adding' : 'Updating')
      setPhase('done')
    } catch (e) {
      setError((e instanceof Error ? e.message : 'Import stopped') + ' — rows above marked Added/Updated were saved; fix the problem and upload the rest again.')
      setPhase('done')
    } finally { setProgress('') }
  }

  const downloadReport = () => {
    const ws = XLSX.utils.aoa_to_sheet([
      ['Row', 'Student ID', 'Name', 'Result', 'Details'],
      ...results.map((r) => [r.row, r.student_id, r.name, STATUS[r.status]?.label || r.status, r.errors.length ? r.errors.join('; ') : changeLabels(r.changes)]),
    ])
    ws['!cols'] = [{ wch: 6 }, { wch: 14 }, { wch: 28 }, { wch: 16 }, { wch: 100 }]
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Result')
    XLSX.writeFile(wb, `Students-${mode === 'create' ? 'Add' : 'Update'}-Result.xlsx`)
  }

  const labelOf = useMemo(() => {
    const m: Record<string, string> = {}
    for (const c of cols) m[c.key] = c.label
    m.custom_fields = 'custom fields'
    m.address = ''
    return m
  }, [cols])
  const changeLabels = (keys: string[]) => keys.map((k) => labelOf[k] ?? k).filter(Boolean).join(', ')

  // ------------------------------------------------------------- typed entry
  const typedKeys = [...FIXED[mode], ...extraKeys]
  const box = (k: string) => typed[k] ?? { text: '', same: SAME_DEFAULT.has(k) && !RANGE_FIELDS.has(k) }
  const setBox = (k: string, patch: Partial<{ text: string; same: boolean }>) => setTyped((t) => ({ ...t, [k]: { ...box(k), ...patch } }))
  const colOf = (k: string) => cols.find((c) => c.key === k)
  const addable = cols.filter((c) => !typedKeys.includes(c.key) && !(mode === 'create' && c.key === 'student_id'))
  const built = useMemo(() => {
    if (method !== 'typed' || !meta) return { rows: [] as Row[], error: '' }
    const boxes = typedKeys.map((k) => ({ key: k, label: colOf(k)?.label || k, ...box(k) }))
    return buildTypedRows(boxes, new Set(FIXED[mode]))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [method, meta, mode, typed, extraKeys])
  const valueCount = (k: string) => {
    const b = box(k)
    if (!b.text.trim()) return ''
    return b.same && !RANGE_FIELDS.has(k) ? 'same for all' : `${splitValues(k, b.text).length} value(s)`
  }
  const hintFor = (k: string) => {
    const c = colOf(k)
    if (!c || !meta) return ''
    if (k === 'student_group') return `Allowed: ${meta.groups.join(', ')}`
    if (k === 'selective_subjects') return 'Paper/subject codes (compulsory codes are ignored) or names. Separate students with ; or a new line'
    if (k === 'optional_subject') return 'One subject per student: its codes with a space (265 266) or its name. Separate students with commas'
    if (LIST_FIELDS.has(k)) return 'Separate students with ; or a new line'
    if (c.options.length) return `Allowed: ${c.options.join(', ')}`
    return c.help
  }
  const checkTyped = () => {
    if (built.error) { setError(built.error); return }
    reset()
    setRows(built.rows)
    void check(built.rows)
  }

  const count = (s: string[]) => results.filter((r) => s.includes(r.status)).length
  const ready = count(['will_create', 'will_update'])
  const problems = count(['error'])
  const shown = onlyProblems ? results.filter((r) => r.status === 'error') : results
  const busy = phase === 'checking' || phase === 'importing'

  return (
    <PanelLayout role="admin" title="Bulk Add / Update Students">
      <div className="mx-auto max-w-6xl space-y-4">
        <div className="flex flex-wrap gap-2">
          {([['create', 'Add new students'], ['update', 'Update existing students']] as const).map(([m, l]) => (
            <button key={m} type="button" disabled={busy} onClick={() => switchMode(m)}
              className={`rounded-lg px-4 py-2 text-sm font-medium ${mode === m ? 'bg-blue-600 text-white' : 'bg-white text-gray-700 ring-1 ring-gray-200 hover:bg-gray-50'}`}>{l}</button>
          ))}
          <label className="flex items-center gap-2 text-sm text-gray-700">
            <span className="font-medium">Input:</span>
            <select value={method} disabled={busy} onChange={(e) => { setMethod(e.target.value as 'file' | 'typed'); reset() }}
              className="h-9 rounded-lg border border-gray-300 bg-white px-2 text-sm">
              <option value="file">Excel / CSV file</option>
              <option value="typed">Type values (comma separated)</option>
            </select>
          </label>
          <Link href="/p_Xk7mN/students/photos" className="ml-auto self-center text-sm font-medium text-blue-700 hover:underline">Bulk Photo Upload →</Link>
        </div>

        {error && <p role="alert" className="flex items-start gap-2 rounded-lg bg-red-50 px-4 py-2.5 text-sm text-red-700"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {error}</p>}

        {/* typed entry */}
        {method === 'typed' && (
          <Card>
            <CardContent className="space-y-3 pt-6">
              <h3 className="font-semibold text-gray-900">1. Type the values</h3>
              <p className="text-sm text-gray-600">
                {mode === 'create'
                  ? <>Type the values of each field in the <b>same order</b> — the 1st value of every box is the 1st student. Class Roll, HSC Batch and Group build the Student ID.</>
                  : <>Type the <b>Student IDs</b>, then add the fields to change with the same order of values. Empty values are left unchanged; <b>-</b> clears a value.</>}
                {' '}Separate values with commas (or new lines). Tick <b>Same for all</b> to give every student the same value.
              </p>
              {!meta ? <p className="text-sm text-gray-500">Loading…</p> : (
                <>
                  <div className="grid gap-3 md:grid-cols-2">
                    {typedKeys.map((k) => {
                      const c = colOf(k)
                      const fixed = FIXED[mode].includes(k)
                      const b = box(k)
                      const canSame = !RANGE_FIELDS.has(k)
                      return (
                        <div key={k} className="rounded-lg border border-gray-200 p-3">
                          <div className="mb-1.5 flex items-center gap-2">
                            <label htmlFor={`tb-${k}`} className="text-sm font-medium text-gray-800">{c?.label || k}{fixed && <span className="text-red-600"> *</span>}</label>
                            <span className="text-[11px] text-gray-400">{valueCount(k)}</span>
                            {canSame && (
                              <label className="ml-auto flex items-center gap-1 text-xs text-gray-600">
                                <input type="checkbox" className="h-3.5 w-3.5" checked={b.same} onChange={(e) => setBox(k, { same: e.target.checked })} /> Same for all
                              </label>
                            )}
                            {!fixed && (
                              <button type="button" onClick={() => { setExtraKeys((x) => x.filter((y) => y !== k)); setTyped((t) => { const n = { ...t }; delete n[k]; return n }) }}
                                aria-label={`Remove ${c?.label || k}`} className={`${canSame ? '' : 'ml-auto'} rounded p-0.5 text-gray-400 hover:bg-gray-100 hover:text-red-600`}>
                                <X className="h-4 w-4" />
                              </button>
                            )}
                          </div>
                          <textarea id={`tb-${k}`} value={b.text} onChange={(e) => setBox(k, { text: e.target.value })} rows={b.same && canSame ? 1 : 2}
                            placeholder={b.same && canSame ? (PLACEHOLDER[k]?.split(/[,;]/)[0] || 'One value for every student') : (PLACEHOLDER[k] || 'value 1, value 2, value 3')}
                            className="w-full resize-y rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500" />
                          {hintFor(k) && <p className="mt-1 text-[11px] text-gray-500">{hintFor(k)}</p>}
                        </div>
                      )
                    })}
                  </div>
                  <select value="" onChange={(e) => { const k = e.target.value; if (k) { setExtraKeys((x) => [...x, k]) } }}
                    className="h-10 w-full rounded-lg border border-dashed border-blue-400 bg-blue-50/40 px-3 text-sm font-medium text-blue-800 sm:w-80">
                    <option value="">+ Add another field…</option>
                    {addable.map((c) => <option key={c.key} value={c.key}>{c.label}{c.custom ? ' (custom)' : ''}</option>)}
                  </select>

                  {/* preview */}
                  {built.error ? (
                    typedKeys.some((k) => box(k).text.trim()) && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">{built.error}</p>
                  ) : built.rows.length > 0 && (
                    <div className="space-y-1">
                      <p className="text-sm text-gray-700"><b>{built.rows.length}</b> student(s){built.rows.length > 8 ? ' — first 8 shown' : ''}:</p>
                      <div className="overflow-x-auto rounded-lg border border-gray-200">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-gray-50 text-gray-500"><tr><th className="px-2 py-1.5">#</th>{typedKeys.map((k) => <th key={k} className="whitespace-nowrap px-2 py-1.5">{colOf(k)?.label || k}</th>)}</tr></thead>
                          <tbody className="divide-y divide-gray-100">
                            {built.rows.slice(0, 8).map((r) => (
                              <tr key={String(r.__row)}><td className="px-2 py-1 text-gray-400">{r.__row}</td>{typedKeys.map((k) => <td key={k} className="max-w-[14rem] truncate px-2 py-1">{String(r[k] ?? '')}</td>)}</tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                  <Button onClick={checkTyped} disabled={busy || !built.rows.length}>
                    {phase === 'checking' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-2 h-4 w-4" />}
                    Check {built.rows.length || ''} student(s)
                  </Button>
                  {progress && <p className="flex items-center gap-2 text-sm text-blue-700"><Loader2 className="h-4 w-4 animate-spin" /> {progress}</p>}
                </>
              )}
            </CardContent>
          </Card>
        )}

        {/* step 1 */}
        {method === 'file' && <Card>
          <CardContent className="space-y-3 pt-6">
            <h3 className="font-semibold text-gray-900">1. Download the template</h3>
            {!meta ? <p className="text-sm text-gray-500">Loading columns…</p> : mode === 'create' ? (
              <p className="text-sm text-gray-600">
                The sheet has every field of <b>Add Student</b>{cols.some((c) => c.custom) ? ' including your custom fields' : ''} ({cols.length} columns).
                Columns marked <b>*</b> are needed. The <b>Help</b> sheet lists the allowed groups, subjects and blood groups.
              </p>
            ) : (
              <>
                <p className="text-sm text-gray-600">Tick the fields you want to change. <b>Student ID</b> is always included to find each student.</p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="text-xs font-medium text-blue-700 hover:underline" onClick={() => setPick(Object.fromEntries(updatable.map((c) => [c.key, true])))}>Select all</button>
                  <button type="button" className="text-xs font-medium text-blue-700 hover:underline" onClick={() => setPick({})}>Clear</button>
                </div>
                <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-4">
                  {updatable.map((c) => (
                    <label key={c.key} className="flex cursor-pointer items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-sm hover:bg-gray-50">
                      <input type="checkbox" className="h-4 w-4" checked={!!pick[c.key]} onChange={(e) => setPick((p) => ({ ...p, [c.key]: e.target.checked }))} />
                      <span className="truncate">{c.label}</span>
                      {c.custom && <span className="ml-auto rounded bg-purple-50 px-1.5 text-[10px] text-purple-700">custom</span>}
                    </label>
                  ))}
                </div>
                <label className="flex items-center gap-2 text-sm text-gray-700">
                  <input type="checkbox" className="h-4 w-4" checked={prefill.on} onChange={(e) => setPrefill({ ...prefill, on: e.target.checked })} />
                  Fill the sheet with the students&apos; current data (edit only what should change)
                </label>
                {prefill.on && (
                  <div className="flex flex-wrap gap-2 pl-6">
                    <select value={prefill.cls} onChange={(e) => setPrefill({ ...prefill, cls: e.target.value })} className="h-9 rounded-lg border border-gray-300 px-2 text-sm">
                      <option value="">All classes</option><option value="11th">11th</option><option value="12th">12th</option><option value="Old">Old</option>
                    </select>
                    <select value={prefill.group} onChange={(e) => setPrefill({ ...prefill, group: e.target.value })} className="h-9 rounded-lg border border-gray-300 px-2 text-sm">
                      <option value="">All groups</option>{meta.groups.map((g) => <option key={g} value={g}>{g}</option>)}
                    </select>
                    <input value={prefill.batch} onChange={(e) => setPrefill({ ...prefill, batch: e.target.value.replace(/\D/g, '').slice(0, 4) })} placeholder="HSC batch (any)" className="h-9 w-36 rounded-lg border border-gray-300 px-2 text-sm" />
                  </div>
                )}
              </>
            )}
            <Button variant="secondary" onClick={() => void downloadTemplate()} disabled={!meta || downloading}>
              {downloading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />} Download template (.xlsx)
            </Button>
          </CardContent>
        </Card>}

        {/* step 2 */}
        {method === 'file' && <Card>
          <CardContent className="space-y-3 pt-6">
            <h3 className="font-semibold text-gray-900">2. Upload the filled sheet</h3>
            <label className={`flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed border-gray-300 p-6 text-center text-sm text-gray-600 hover:border-blue-400 hover:bg-blue-50/40 ${busy || !meta ? 'pointer-events-none opacity-60' : ''}`}>
              <FileSpreadsheet className="h-8 w-8 text-green-600" />
              <span><b className="text-blue-700">Choose a file</b> (.xlsx, .xls or .csv)</span>
              {fileName && <span className="text-xs text-gray-500">{fileName} · {rows.length} row(s)</span>}
              <input type="file" accept=".xlsx,.xls,.csv" className="sr-only" disabled={busy || !meta}
                onChange={(e) => { const f = e.target.files?.[0]; if (f) void readFile(f); e.target.value = '' }} />
            </label>
            {ignored.length > 0 && <p className="text-xs text-amber-700">Ignored columns (heading not recognised): {ignored.join(', ')}</p>}
            {progress && <p className="flex items-center gap-2 text-sm text-blue-700"><Loader2 className="h-4 w-4 animate-spin" /> {progress}</p>}
          </CardContent>
        </Card>}

        {/* step 3 */}
        {results.length > 0 && (
          <Card>
            <CardContent className="space-y-3 pt-6">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="mr-auto font-semibold text-gray-900">3. {phase === 'done' ? 'Result' : 'Check and import'}</h3>
                <span className="rounded bg-blue-50 px-2 py-1 text-xs text-blue-800">{phase === 'done' ? `${count(['created', 'updated'])} saved` : `${ready} ready`}</span>
                {count(['no_change']) > 0 && <span className="rounded bg-gray-100 px-2 py-1 text-xs text-gray-600">{count(['no_change'])} no change</span>}
                {problems > 0 && <span className="rounded bg-red-50 px-2 py-1 text-xs text-red-700">{problems} with problems</span>}
                <label className="flex items-center gap-1.5 text-xs text-gray-600"><input type="checkbox" checked={onlyProblems} onChange={(e) => setOnlyProblems(e.target.checked)} /> Only problems</label>
                <Button size="sm" variant="outline" onClick={downloadReport}><Download className="mr-1 h-3.5 w-3.5" /> Report</Button>
                {phase !== 'done' && (
                  <Button size="sm" onClick={() => void importRows()} disabled={busy || ready === 0}>
                    <Upload className="mr-1 h-3.5 w-3.5" /> {mode === 'create' ? `Add ${ready} student(s)` : `Update ${ready} student(s)`}
                  </Button>
                )}
                {phase === 'done' && <Button size="sm" variant="secondary" onClick={reset}><X className="mr-1 h-3.5 w-3.5" /> Start over</Button>}
              </div>
              {phase === 'checked' && problems > 0 && (
                <p className="text-xs text-gray-600">Rows with problems are <b>skipped</b>. Fix them in the sheet and upload it again (already added students will then show “already exists”).</p>
              )}
              {phase === 'done' && mode === 'create' && count(['created']) > 0 && (
                <p className="flex items-center gap-2 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">
                  <CheckCircle2 className="h-4 w-4 shrink-0" /> Students can log in with their Student ID; the first password is their mobile number.
                  <Link href="/p_Xk7mN/students/photos" className="ml-auto font-medium underline">Upload their photos →</Link>
                </p>
              )}
              <div className="max-h-[60vh] overflow-auto rounded-lg border border-gray-200">
                <table className="w-full text-left text-sm">
                  <thead className="sticky top-0 bg-gray-50 text-xs uppercase text-gray-500">
                    <tr><th className="px-3 py-2">Row</th><th className="px-3 py-2">Student ID</th><th className="px-3 py-2">Name</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">Details</th></tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {shown.map((r) => (
                      <tr key={r.row} className={r.status === 'error' ? 'bg-red-50/40' : ''}>
                        <td className="px-3 py-2 text-gray-500">{r.row}</td>
                        <td className="px-3 py-2 font-mono text-xs">{r.student_id || '—'}</td>
                        <td className="px-3 py-2">{r.name || '—'}</td>
                        <td className="px-3 py-2"><span className={`whitespace-nowrap rounded px-2 py-0.5 text-xs font-medium ${STATUS[r.status]?.cls || ''}`}>{STATUS[r.status]?.label || r.status}</span></td>
                        <td className="px-3 py-2 text-xs">
                          {r.errors.length
                            ? <ul className="list-disc space-y-0.5 pl-4 text-red-700">{r.errors.map((e, i) => <li key={i}>{e}</li>)}</ul>
                            : <span className="text-gray-600">{changeLabels(r.changes)}</span>}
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

/** Replace results of the same sheet rows with newer ones. */
function mergeResults(prev: Result[], next: Result[]): Result[] {
  const byRow = new Map(next.map((r) => [r.row, r]))
  return prev.map((r) => byRow.get(r.row) || r)
}
