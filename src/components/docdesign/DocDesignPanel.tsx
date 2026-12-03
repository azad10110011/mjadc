'use client'

// Reusable "Design" panel for the Transcript and Admit Card pages (Session 131).
// Loads the saved look, lets admin change colors / font / orientation with a LIVE preview (onChange fires
// on every change), and Save / Reset to the server. The parent applies `value` to its document preview.

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui'
import { api } from '@/lib/api'
import { DocType, DocDesign, DOC_DESIGN_DEFAULTS } from '@/lib/docDesign'
import { Palette, RotateCcw, Save, Loader2 } from 'lucide-react'

const COLORS: { key: keyof DocDesign; label: string }[] = [
  { key: 'bg', label: 'Background' },
  { key: 'text', label: 'Text' },
  { key: 'accent', label: 'Main / headings' },
  { key: 'accent_text', label: 'Text on headings' },
  { key: 'title', label: 'Title / exam' },
  { key: 'border', label: 'Table border' },
]

export function DocDesignPanel({ type, value, onChange }: {
  type: DocType
  value: DocDesign
  onChange: (d: DocDesign) => void
}) {
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState('')

  // Load the saved design once.
  useEffect(() => {
    let alive = true
    api.get<{ data: { design: DocDesign } }>(`/admin/doc-design?type=${type}`)
      .then((r) => { if (alive) onChange(r.data.design) })
      .catch(() => {})
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type])

  const set = (patch: Partial<DocDesign>) => onChange({ ...value, ...patch })

  const save = async () => {
    setSaving(true); setMsg('')
    try {
      await api.put('/admin/doc-design', { type, ...value })
      setMsg('Saved. New printouts use this look.')
    } catch (e: unknown) {
      setMsg(e instanceof Error ? e.message : 'Save failed')
    } finally { setSaving(false) }
  }
  const reset = async () => {
    setSaving(true); setMsg('')
    try {
      const r = await api.post<{ data: { design: DocDesign } }>('/admin/doc-design/reset', { type })
      onChange(r.data.design); setMsg('Reset to the default look.')
    } catch (e: unknown) {
      setMsg(e instanceof Error ? e.message : 'Reset failed')
    } finally { setSaving(false) }
  }

  return (
    <div className="no-print mb-6 rounded-xl border border-gray-200 bg-white">
      <button type="button" onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between px-5 py-3 text-left">
        <span className="flex items-center gap-2 font-semibold text-gray-800"><Palette className="h-5 w-5" /> Design &amp; orientation</span>
        <span className="text-sm text-gray-500">{open ? 'Hide' : 'Customize look'}</span>
      </button>

      {open && (
        <div className="space-y-4 border-t border-gray-100 px-5 py-4">
          <div className="flex flex-wrap items-center gap-6">
            <div>
              <span className="mb-1 block text-xs font-medium text-gray-600">Orientation</span>
              <div className="flex gap-1 rounded-lg bg-gray-100 p-1 text-sm">
                {(['portrait', 'landscape'] as const).map((o) => (
                  <button key={o} type="button" onClick={() => set({ orientation: o })}
                    className={`rounded-md px-3 py-1 capitalize ${value.orientation === o ? 'bg-white shadow text-gray-900' : 'text-gray-600'}`}>{o}</button>
                ))}
              </div>
            </div>
            <div>
              <span className="mb-1 block text-xs font-medium text-gray-600">Font</span>
              <div className="flex gap-1 rounded-lg bg-gray-100 p-1 text-sm">
                {(['serif', 'sans'] as const).map((f) => (
                  <button key={f} type="button" onClick={() => set({ font: f })}
                    className={`rounded-md px-3 py-1 capitalize ${value.font === f ? 'bg-white shadow text-gray-900' : 'text-gray-600'}`}>{f === 'serif' ? 'Serif' : 'Sans'}</button>
                ))}
              </div>
            </div>
            <label className="text-xs font-medium text-gray-600">Watermark
              <input type="range" min={0} max={40} value={value.watermark_opacity}
                onChange={(e) => set({ watermark_opacity: Number(e.target.value) })} className="ml-2 align-middle" />
              <span className="ml-1 text-gray-500">{value.watermark_opacity}%</span>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {COLORS.map((c) => (
              <label key={c.key} className="text-xs text-gray-600">
                {c.label}
                <span className="mt-1 flex items-center gap-2">
                  <input type="color" value={String(value[c.key])} onChange={(e) => set({ [c.key]: e.target.value } as Partial<DocDesign>)}
                    className="h-8 w-10 rounded border border-gray-300" aria-label={c.label} />
                  <code className="text-[11px] text-gray-500">{String(value[c.key])}</code>
                </span>
              </label>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={save} disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save
            </Button>
            <Button size="sm" variant="outline" onClick={reset} disabled={saving}>
              <RotateCcw className="h-4 w-4" /> Reset to default
            </Button>
            <Button size="sm" variant="ghost" onClick={() => onChange({ ...DOC_DESIGN_DEFAULTS[type] })}>Preview default</Button>
            {msg && <span className="text-sm text-green-700">{msg}</span>}
          </div>
          <p className="text-xs text-gray-500">Changes preview live below. Press <b>Save</b> to keep them for all future printouts.</p>
        </div>
      )}
    </div>
  )
}
