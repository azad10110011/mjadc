// Typed (comma separated) bulk student entry — Session 29b. Used by Student Management › Bulk Add / Update.
// Each box holds one value per student in the same order; a box marked "same for all" (or with just one value)
// gives every student that value.

export type Mode = 'create' | 'update'
export type Row = Record<string, string | number>

/** Always-shown boxes per mode (all required). */
export const FIXED: Record<Mode, string[]> = {
  create: ['class_roll', 'academic_session', 'student_group', 'name', 'mobile', 'gender'],
  update: ['student_id'],
}
/** Fields whose single value already contains commas: students are separated by ";" or a new line. */
export const LIST_FIELDS = new Set(['selective_subjects', 'present_address', 'permanent_address'])
export const RANGE_FIELDS = new Set(['class_roll', 'student_id'])

/** Split a box into one value per student. "1-50" expands for roll / Student ID. */
export function splitValues(key: string, text: string): string[] {
  const t = text.trim()
  if (!t) return []
  const parts = t.split(LIST_FIELDS.has(key) ? /\s*(?:;|\r?\n)\s*/ : /\s*(?:,|;|\r?\n)\s*/).map((s) => s.trim())
  while (parts.length && parts[parts.length - 1] === '') parts.pop()
  if (!RANGE_FIELDS.has(key)) return parts
  const out: string[] = []
  for (const p of parts) {
    const m = p.match(/^(\d+)\s*-\s*(\d+)$/)
    const a = m ? Number(m[1]) : NaN, b = m ? Number(m[2]) : NaN
    if (m && b >= a && b - a < 3000) {
      for (let x = a; x <= b; x++) out.push(String(x).padStart(m[1].length, '0'))
    } else out.push(p)
  }
  return out
}

/**
 * Typed boxes → sheet-like rows. A box ticked "Same for all" (or holding just one value) fills every row;
 * the other boxes must all have the same number of values.
 */
export function buildTypedRows(boxes: { key: string; label: string; text: string; same: boolean }[], required: Set<string>): { rows: Row[]; error: string } {
  const lists = boxes.map((b) => ({ ...b, vals: b.same && !RANGE_FIELDS.has(b.key) ? (b.text.trim() ? [b.text.trim()] : []) : splitValues(b.key, b.text) }))
  const missing = lists.filter((l) => required.has(l.key) && !l.vals.length)
  if (missing.length) return { rows: [], error: `Fill in: ${missing.map((l) => l.label).join(', ')}` }
  const n = Math.max(0, ...lists.map((l) => l.vals.length))
  if (!n) return { rows: [], error: 'Type at least one value.' }
  if (n > 3000) return { rows: [], error: 'At most 3000 students at a time.' }
  const bad = lists.filter((l) => l.vals.length > 1 && l.vals.length !== n)
  if (bad.length) {
    return { rows: [], error: `Every box must have ${n} values (or just one value for all). ` + bad.map((l) => `${l.label} has ${l.vals.length}`).join(', ') + '.' }
  }
  const rows: Row[] = []
  for (let i = 0; i < n; i++) {
    const r: Row = { __row: i + 1 }
    for (const l of lists) {
      const v = l.vals.length === 1 ? l.vals[0] : l.vals[i]
      if (v !== undefined && v !== '') r[l.key] = v
    }
    rows.push(r)
  }
  return { rows, error: '' }
}

