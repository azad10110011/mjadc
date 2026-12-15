'use client'

// Admin → Result Summary → "Design result summary" (Session 56). Edits a draft of the summary_config;
// the page shows the report with the draft applied (sample data until a summary is generated), so every
// change is previewed live. Save stores it for everyone; Reset restores the original look.

import { useState } from 'react'
import { Button, Card, CardContent } from '@/components/ui'
import { ChevronDown, ChevronUp, Palette, RotateCcw, Save, Undo2 } from 'lucide-react'
import { DesignLibrary } from '@/components/designs/DesignLibrary'
import {
  DEFAULT_SUMMARY_CONFIG, FONTS, SUM_ELEMENTS, normalizeSummaryConfig, saveSummaryConfig, sumElementDef,
  type SumKey, type SumPartStyle, type SummaryConfig,
} from './summaryConfig'

const SHOW_LABELS: [keyof SummaryConfig['show'], string][] = [
  ['logo', 'College logo'], ['address', 'College address'], ['stats', 'Statistics chips'], ['grades', 'Grade distribution table'],
  ['groups', 'Group-wise table'], ['note', 'Count line'], ['legend', 'Legend (* optional, A absent)'], ['signatures', 'Signatures'],
]

const inputCls = 'h-9 w-full rounded-lg border border-gray-300 bg-white px-2 text-sm focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-200'

interface Props {
  saved: SummaryConfig
  draft: SummaryConfig | null
  setDraft: (c: SummaryConfig | null) => void
  onSaved: () => void
}

export function SummarySettings({ saved, draft, setDraft, onSaved }: Props) {
  const open = draft !== null
  const cfg = draft ?? saved
  const [part, setPart] = useState<SumKey>('college')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const dirty = open && JSON.stringify(normalizeSummaryConfig(cfg)) !== JSON.stringify(normalizeSummaryConfig(saved))

  const patch = (p: Partial<SummaryConfig>) => { setMsg(null); setDraft({ ...cfg, ...p }) }
  const def = sumElementDef(part)!
  const st: SumPartStyle = cfg.styles[part] || {}
  const resolve = (c?: string) => (c === 'accent' ? cfg.accent : c)
  const patchPart = (p: Partial<SumPartStyle>) => {
    const next: SumPartStyle = { ...st, ...p }
    for (const k of Object.keys(next) as (keyof SumPartStyle)[]) if (next[k] === undefined) delete next[k]
    const styles = { ...cfg.styles }
    if (Object.keys(next).length) styles[part] = next; else delete styles[part]
    patch({ styles })
  }

  const save = async () => {
    setBusy(true); setMsg(null)
    try {
      await saveSummaryConfig(cfg)
      onSaved()
      setMsg({ ok: true, text: 'Design saved.' })
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Could not save' })
    } finally { setBusy(false) }
  }

  return (
    <Card className="mb-6 no-print">
      <CardContent className="pt-6">
        <button type="button" onClick={() => { setMsg(null); setDraft(open ? null : saved) }} className="flex w-full items-center justify-between text-left">
          <span className="flex items-center gap-2 text-sm font-semibold text-gray-800">
            <Palette className="h-4 w-4" /> Design result summary
            <span className="font-normal text-gray-500">— title, colours, fonts, sizes and blocks, like the transcript</span>
          </span>
          {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>

        {open && (
          <div className="mt-4 space-y-5">
            <p className="text-xs text-gray-500">Changes show live in the report below (sample data until you generate a summary). With a watermark on, drag the logo in the report to move it and drag its orange corner to resize it{' '}
              (<button type="button" className="text-blue-600 underline" onClick={() => patch({ watermark: { ...cfg.watermark, x: 50, y: 50 } })}>centre it</button>). Press <b>Save design</b> to keep them.</p>

            {/* Page */}
            <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <label className="text-xs text-gray-600">Title
                <input value={cfg.title} maxLength={60} onChange={(e) => patch({ title: e.target.value })} className={`${inputCls} mt-1`} />
              </label>
              <label className="text-xs text-gray-600">Left signature
                <input value={cfg.sign1} maxLength={60} onChange={(e) => patch({ sign1: e.target.value })} className={`${inputCls} mt-1`} />
              </label>
              <label className="text-xs text-gray-600">Right signature
                <input value={cfg.sign2} maxLength={60} onChange={(e) => patch({ sign2: e.target.value })} className={`${inputCls} mt-1`} />
              </label>
              <label className="text-xs text-gray-600">Paper
                <select value={cfg.orientation} onChange={(e) => patch({ orientation: e.target.value as SummaryConfig['orientation'] })} className={`${inputCls} mt-1`}>
                  <option value="landscape">A4 Landscape</option><option value="portrait">A4 Portrait</option>
                </select>
              </label>
              <label className="text-xs text-gray-600">Report font
                <select value={cfg.font} onChange={(e) => patch({ font: e.target.value })} className={`${inputCls} mt-1`}>
                  {FONTS.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
                </select>
              </label>
              <label className="flex items-center gap-2 text-xs text-gray-600">Theme colour
                <input type="color" value={cfg.accent} onChange={(e) => patch({ accent: e.target.value })} className="h-8 w-14 rounded border border-gray-300" />
              </label>
              <label className="text-xs text-gray-600">Logo watermark: {Math.round(cfg.watermark.opacity * 100)}%{cfg.watermark.opacity === 0 ? ' (off)' : ''}
                <input type="range" min={0} max={30} value={Math.round(cfg.watermark.opacity * 100)}
                  onChange={(e) => patch({ watermark: { ...cfg.watermark, opacity: Number(e.target.value) / 100 } })} className="mt-2 w-full" />
              </label>
              <label className="text-xs text-gray-600">Watermark size: {Math.round(cfg.watermark.size)}%
                <input type="range" min={20} max={100} value={cfg.watermark.size} disabled={cfg.watermark.opacity === 0}
                  onChange={(e) => patch({ watermark: { ...cfg.watermark, size: Number(e.target.value) } })} className="mt-2 w-full" />
              </label>
            </section>

            {/* Blocks */}
            <section>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Show on the report</p>
              <div className="flex flex-wrap gap-x-5 gap-y-2">
                {SHOW_LABELS.map(([k, label]) => (
                  <label key={k} className="flex items-center gap-2 text-sm text-gray-700">
                    <input type="checkbox" checked={cfg.show[k]} onChange={(e) => patch({ show: { ...cfg.show, [k]: e.target.checked } })} className="h-4 w-4" />
                    {label}
                  </label>
                ))}
              </div>
            </section>

            {/* Per-part style */}
            <section className="rounded-lg border border-gray-200 bg-gray-50/60 p-3">
              <div className="mb-3 flex flex-wrap items-end gap-3">
                <label className="min-w-[240px] flex-1 text-xs text-gray-600">Style of
                  <select value={part} onChange={(e) => setPart(e.target.value as SumKey)} className={`${inputCls} mt-1`}>
                    {SUM_ELEMENTS.map((e) => <option key={e.key} value={e.key}>{e.label}{cfg.styles[e.key] ? ' •' : ''}</option>)}
                  </select>
                </label>
                {cfg.styles[part] && (
                  <button type="button" className="pb-2 text-xs text-blue-600 underline" onClick={() => patchPart({ fs: undefined, color: undefined, bg: undefined, bold: undefined, italic: undefined, font: undefined })}>
                    reset this part
                  </button>
                )}
              </div>
              <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
                <label className="text-xs text-gray-600">Font type
                  <select value={st.font ?? ''} onChange={(e) => patchPart({ font: e.target.value || undefined })} className={`${inputCls} mt-1`}>
                    <option value="">Report font</option>
                    {FONTS.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
                  </select>
                </label>
                <label className="text-xs text-gray-600">Size (px) {def.fs[1]}–{def.fs[2]}
                  <input type="number" step={0.5} min={def.fs[1]} max={def.fs[2]} value={st.fs ?? def.fs[0]}
                    onChange={(e) => patchPart({ fs: Number(e.target.value) })} className={`${inputCls} mt-1`} />
                </label>
                <label className="flex items-center gap-2 text-xs text-gray-600">Text colour
                  <input type="color" value={st.color ?? resolve(def.color) ?? '#0f172a'} onChange={(e) => patchPart({ color: e.target.value })} className="h-8 w-12 rounded border border-gray-300" />
                </label>
                {def.bg !== undefined && (
                  <label className="flex items-center gap-2 text-xs text-gray-600">Background
                    <input type="color" value={st.bg ?? resolve(def.bg) ?? '#ffffff'} onChange={(e) => patchPart({ bg: e.target.value })} className="h-8 w-12 rounded border border-gray-300" />
                  </label>
                )}
                <label className="flex items-center gap-2 text-sm text-gray-700">
                  <input type="checkbox" checked={st.bold ?? !!def.bold} onChange={(e) => patchPart({ bold: e.target.checked })} className="h-4 w-4" /> Bold
                </label>
                <label className="flex items-center gap-2 text-sm text-gray-700">
                  <input type="checkbox" checked={!!st.italic} onChange={(e) => patchPart({ italic: e.target.checked })} className="h-4 w-4" /> Italic
                </label>
              </div>
            </section>

            <div className="flex flex-wrap items-center gap-2">
              <Button variant="primary" size="sm" onClick={save} disabled={busy || !dirty}>
                <Save className="mr-1 h-4 w-4" /> {busy ? 'Saving…' : 'Save design'}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => { setMsg(null); setDraft(saved) }} disabled={!dirty}>
                <Undo2 className="mr-1 h-4 w-4" /> Undo changes
              </Button>
              <Button variant="ghost" size="sm" onClick={() => { setMsg(null); setDraft(DEFAULT_SUMMARY_CONFIG) }}>
                <RotateCcw className="mr-1 h-4 w-4" /> Original look
              </Button>
              {msg && <span className={`text-sm ${msg.ok ? 'text-green-700' : 'text-red-600'}`}>{msg.text}</span>}
            </div>

            <DesignLibrary<SummaryConfig>
              type="summary" what="result summary"
              current={() => normalizeSummaryConfig(cfg)}
              onLoad={(data, name) => {
                setDraft(normalizeSummaryConfig(data))
                setMsg({ ok: true, text: `"${name}" is in the editor. Press Save design to make it the default, or just pick it above.` })
              }}
            />
          </div>
        )}
      </CardContent>
    </Card>
  )
}
