// Admin › Upload Marks (bulk) — Excel template + import (Session 34).
// Template: one row per student, columns "Student ID", "Name", "Group", then one column per mark part
// (CQ / MCQ / Practical …, header shows the full mark). Write a number, or "A" for absent in that part.
import * as XLSX from 'xlsx'

export interface MarkPart { part_name: string; full_mark: number; pass_mark: number }
export interface MarkRow {
  student_id: string
  name: string
  student_group?: string | null
  class_roll?: string | null
  partsData: Record<string, number>
  absentIn: string[]
  admin_absent?: boolean
}

const partHeader = (p: MarkPart) => `${p.part_name} (${p.full_mark})`
const norm = (s: unknown) => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ')

export function templateWorkbook(rows: MarkRow[], parts: MarkPart[], title: string): XLSX.WorkBook {
  const head = ['Student ID', 'Name', 'Group', ...parts.map(partHeader)]
  const body = rows.map((r) => [
    r.student_id, r.name, r.student_group || '',
    ...parts.map((p) => (r.admin_absent || r.absentIn.includes(p.part_name) ? 'A' : (r.partsData[p.part_name] ?? ''))),
  ])
  const ws = XLSX.utils.aoa_to_sheet([head, ...body])
  ws['!cols'] = [{ wch: 14 }, { wch: 30 }, { wch: 12 }, ...parts.map(() => ({ wch: 12 }))]
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Marks')
  const help = XLSX.utils.aoa_to_sheet([
    [title],
    [],
    ['How to fill'],
    ['• Do not change the "Student ID" column. Name and Group are only for reading.'],
    ['• Write the mark in each part column (0 up to the number in brackets).'],
    ['• Write A for a student who was absent in that part.'],
    ['• A blank cell leaves that mark as it is now.'],
    ['• Then use "Upload Excel" on the same page, check the marks, and press Save.'],
  ])
  help['!cols'] = [{ wch: 90 }]
  XLSX.utils.book_append_sheet(wb, help, 'Help')
  return wb
}

export interface ImportResult {
  rows: MarkRow[]
  filled: number          // students whose marks came from the file
  unknown: string[]       // Student IDs in the file that are not in this list
  errors: string[]        // bad cells (kept as they were)
  skippedAbsent: number   // rows the admin marked absent for this exam (locked)
  missingParts: string[]  // part columns not found in the file
}

/** Read the first sheet and apply it to the loaded students. Never touches rows not in the file. */
export function applyWorkbook(data: ArrayBuffer, rows: MarkRow[], parts: MarkPart[]): ImportResult {
  const wb = XLSX.read(data, { type: 'array' })
  const ws = wb.Sheets[wb.SheetNames[0]]
  if (!ws) throw new Error('The file has no sheet')
  const aoa = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, blankrows: false, defval: '' })
  // header row = first row containing a "Student ID" / "ID" / "Roll" cell
  const hIdx = aoa.findIndex((r) => r.some((c) => ['student id', 'id', 'roll', 'student_id'].includes(norm(c))))
  if (hIdx < 0) throw new Error('Could not find the "Student ID" column. Use the downloaded template.')
  const head = aoa[hIdx].map(norm)
  const idCol = head.findIndex((h) => ['student id', 'student_id', 'id', 'roll'].includes(h))
  const partCol: Record<string, number> = {}
  const missingParts: string[] = []
  for (const p of parts) {
    const want = norm(p.part_name)
    const i = head.findIndex((h) => h === want || h === norm(partHeader(p)) || h.replace(/\s*\(.*\)\s*$/, '') === want)
    if (i >= 0) partCol[p.part_name] = i
    else missingParts.push(p.part_name)
  }
  if (!Object.keys(partCol).length) throw new Error(`No mark columns found. Expected: ${parts.map((p) => p.part_name).join(', ')}`)

  const byId = new Map(rows.map((r, i) => [norm(r.student_id), i]))
  const out = rows.map((r) => ({ ...r, partsData: { ...r.partsData }, absentIn: [...r.absentIn] }))
  const unknown: string[] = []
  const errors: string[] = []
  const touched = new Set<number>()
  let skippedAbsent = 0

  for (const line of aoa.slice(hIdx + 1)) {
    const id = String(line[idCol] ?? '').trim()
    if (!id) continue
    const idx = byId.get(norm(id))
    if (idx === undefined) { unknown.push(id); continue }
    const row = out[idx]
    if (row.admin_absent) { skippedAbsent++; continue }
    let changed = false
    for (const p of parts) {
      const c = partCol[p.part_name]
      if (c === undefined) continue
      const raw = line[c]
      const txt = String(raw ?? '').trim()
      if (txt === '') continue
      if (['a', 'ab', 'abs', 'absent'].includes(txt.toLowerCase())) {
        if (!row.absentIn.includes(p.part_name)) row.absentIn.push(p.part_name)
        row.partsData[p.part_name] = 0
        changed = true
        continue
      }
      const n = typeof raw === 'number' ? raw : Number(txt)
      if (!Number.isFinite(n) || n < 0 || n > p.full_mark) {
        errors.push(`${id} · ${p.part_name}: "${txt}" (must be 0–${p.full_mark} or A)`)
        continue
      }
      row.partsData[p.part_name] = Math.round(n * 100) / 100
      row.absentIn = row.absentIn.filter((x) => x !== p.part_name)
      changed = true
    }
    if (changed) touched.add(idx)
  }
  return { rows: out, filled: touched.size, unknown, errors, skippedAbsent, missingParts }
}
