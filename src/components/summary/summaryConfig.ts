'use client'

// Result Summary design (Session 56) — stored in site setting "summary_config" (JSON), like the
// Transcript's "transcript_config". Admin picks the title, signature captions, paper orientation,
// colours, the whole-report typeface, which blocks are shown, a logo watermark, and a per-part style
// (font type / size / colour / background / bold / italic). Missing values = the original look.

import { useCallback, useEffect, useState } from 'react'
import { api } from '@/lib/api'
import { FONTS } from '@/components/transcript/transcriptConfig'

export { FONTS }

export interface SumPartStyle { fs?: number; color?: string; bg?: string; bold?: boolean; italic?: boolean; font?: string }

export interface SummaryConfig {
  title: string
  sign1: string
  sign2: string
  orientation: 'landscape' | 'portrait'
  /** whole-report typeface (a FONTS key) */
  font: string
  /** brand colour: header rule, title pill, table header, main stat chips */
  accent: string
  show: { logo: boolean; address: boolean; stats: boolean; grades: boolean; groups: boolean; note: boolean; legend: boolean; signatures: boolean }
  /** opacity 0 = off, size = % of the report width, x / y = centre in % (dragged with the mouse — Session 57) */
  watermark: { opacity: number; size: number; x: number; y: number }
  styles: Partial<Record<SumKey, SumPartStyle>>
}

export interface SumElementDef {
  key: string
  label: string
  fs: [number, number, number] // default, min, max (px)
  color?: string
  bg?: string
  bold?: boolean
}

// Defaults reproduce the original Result Summary.
export const SUM_ELEMENTS = [
  { key: 'college', label: 'College name', fs: [22, 12, 40], color: 'accent', bold: true },
  { key: 'address', label: 'Address', fs: [12.5, 8, 22], color: '#0f172a' },
  { key: 'title', label: 'Title pill ("RESULT SUMMARY")', fs: [12.5, 8, 26], color: '#ffffff', bg: 'accent', bold: true },
  { key: 'exam', label: 'Exam line', fs: [13, 8, 24], color: '#b91c1c', bold: true },
  { key: 'stats', label: 'Statistics chips', fs: [15, 9, 26], bold: true },
  { key: 'mini', label: 'Grade / group tables', fs: [12, 8, 20], color: '#0f172a' },
  { key: 'thead', label: 'Main table — header', fs: [12, 7, 20], color: '#ffffff', bg: 'accent', bold: true },
  { key: 'tbody', label: 'Main table — rows', fs: [12, 7, 20], color: '#0f172a' },
  { key: 'name', label: 'Student names', fs: [12, 7, 20], color: '#0f172a', bold: true },
  { key: 'result', label: 'Total / GPA / Grade cells', fs: [12, 7, 22], color: '#0f172a', bold: true },
  { key: 'note', label: 'Notes (counts / legend)', fs: [12, 8, 18], color: '#475569' },
  { key: 'signs', label: 'Signatures', fs: [13, 8, 22], color: '#0f172a', bold: true },
] as const satisfies readonly SumElementDef[]

export type SumKey = (typeof SUM_ELEMENTS)[number]['key']
export const sumElementDef = (k: string): SumElementDef | undefined => (SUM_ELEMENTS as readonly SumElementDef[]).find((e) => e.key === k)

export const DEFAULT_SUMMARY_CONFIG: SummaryConfig = {
  title: 'RESULT SUMMARY',
  sign1: 'Controller of Examinations',
  sign2: 'Principal',
  orientation: 'landscape',
  font: 'times',
  accent: '#1e3a8a',
  show: { logo: true, address: true, stats: true, grades: true, groups: true, note: true, legend: true, signatures: true },
  watermark: { opacity: 0, size: 45, x: 50, y: 50 },
  styles: {},
}

const HEX = /^#[0-9a-f]{6}$/i
const clamp = (v: unknown, lo: number, hi: number, def: number) => {
  const n = Number(v)
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : def
}
const text = (v: unknown, def: string, max: number) => (typeof v === 'string' ? v.slice(0, max) : def)

/** Merge a stored (possibly partial / older) config over the defaults, clamping everything. */
export function normalizeSummaryConfig(raw: unknown): SummaryConfig {
  const d = DEFAULT_SUMMARY_CONFIG
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<SummaryConfig>
  const show = { ...d.show }
  for (const k of Object.keys(show) as (keyof SummaryConfig['show'])[]) {
    if (typeof r.show?.[k] === 'boolean') show[k] = r.show[k] as boolean
  }
  const styles: SummaryConfig['styles'] = {}
  for (const def of SUM_ELEMENTS as readonly SumElementDef[]) {
    const st = (r.styles as Record<string, SumPartStyle | undefined> | undefined)?.[def.key]
    if (!st || typeof st !== 'object') continue
    const o: SumPartStyle = {}
    if (st.fs !== undefined && st.fs !== null) o.fs = clamp(st.fs, def.fs[1], def.fs[2], def.fs[0])
    if (typeof st.color === 'string' && HEX.test(st.color)) o.color = st.color
    if (typeof st.bg === 'string' && HEX.test(st.bg)) o.bg = st.bg
    if (typeof st.bold === 'boolean') o.bold = st.bold
    if (typeof st.italic === 'boolean') o.italic = st.italic
    if (typeof st.font === 'string' && FONTS.some((f) => f.key === st.font)) o.font = st.font
    if (Object.keys(o).length) styles[def.key as SumKey] = o
  }
  return {
    title: text(r.title, d.title, 60),
    sign1: text(r.sign1, d.sign1, 60),
    sign2: text(r.sign2, d.sign2, 60),
    orientation: r.orientation === 'portrait' ? 'portrait' : 'landscape',
    font: typeof r.font === 'string' && FONTS.some((f) => f.key === r.font) ? r.font : d.font,
    accent: typeof r.accent === 'string' && HEX.test(r.accent) ? r.accent : d.accent,
    show,
    watermark: {
      opacity: clamp(r.watermark?.opacity, 0, 0.5, d.watermark.opacity),
      size: clamp(r.watermark?.size, 20, 100, d.watermark.size),
      x: clamp(r.watermark?.x, 0, 100, d.watermark.x),
      y: clamp(r.watermark?.y, 0, 100, d.watermark.y),
    },
    styles,
  }
}

const fontStack = (k?: string) => FONTS.find((f) => f.key === k)?.stack

/** CSS variables for the report: --sm-accent, --sm-font and --sm-<part>-fs/-c/-bg/-fw/-fst/-ff. */
export function summaryVars(cfg: SummaryConfig): Record<string, string> {
  const out: Record<string, string> = {
    '--sm-accent': cfg.accent,
    '--sm-font': fontStack(cfg.font) || "'Times New Roman', Times, serif",
  }
  for (const def of SUM_ELEMENTS as readonly SumElementDef[]) {
    const st = cfg.styles[def.key as SumKey] || {}
    const k = def.key
    out[`--sm-${k}-fs`] = `${st.fs ?? def.fs[0]}px`
    const color = st.color ?? def.color
    if (color) out[`--sm-${k}-c`] = color === 'accent' ? cfg.accent : color
    const bg = st.bg ?? def.bg
    if (bg) out[`--sm-${k}-bg`] = bg === 'accent' ? cfg.accent : bg
    out[`--sm-${k}-fw`] = (st.bold ?? !!def.bold) ? '700' : '400'
    out[`--sm-${k}-fst`] = st.italic ? 'italic' : 'normal'
    const ff = fontStack(st.font)
    if (ff) out[`--sm-${k}-ff`] = ff
  }
  return out
}

/** Load the saved design (public setting, read like the transcript's). */
export function useSummaryConfig(): [SummaryConfig, () => void] {
  const [cfg, setCfg] = useState<SummaryConfig>(DEFAULT_SUMMARY_CONFIG)
  const [v, setV] = useState(0)
  useEffect(() => {
    let alive = true
    api.get<{ data?: { setting_value?: string } }>('/settings/summary_config')
      .then((r) => {
        if (!alive) return
        try { setCfg(normalizeSummaryConfig(JSON.parse(r.data?.setting_value || '{}'))) } catch { setCfg(DEFAULT_SUMMARY_CONFIG) }
      })
      .catch(() => {})
    return () => { alive = false }
  }, [v])
  return [cfg, useCallback(() => setV((x) => x + 1), [])]
}

export async function saveSummaryConfig(cfg: SummaryConfig): Promise<void> {
  await api.put('/admin/settings/summary_config', { setting_value: JSON.stringify(normalizeSummaryConfig(cfg)) })
}
