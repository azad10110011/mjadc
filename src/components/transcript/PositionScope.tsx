'use client'

// Session 39: admin decides how the exam merit position is counted — across the whole exam
// (all groups together) or within each student's own group. One site setting ("position_scope")
// used by the transcript, Result Summary and the student's own result.

import { useEffect, useState } from 'react'
import { api } from '@/lib/api'

export type PositionScope = 'all' | 'group'

export function PositionScopeSelect({ editable, onChanged }: { editable: boolean; onChanged?: (v: PositionScope) => void }) {
  const [value, setValue] = useState<PositionScope | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    let alive = true
    api.get<{ data: { setting_value: string } }>('/settings/position_scope')
      .then((r) => { if (alive) setValue(String(r.data?.setting_value ?? '').replace(/"/g, '').trim() === 'group' ? 'group' : 'all') })
      .catch(() => { if (alive) setValue('all') })
    return () => { alive = false }
  }, [])

  const save = async (v: PositionScope) => {
    const before = value
    setValue(v); setBusy(true); setNote(null)
    try {
      await api.put('/admin/settings/position_scope', { setting_value: v })
      setNote({ ok: true, text: 'Saved — generate again to see the new positions.' })
      onChanged?.(v)
    } catch (e) {
      setValue(before)
      setNote({ ok: false, text: e instanceof Error ? e.message : 'Could not save' })
    } finally { setBusy(false) }
  }

  const label = value === 'group' ? 'Within own group (Science, Humanities, Business… separately)' : 'Within all groups (whole class together)'
  return (
    <div className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2.5">
      <label htmlFor="pos-scope" className="mb-1 block text-sm font-medium text-gray-700">Exam position counted</label>
      {editable ? (
        <select id="pos-scope" value={value ?? 'all'} disabled={value === null || busy} onChange={(e) => void save(e.target.value as PositionScope)}
          className="w-full max-w-md rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500">
          <option value="all">Within all groups (whole class together)</option>
          <option value="group">Within own group (each group separately)</option>
        </select>
      ) : (
        <p className="text-sm text-gray-800">{value === null ? '…' : label}</p>
      )}
      <p className="mt-1 text-xs text-gray-500">
        Used for the position on transcripts, Result Summary and students&apos; own results.
        {editable ? ' Only admin can change it.' : ' Set by the admin.'}
      </p>
      {note && <p className={`mt-1 text-xs ${note.ok ? 'text-green-700' : 'text-red-600'}`}>{note.text}</p>}
    </div>
  )
}
