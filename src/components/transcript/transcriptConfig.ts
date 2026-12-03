'use client'

// Transcript layout settings (Session 84) — stored in site setting "transcript_config" (JSON).
// Admin chooses which student information appears (built-in fields + any custom entry field, in order),
// which blocks are shown, and the watermark logo brightness/size. Read by every panel's transcript.

import { useCallback, useEffect, useState } from 'react'
import { api } from '@/lib/api'
import type { TranscriptData } from './TranscriptGenerator'

export interface TranscriptConfig {
  /** info items in display order: built-in keys or "custom:<field label>" */
  fields: string[]
  show: { photo: boolean; qr: boolean; grading: boolean; summary: boolean; position: boolean }
  /** opacity 0–0.5 ("brightness"), size 20–100 (% of sheet width), 0 opacity hides it,
   *  x / y = centre of the logo in % of the page (dragged with the mouse in the preview) */
  watermark: { opacity: number; size: number; x: number; y: number }
  /** per-element look (Session 33): font size / size in px, colours; missing = built-in default */
  styles: Partial<Record<ElementKey, ElementStyle>>
  /** position of each student-information row, by field key (Session 33c): px offsets */
  fieldPos: Record<string, { dx: number; dy: number }>
}

export interface ElementStyle { fs?: number; size?: number; color?: string; bg?: string; bold?: boolean; dx?: number; dy?: number }

/** Dragging these parts moves the block they belong to (labels/values → information block, table parts → marks table). */
export const MOVE_TARGET: Record<string, string> = { label: 'info', value: 'info', thead: 'marks', tbody: 'marks', gpa: 'marks' }
export const moveKey = (k: string) => MOVE_TARGET[k] || k
export const MAX_SHIFT = 400 // px, either direction

/** What each part of the sheet lets the admin change, with the built-in defaults (px / CSS colour). */
export interface ElementDef {
  key: string
  label: string
  fs?: [number, number, number]      // [default, min, max] font size px
  size?: [number, number, number, string] // [default, min, max, label] box size px
  color?: string                     // default text colour (CSS, may be a var)
  bg?: string                        // default background (CSS, may be a var)
  bold?: boolean                     // default weight
}

export const ELEMENTS = [
  { key: 'college', label: 'College name', fs: [25, 12, 44], color: 'var(--doc-accent)', bold: true },
  { key: 'address', label: 'Address', fs: [13.5, 8, 24], color: 'var(--doc-text)' },
  { key: 'logo', label: 'Logo (top)', size: [70, 30, 140, 'Logo size'] },
  { key: 'pill', label: '“ACADEMIC TRANSCRIPT” title', fs: [14, 8, 30], color: 'var(--doc-accent-text)', bg: 'var(--doc-accent)', bold: true },
  { key: 'exam', label: 'Exam name line', fs: [14, 8, 28], color: 'var(--doc-title)', bold: true },
  { key: 'qr', label: 'QR code', size: [78, 40, 140, 'QR size'] },
  { key: 'photo', label: 'Student photo', size: [84, 50, 150, 'Photo width'] },
  { key: 'label', label: 'Information labels', fs: [13, 8, 22], color: 'var(--doc-accent)', bold: true },
  { key: 'value', label: 'Information values', fs: [13, 8, 22], color: 'var(--doc-text)' },
  { key: 'scale', label: 'Grading System table', fs: [10.5, 7, 18] },
  { key: 'chip', label: 'GPA / Grade / Position row', fs: [15, 9, 28] },
  { key: 'thead', label: 'Marks table — header', fs: [12, 8, 20], color: 'var(--doc-accent-text)', bg: 'var(--doc-accent)', bold: true },
  { key: 'tbody', label: 'Marks table — rows', fs: [13, 8, 22], color: 'var(--doc-text)' },
  { key: 'gpa', label: 'Marks table — GPA cells', fs: [16, 9, 30], color: 'var(--doc-accent)', bold: true },
  { key: 'info', label: 'Information block (position)' },
  { key: 'marks', label: 'Marks table (position)' },
  { key: 'pub', label: 'Publication date / note', fs: [13, 8, 22], color: 'var(--doc-text)' },
  { key: 'signs', label: 'Signatures', fs: [13.5, 8, 24], color: 'var(--doc-text)', bold: true },
] as const satisfies readonly ElementDef[]

export type ElementKey = (typeof ELEMENTS)[number]['key']
export const elementDef = (k: string): ElementDef | undefined => (ELEMENTS as readonly ElementDef[]).find((e) => e.key === k)

/** CSS variables for the sheet: --ts-<key>-fs / -size / -c / -bg / -fw (only for changed values). */
export function elementVars(styles: TranscriptConfig['styles']): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, st] of Object.entries(styles || {})) {
    if (!st) continue
    if (st.fs !== undefined) out[`--ts-${k}-fs`] = `${st.fs}px`
    if (st.size !== undefined) out[`--ts-${k}-size`] = `${st.size}px`
    if (st.color) out[`--ts-${k}-c`] = st.color
    if (st.bg) out[`--ts-${k}-bg`] = st.bg
    if (st.bold !== undefined) out[`--ts-${k}-fw`] = st.bold ? '700' : '400'
    if (st.dx) out[`--ts-${k}-dx`] = `${st.dx}px`
    if (st.dy) out[`--ts-${k}-dy`] = `${st.dy}px`
  }
  return out
}

export const BUILTIN_FIELDS: { key: string; label: string; get: (t: TranscriptData) => string }[] = [
  { key: 'name', label: 'Student Name', get: (t) => t.name },
  { key: 'father_name', label: "Father's Name", get: (t) => t.father_name },
  { key: 'mother_name', label: "Mother's Name", get: (t) => t.mother_name },
  { key: 'student_id', label: 'Roll Number', get: (t) => t.student_id },
  { key: 'class_roll', label: 'Class Roll', get: (t) => t.class_roll || '' },
  { key: 'registration_no', label: 'Registration No', get: (t) => t.registration_no || '' },
  { key: 'date_of_birth', label: 'Date of Birth', get: (t) => t.date_of_birth || '' },
  { key: 'class', label: 'Class', get: (t) => t.class },
  { key: 'group', label: 'Group', get: (t) => t.group || '' },
  { key: 'academic_session', label: 'Academic Session', get: (t) => t.academic_session },
  { key: 'hsc_batch', label: 'HSC Batch', get: (t) => t.hsc_batch || '' },
  { key: 'student_type', label: 'Student Type', get: (t) => t.student_type },
]

export const DEFAULT_TRANSCRIPT_CONFIG: TranscriptConfig = {
  fields: ['name', 'father_name', 'mother_name', 'student_id', 'registration_no', 'date_of_birth', 'class', 'group', 'academic_session', 'student_type'],
  show: { photo: true, qr: true, grading: true, summary: true, position: true },
  watermark: { opacity: 0.12, size: 62, x: 50, y: 55 },
  styles: {},
  fieldPos: {},
}

export const fieldLabel = (key: string) =>
  key.startsWith('custom:') ? key.slice(7) : BUILTIN_FIELDS.find((f) => f.key === key)?.label || key

/** [label, value, field key] rows for the info grid, in the configured order. */
export function infoRows(t: TranscriptData, cfg: TranscriptConfig): [string, string, string][] {
  return cfg.fields.map((key): [string, string, string] => {
    if (key.startsWith('custom:')) {
      const label = key.slice(7)
      const custom = (t.custom || {}) as Record<string, unknown>
      const hit = Object.keys(custom).find((k) => k.trim().toLowerCase() === label.trim().toLowerCase())
      return [label, hit ? String(custom[hit] ?? '') || 'N/A' : 'N/A', key]
    }
    const f = BUILTIN_FIELDS.find((x) => x.key === key)
    return [f?.label || key, (f?.get(t) || '').toString() || 'N/A', key]
  })
}

/** Merge a stored (possibly partial / older) config over the defaults, clamping numbers. */
export function normalizeConfig(raw: unknown): TranscriptConfig {
  const d = DEFAULT_TRANSCRIPT_CONFIG
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<TranscriptConfig>
  const clamp = (v: unknown, lo: number, hi: number, def: number) => {
    const n = Number(v)
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : def
  }
  return {
    fields: Array.isArray(r.fields) ? r.fields.filter((x) => typeof x === 'string') : d.fields,
    show: { ...d.show, ...(r.show || {}) },
    watermark: {
      opacity: clamp(r.watermark?.opacity, 0, 0.5, d.watermark.opacity),
      size: clamp(r.watermark?.size, 20, 100, d.watermark.size),
      x: clamp(r.watermark?.x, 0, 100, d.watermark.x),
      y: clamp(r.watermark?.y, 0, 100, d.watermark.y),
    },
    styles: normalizeStyles(r.styles, clamp),
    fieldPos: normalizeFieldPos(r.fieldPos, clamp),
  }
}

function normalizeFieldPos(raw: unknown, clamp: (v: unknown, lo: number, hi: number, def: number) => number): TranscriptConfig['fieldPos'] {
  const out: TranscriptConfig['fieldPos'] = {}
  if (!raw || typeof raw !== 'object') return out
  for (const [k, v] of Object.entries(raw as Record<string, { dx?: unknown; dy?: unknown }>)) {
    if (!k || k.length > 120 || !v || typeof v !== 'object') continue
    const dx = Math.round(clamp(v.dx, -MAX_SHIFT, MAX_SHIFT, 0)), dy = Math.round(clamp(v.dy, -MAX_SHIFT, MAX_SHIFT, 0))
    if (dx || dy) out[k] = { dx, dy }
  }
  return out
}

const HEX = /^#[0-9a-f]{6}$/i
function normalizeStyles(raw: unknown, clamp: (v: unknown, lo: number, hi: number, def: number) => number): TranscriptConfig['styles'] {
  const out: TranscriptConfig['styles'] = {}
  if (!raw || typeof raw !== 'object') return out
  for (const def of ELEMENTS as readonly ElementDef[]) {
    const st = (raw as Record<string, ElementStyle | undefined>)[def.key]
    if (!st || typeof st !== 'object') continue
    const o: ElementStyle = {}
    if (def.fs && st.fs !== undefined && st.fs !== null) o.fs = clamp(st.fs, def.fs[1], def.fs[2], def.fs[0])
    if (def.size && st.size !== undefined && st.size !== null) o.size = clamp(st.size, def.size[1], def.size[2], def.size[0])
    if (typeof st.color === 'string' && HEX.test(st.color)) o.color = st.color
    if (typeof st.bg === 'string' && HEX.test(st.bg)) o.bg = st.bg
    if (typeof st.bold === 'boolean') o.bold = st.bold
    for (const ax of ['dx', 'dy'] as const) {
      const v = Math.round(clamp(st[ax], -MAX_SHIFT, MAX_SHIFT, 0))
      if (v) o[ax] = v
    }
    if (Object.keys(o).length) out[def.key as ElementKey] = o
  }
  return out
}

/** Load the saved config (public setting, so every panel can read it). */
export function useTranscriptConfig(): [TranscriptConfig, () => void] {
  const [cfg, setCfg] = useState<TranscriptConfig>(DEFAULT_TRANSCRIPT_CONFIG)
  const [v, setV] = useState(0)
  useEffect(() => {
    let alive = true
    api.get<{ data?: { setting_value?: string } }>('/settings/transcript_config')
      .then((r) => {
        if (!alive) return
        try { setCfg(normalizeConfig(JSON.parse(r.data?.setting_value || '{}'))) } catch { setCfg(DEFAULT_TRANSCRIPT_CONFIG) }
      })
      .catch(() => {})
    return () => { alive = false }
  }, [v])
  return [cfg, useCallback(() => setV((x) => x + 1), [])]
}

export async function saveTranscriptConfig(cfg: TranscriptConfig): Promise<void> {
  await api.put('/admin/settings/transcript_config', { setting_value: JSON.stringify(normalizeConfig(cfg)) })
}
