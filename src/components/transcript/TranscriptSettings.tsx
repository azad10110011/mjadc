'use client'

// Admin → Transcript → "Transcript Settings" (Session 84).
// Choose the student information shown (built-in + custom entry fields, in order), which blocks appear,
// and the watermark logo brightness / size with sliders — all with a live, scaled preview of the sheet.

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button, Card, CardContent } from '@/components/ui'
import { api } from '@/lib/api'
import { ArrowUp, ArrowDown, X, Plus, Settings2, ChevronDown, RotateCcw, Save, Undo2, Move, Crosshair, MousePointerClick, Palette, ChevronLeft, ChevronRight, ChevronUp } from 'lucide-react'
import { TranscriptSheet, type SavedTranscriptDesign, type TranscriptData } from './TranscriptGenerator'
import { DesignLibrary } from '@/components/designs/DesignLibrary'
import type { DocDesign } from '@/lib/docDesign'
import { BOX_H, BOX_W, BUILTIN_FIELDS, CHIP_PARTS, FONTS, MARK_COLS, PART_FS, partLabel, type PartStyle, DEFAULT_TRANSCRIPT_CONFIG, ELEMENTS, MAX_SHIFT, elementDef, moveKey, fieldLabel, normalizeConfig, saveTranscriptConfig, type ElementKey, type ElementStyle, type TranscriptConfig } from './transcriptConfig'

const SAMPLE: TranscriptData = {
  student_id: '273005', name: 'Sample Student', father_name: 'Father Name', mother_name: 'Mother Name',
  date_of_birth: '2008-01-15', registration_no: '', photo_path: null, class: '12th', group: 'Humanities',
  exam_name: 'Pre-Test', year: String(new Date().getFullYear()), academic_session: '2025-26', hsc_batch: '2027', class_roll: '5',
  custom: { Session: '2025-26' }, student_type: 'Regular', published_at: null, overall_gpa: 4.25, overall_grade: 'A',
  gpa_without_optional: 4.0, optional_gp_above_2: 1.5, total_subjects: 4, position: 12,
  subjects: [
    { subject: 'Bangla-2', code: '102', parts: { cq: 52, mcq: 21, practical: null }, total: 73, grade: 'A', gpa: 4 },
    { subject: 'English-2', code: '108', parts: { cq: 68, mcq: null, practical: null }, total: 68, grade: 'A-', gpa: 3.5 },
    { subject: 'Information and Communications Technology', code: '275', parts: { cq: 40, mcq: 20, practical: 22 }, total: 82, grade: 'A+', gpa: 5 },
    { subject: 'Psychology-2', code: '124', parts: { cq: 45, mcq: 20, practical: 21 }, total: 86, grade: 'A+', gpa: 5, is_optional: true },
  ],
}

const SHOW_LABELS: [keyof TranscriptConfig['show'], string][] = [
  ['photo', 'Student photo'], ['qr', 'QR code'], ['grading', 'Grading System table'], ['summary', 'GPA / Grade row'], ['position', 'Position'],
]

interface Props {
  config: TranscriptConfig; logoSrc: string; sample?: TranscriptData; onSaved: () => void
  /** The colour theme now in use (Session 59: stored with a saved design; loading a saved design sets it). */
  design?: DocDesign; onDesignLoad?: (d: DocDesign) => void
}

export function TranscriptSettings({ config, logoSrc, sample, onSaved, design, onDesignLoad }: Props) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<TranscriptConfig>(config)
  const [customLabels, setCustomLabels] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  // follow the saved config when it (re)loads, unless the admin is editing
  const savedJson = JSON.stringify(config)
  const [baseJson, setBaseJson] = useState(savedJson)
  if (savedJson !== baseJson) { setBaseJson(savedJson); setDraft(config) }
  const dirty = JSON.stringify(draft) !== savedJson

  useEffect(() => {
    if (!open || customLabels.length) return
    api.get<{ data: { label: string; is_builtin: boolean | number }[] }>('/admin/custom-fields?target=student')
      .then((r) => setCustomLabels((r.data || []).filter((f) => !Number(f.is_builtin)).map((f) => f.label)))
      .catch(() => {})
  }, [open, customLabels.length])

  const available = useMemo(() => [
    ...BUILTIN_FIELDS.map((f) => f.key),
    ...customLabels.map((l) => `custom:${l}`),
  ].filter((k) => !draft.fields.includes(k)), [customLabels, draft.fields])

  const setFields = (fields: string[]) => setDraft({ ...draft, fields })
  const move = (i: number, d: number) => {
    const j = i + d
    if (j < 0 || j >= draft.fields.length) return
    const f = [...draft.fields]; [f[i], f[j]] = [f[j], f[i]]; setFields(f)
  }

  const save = async () => {
    setBusy(true); setMsg(null)
    try {
      await saveTranscriptConfig(draft)
      // Read it back: only report success when the server really holds the new design (2026-12-12).
      const r = await api.get<{ data?: { setting_value?: string } }>(`/settings/transcript_config?t=${Date.now()}`)
      let stored: TranscriptConfig | null = null
      try { stored = normalizeConfig(JSON.parse(r.data?.setting_value || '{}')) } catch { stored = null }
      if (!stored || JSON.stringify(stored) !== JSON.stringify(normalizeConfig(draft))) {
        setMsg({ ok: false, text: 'The server did not keep the new design. Please refresh the page (Ctrl+F5) and save again; if it still fails, tell the developer.' })
        return
      }
      onSaved()
      setMsg({ ok: true, text: 'Transcript settings saved and checked — they apply to every transcript (press Generate again to redraw).' })
    }
    catch (e: unknown) { setMsg({ ok: false, text: `Not saved: ${e instanceof Error ? e.message : 'Save failed'}` }) }
    finally { setBusy(false) }
  }

  const pct = (v: number) => `${Math.round(v * 100)}%`

  // ---- per-part design (Session 33): click a part in the preview (or pick it), then change it ----
  const [mode, setMode] = useState<'design' | 'watermark'>('design')
  const [sel, setSel] = useState<ElementKey | null>(null)
  // colours the selected part has now (read from the preview), shown when the admin hasn't chosen one
  const [seen, setSeen] = useState<{ color: string; bg: string }>({ color: '#000000', bg: '#ffffff' })
  // a single student-information row (Session 33c): key "f:<field key>", only position can change
  const [selField, setSelField] = useState<string | null>(null)
  // ONE item (2026-12-12): a row's label / value, one GPA chip, one marks column — "fl:name", "chip:gpa", "col:subject" …
  const [selSub, setSelSub] = useState<string | null>(null)
  const [seenSub, setSeenSub] = useState<{ fs: number; color: string; bg: string }>({ fs: 13, color: '#000000', bg: '#ffffff' })
  const pickSub = (k: string | null) => {
    setSelSub(k)
    const el = k ? previewRef.current?.querySelector<HTMLElement>(`[data-sub="${k.replace(/"/g, '')}"]`) : null
    const probe = el && k?.startsWith('chip:') ? el.querySelector('b') || el : el
    if (probe) {
      const cs = getComputedStyle(probe)
      setSeenSub({ fs: Math.round(parseFloat(cs.fontSize) * 2) / 2 || 13, color: rgbToHex(cs.color, '#000000'), bg: rgbToHex(getComputedStyle(el as HTMLElement).backgroundColor, '#ffffff') })
    }
  }
  const setPart = (k: string, patch: Partial<PartStyle>) => setDraft((d) => {
    const next: PartStyle = { ...(d.parts[k] || {}), ...patch }
    for (const f of Object.keys(next) as (keyof PartStyle)[]) if (next[f] === undefined) delete next[f]
    const parts = { ...d.parts }
    if (Object.keys(next).length) parts[k] = next; else delete parts[k]
    return { ...d, parts }
  })
  const select = (k: ElementKey | null) => {
    setSel(k); setSelField(null); setSelSub(null)
    const el = k ? previewRef.current?.querySelector<HTMLElement>(`[data-el="${k}"]`) : null
    const probe = k === 'thead' ? el?.querySelector('th') : k === 'tbody' ? el?.querySelector('td') : el
    if (probe) {
      const cs = getComputedStyle(probe)
      setSeen({ color: rgbToHex(cs.color, '#000000'), bg: rgbToHex(cs.backgroundColor, '#ffffff') })
    }
  }
  const selDef = sel ? elementDef(sel) : undefined
  const selStyle: ElementStyle = (sel && draft.styles[sel]) || {}
  const setStyle = (patch: Partial<ElementStyle>) => {
    if (!sel) return
    setDraft((d) => {
      const next = { ...(d.styles[sel] || {}), ...patch }
      for (const k of Object.keys(next) as (keyof ElementStyle)[]) if (next[k] === undefined) delete next[k]
      const styles = { ...d.styles }
      if (Object.keys(next).length) styles[sel] = next; else delete styles[sel]
      return { ...d, styles }
    })
  }
  const changedCount = Object.keys(draft.styles).length

  // ---- drag a part to a new position (Session 33b) ----
  // Offsets are stored on the part's MOVE target (labels/values move the whole information block, table parts the marks table).
  // The preview is drawn at 50 %, so 1 px of mouse = 2 px on the transcript.
  // preview zoom (Session 33d): 50–125 %, remembered per browser
  const [PREVIEW_SCALE, setZoom] = useState<number>(() => {
    try { const z = Number(typeof window !== 'undefined' ? localStorage.getItem('ts_preview_zoom') : ''); return ZOOMS.includes(z) ? z : 0.75 } catch { return 0.75 }
  })
  const zoomTo = (z: number) => { setZoom(z); try { localStorage.setItem('ts_preview_zoom', String(z)) } catch { /* private mode */ } }
  const shiftOf = (k: string) => {
    if (k.startsWith('f:')) return draft.fieldPos[k.slice(2)] || { dx: 0, dy: 0 }
    const st = draft.styles[k as ElementKey] || {}; return { dx: st.dx || 0, dy: st.dy || 0 }
  }
  const setShift = (k: string, dx: number, dy: number) => {
    const c = (v: number) => Math.round(Math.max(-MAX_SHIFT, Math.min(MAX_SHIFT, v)))
    if (k.startsWith('f:')) {
      const f = k.slice(2)
      setDraft((d) => {
        const fieldPos = { ...d.fieldPos }
        const keep = { ...(d.fieldPos[f]?.w ? { w: d.fieldPos[f].w } : {}), ...(d.fieldPos[f]?.h ? { h: d.fieldPos[f].h } : {}) }
        if (c(dx) || c(dy) || keep.w || keep.h) fieldPos[f] = { dx: c(dx), dy: c(dy), ...keep }; else delete fieldPos[f]
        return { ...d, fieldPos }
      })
      return
    }
    setDraft((d) => {
      const key = k as ElementKey
      const next: ElementStyle = { ...(d.styles[key] || {}), dx: c(dx) || undefined, dy: c(dy) || undefined }
      for (const f of Object.keys(next) as (keyof ElementStyle)[]) if (next[f] === undefined) delete next[f]
      const styles = { ...d.styles }
      if (Object.keys(next).length) styles[key] = next; else delete styles[key]
      return { ...d, styles }
    })
  }
  const drag = useRef<{ key: string; x: number; y: number; dx: number; dy: number; moved: boolean; id: number } | null>(null)
  const [draggingKey, setDraggingKey] = useState<string | null>(null)
  const selMove = selField || (sel ? moveKey(sel) : null)
  const selShift = selMove ? shiftOf(selMove) : { dx: 0, dy: 0 }

  // ---- resize the selected part's BOX with the mouse (2026-12-12), like the admit card designer ----
  // Drag the right edge (width), bottom edge (height) or corner (both). The text size does not change
  // (that stays on the Font size slider); pictures fill their new box. Labels / values / information rows
  // resize the information block, table parts the marks table.
  // an information row (f:<field>) has its own box (2026-12-12): Name, Father's Name … each sized on its own
  const boxKey: string | null = selField ? selField
    : sel && ['label', 'value'].includes(sel) ? 'info'
    : sel && ['thead', 'tbody', 'gpa'].includes(sel) ? 'marks' : sel
  // what is measured: the picture itself for QR / photo (their part also holds a caption / frame)
  const boxSelector = (k: string) => k === 'qr' ? '[data-el="qr"] .qr' : k === 'photo' ? '[data-el="photo"] .photo' : `[data-el="${k}"]`
  // centred parts grow on both sides, so the edge moves half as far as the mouse: double the change
  const CENTRED = new Set(['college', 'address', 'pill', 'exam', 'chip', 'marks', 'signs', 'logo'])
  const [rbox, setRbox] = useState<{ left: number; top: number; width: number; height: number } | null>(null)
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      const host = previewRef.current
      const el = boxKey && host ? host.querySelector<HTMLElement>(boxSelector(boxKey)) : null
      if (!host || !el || mode !== 'design') { setRbox(null); return }
      const h = host.getBoundingClientRect(), b = el.getBoundingClientRect()
      setRbox({ left: b.left - h.left, top: b.top - h.top, width: b.width, height: b.height })
    })
    return () => cancelAnimationFrame(id)
  }, [boxKey, draft, PREVIEW_SCALE, mode, sample])
  const boxOf = (k: string): { w?: number; h?: number } => k.startsWith('f:') ? draft.fieldPos[k.slice(2)] || {} : draft.styles[k as ElementKey] || {}
  const setPartBox = (k: string, w: number | undefined, h: number | undefined) => {
    const cw = (v: number | undefined) => v === undefined ? undefined : Math.round(Math.min(BOX_W[1], Math.max(BOX_W[0], v)))
    const ch = (v: number | undefined) => v === undefined ? undefined : Math.round(Math.min(BOX_H[1], Math.max(BOX_H[0], v)))
    if (k.startsWith('f:')) {
      const f = k.slice(2)
      setDraft((dd) => {
        const cur = dd.fieldPos[f] || { dx: 0, dy: 0 }
        const next: { dx: number; dy: number; w?: number; h?: number } = { dx: cur.dx, dy: cur.dy }
        if (cw(w)) next.w = cw(w)
        if (ch(h)) next.h = ch(h)
        const fieldPos = { ...dd.fieldPos }
        if (next.dx || next.dy || next.w || next.h) fieldPos[f] = next; else delete fieldPos[f]
        return { ...dd, fieldPos }
      })
      return
    }
    const ek = k as ElementKey
    setDraft((dd) => {
      const next: ElementStyle = { ...(dd.styles[ek] || {}) }
      if (w === undefined) delete next.w; else next.w = Math.round(Math.min(BOX_W[1], Math.max(BOX_W[0], w)))
      if (h === undefined) delete next.h; else next.h = Math.round(Math.min(BOX_H[1], Math.max(BOX_H[0], h)))
      const styles = { ...dd.styles }
      if (Object.keys(next).length) styles[ek] = next; else delete styles[ek]
      return { ...dd, styles }
    })
  }
  const rdrag = useRef<{ x: number; y: number; w: number; h: number; dir: 'e' | 's' | 'se'; k: string; id: number } | null>(null)
  const startResize = (e: React.PointerEvent<HTMLElement>, dir: 'e' | 's' | 'se') => {
    if (!boxKey || !rbox) return
    e.stopPropagation(); e.preventDefault()
    rdrag.current = { x: e.clientX, y: e.clientY, w: rbox.width / PREVIEW_SCALE, h: rbox.height / PREVIEW_SCALE, dir, k: boxKey, id: e.pointerId }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const moveResize = (e: React.PointerEvent<HTMLElement>) => {
    const d = rdrag.current
    if (!d || d.id !== e.pointerId) return
    e.stopPropagation()
    const m = CENTRED.has(d.k) ? 2 : 1
    const cur = boxOf(d.k)
    const w = d.dir === 's' ? cur.w : d.w + (m * (e.clientX - d.x)) / PREVIEW_SCALE
    const h = d.dir === 'e' ? cur.h : d.h + (e.clientY - d.y) / PREVIEW_SCALE
    setPartBox(d.k, w, h)
  }
  const boxStyle = boxKey ? boxOf(boxKey) : {}
  const boxLabel = () => rbox ? `${Math.round(rbox.width / PREVIEW_SCALE)} × ${Math.round(rbox.height / PREVIEW_SCALE)} px` : ''

  // ---- drag the watermark in the preview (Session 85) ----
  // Positions are % of the transcript frame, so they print the same at any scale.
  const previewRef = useRef<HTMLDivElement>(null)
  const dragging = useRef(false)
  const [box, setBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null)
  useLayoutEffect(() => {
    if (!open) return
    const measure = () => {
      const c = previewRef.current, f = c?.querySelector('.frame')
      if (!c || !f) return
      const cr = c.getBoundingClientRect(), fr = f.getBoundingClientRect()
      setBox({ left: fr.left - cr.left, top: fr.top - cr.top, width: fr.width, height: fr.height })
    }
    measure()
    const t = setTimeout(measure, 300) // after fonts / photo settle
    return () => clearTimeout(t)
  }, [open, draft.fields, draft.show, draft.styles, draft.fieldPos, sample, PREVIEW_SCALE])
  const placeAt = (clientX: number, clientY: number) => {
    const f = previewRef.current?.querySelector('.frame')
    if (!f) return
    const r = f.getBoundingClientRect()
    const x = Math.round(Math.min(100, Math.max(0, ((clientX - r.left) / r.width) * 100)))
    const y = Math.round(Math.min(100, Math.max(0, ((clientY - r.top) / r.height) * 100)))
    setDraft((d) => ({ ...d, watermark: { ...d.watermark, x, y } }))
  }
  const nudge = (dx: number, dy: number) => setDraft((d) => ({ ...d, watermark: { ...d.watermark,
    x: Math.min(100, Math.max(0, d.watermark.x + dx)), y: Math.min(100, Math.max(0, d.watermark.y + dy)) } }))

  return (
    <Card className="no-print mb-6">
      <CardContent className="pt-5">
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}
          className="flex w-full items-center gap-2 text-left font-semibold text-gray-900">
          <Settings2 className="h-5 w-5 text-blue-700" /> Transcript Settings
          <span className="text-sm font-normal text-gray-500">— information shown, blocks, watermark</span>
          {dirty && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-800">unsaved</span>}
          <ChevronDown className={`ml-auto h-5 w-5 text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>

        {open && (
          <div className="mt-4 grid gap-6 2xl:grid-cols-[minmax(380px,1fr)_auto]">
            <div className="space-y-5">
              {/* ---- information ---- */}
              <section>
                <h4 className="mb-2 text-sm font-semibold text-gray-800">Student information on the transcript <span className="font-normal text-gray-500">(in this order)</span></h4>
                <ol className="divide-y divide-gray-100 rounded-lg border border-gray-200">
                  {draft.fields.map((k, i) => (
                    <li key={k} className="flex items-center gap-2 px-3 py-1.5 text-sm">
                      <span className="w-5 text-xs text-gray-400">{i + 1}</span>
                      <span className="flex-1">{fieldLabel(k)}{k.startsWith('custom:') && <span className="ml-1.5 rounded bg-purple-100 px-1 text-[10px] font-medium text-purple-800">custom field</span>}</span>
                      <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move ${fieldLabel(k)} up`} className="rounded p-1 text-gray-500 hover:bg-gray-100 disabled:opacity-30"><ArrowUp className="h-3.5 w-3.5" /></button>
                      <button type="button" onClick={() => move(i, 1)} disabled={i === draft.fields.length - 1} aria-label={`Move ${fieldLabel(k)} down`} className="rounded p-1 text-gray-500 hover:bg-gray-100 disabled:opacity-30"><ArrowDown className="h-3.5 w-3.5" /></button>
                      <button type="button" onClick={() => setFields(draft.fields.filter((x) => x !== k))} aria-label={`Remove ${fieldLabel(k)}`} className="rounded p-1 text-gray-400 hover:bg-red-50 hover:text-red-600"><X className="h-3.5 w-3.5" /></button>
                    </li>
                  ))}
                  {draft.fields.length === 0 && <li className="px-3 py-3 text-sm text-gray-500">No information selected.</li>}
                </ol>
                {available.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {available.map((k) => (
                      <button key={k} type="button" onClick={() => setFields([...draft.fields, k])}
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs hover:bg-blue-50 ${k.startsWith('custom:') ? 'border-purple-200 text-purple-800' : 'border-gray-300 text-gray-700'}`}>
                        <Plus className="h-3 w-3" /> {fieldLabel(k)}
                      </button>
                    ))}
                  </div>
                )}
                <p className="mt-1.5 text-xs text-gray-500">Session comes from the custom field “Session”. HSC Batch is the batch year.</p>
              </section>

              {/* ---- blocks ---- */}
              <section>
                <h4 className="mb-2 text-sm font-semibold text-gray-800">Show on the transcript</h4>
                <div className="flex flex-wrap gap-2">
                  {SHOW_LABELS.map(([k, label]) => (
                    <label key={k} className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-sm hover:bg-gray-50">
                      <input type="checkbox" checked={draft.show[k]} onChange={(e) => setDraft({ ...draft, show: { ...draft.show, [k]: e.target.checked } })} /> {label}
                    </label>
                  ))}
                </div>
              </section>

              {/* ---- design each part ---- */}
              <section className="rounded-lg border border-blue-200 bg-blue-50/40 p-3">
                <h4 className="mb-1 flex items-center gap-1.5 text-sm font-semibold text-gray-800"><Palette className="h-4 w-4 text-blue-700" /> Design each part</h4>
                <p className="mb-3 text-xs text-gray-600">Click any part in the preview (or choose it below), then change its font size, font, bold / italic and colours; drag its blue edges to change its box size. <b>Drag</b> a part in the preview to move it — each student-information row (Name, Father’s Name…) moves on its own.</p>
                <select aria-label="Part to design" value={sel || ''} onChange={(e) => { setMode('design'); select((e.target.value || null) as ElementKey | null) }}
                  className="mb-3 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm">
                  <option value="">— Choose a part —</option>
                  {ELEMENTS.map((el) => <option key={el.key} value={el.key}>{el.label}{draft.styles[el.key] ? '  •  changed' : ''}</option>)}
                </select>
                <select aria-label="Single item to design" value={selSub || ''}
                  onChange={(e) => {
                    const k = e.target.value
                    setMode('design')
                    if (!k) { setSelSub(null); return }
                    if (k.startsWith('fl:') || k.startsWith('fv:')) { setSel(null); setSelField(`f:${k.slice(3)}`) }
                    else select(k.startsWith('chip:') ? 'chip' : ['col:gpa', 'col:gpa_wo'].includes(k) ? 'gpa' : 'tbody')
                    setTimeout(() => pickSub(k), 0)
                  }}
                  className="mb-3 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm">
                  <option value="">— Or one single item (a row&apos;s label / value, a GPA chip, a marks column) —</option>
                  <optgroup label="Student information">
                    {draft.fields.flatMap((f) => [`fl:${f}`, `fv:${f}`]).map((k) => <option key={k} value={k}>{partLabel(k)}{draft.parts[k] ? '  •  changed' : ''}</option>)}
                  </optgroup>
                  <optgroup label="GPA / Grade / Position">
                    {CHIP_PARTS.map((c) => <option key={c.key} value={c.key}>{c.label}{draft.parts[c.key] ? '  •  changed' : ''}</option>)}
                  </optgroup>
                  <optgroup label="Marks table">
                    {MARK_COLS.map((c) => <option key={c.key} value={c.key}>{c.label}{draft.parts[c.key] ? '  •  changed' : ''}</option>)}
                  </optgroup>
                </select>
                {selField ? (
                  <div className="space-y-3 rounded-lg border border-gray-200 bg-white p-3">
                    <p className="text-sm font-semibold text-blue-800">{fieldLabel(selField.slice(2))} <span className="font-normal text-gray-500">— information row</span></p>
                    <PosRow label="Position" shift={selShift} onSet={(dx, dy) => setShift(selField, dx, dy)} />
                    <p className="text-xs text-gray-500">Drag this row in the preview to move it on its own; drag its blue edges / corner to change this row&apos;s box size.</p>
                    <div className="flex flex-wrap gap-2">
                      <Button type="button" size="sm" variant={selSub === `fl:${selField.slice(2)}` ? 'primary' : 'secondary'} onClick={() => pickSub(`fl:${selField.slice(2)}`)}>This row&apos;s label</Button>
                      <Button type="button" size="sm" variant={selSub === `fv:${selField.slice(2)}` ? 'primary' : 'secondary'} onClick={() => pickSub(`fv:${selField.slice(2)}`)}>This row&apos;s value</Button>
                    </div>
                    {selSub && (selSub.startsWith('fl:') || selSub.startsWith('fv:')) && (
                      <PartEditor k={selSub} st={draft.parts[selSub] || {}} seen={seenSub} onChange={(p) => setPart(selSub, p)} onReset={() => setPart(selSub, { fs: undefined, color: undefined, bg: undefined, bold: undefined, italic: undefined, font: undefined })} />
                    )}
                    <p className="text-xs text-gray-500">Or style all rows together:</p>
                    <div className="flex flex-wrap gap-2">
                      <Button type="button" size="sm" variant="secondary" onClick={() => select('label')}>Style all labels</Button>
                      <Button type="button" size="sm" variant="secondary" onClick={() => select('value')}>Style all values</Button>
                      {boxStyle.w || boxStyle.h ? (
                        <Button type="button" size="sm" variant="secondary" onClick={() => setPartBox(selField, undefined, undefined)}>
                          <RotateCcw className="mr-1 h-3.5 w-3.5" /> Reset box size
                        </Button>
                      ) : null}
                      <Button type="button" size="sm" variant="ghost" onClick={() => select(null)}>Done</Button>
                    </div>
                  </div>
                ) : selDef && sel ? (
                  <div className="space-y-3 rounded-lg border border-gray-200 bg-white p-3">
                    {selSub && (selSub.startsWith('chip:') || selSub.startsWith('col:')) && (
                      <>
                        <PartEditor k={selSub} st={draft.parts[selSub] || {}} seen={seenSub} bg onChange={(p) => setPart(selSub, p)} onReset={() => setPart(selSub, { fs: undefined, color: undefined, bg: undefined, bold: undefined, italic: undefined, font: undefined })} />
                        <p className="text-xs text-gray-500">Below: the whole part (every item of it).</p>
                      </>
                    )}
                    <p className="text-sm font-semibold text-blue-800">{selDef.label}</p>
                    {selDef.fs && (
                      <label className="block text-sm">
                        <span className="flex justify-between text-gray-700"><span>Font size</span><b>{selStyle.fs ?? selDef.fs[0]} px{selStyle.fs === undefined ? ' (default)' : ''}</b></span>
                        <input type="range" min={selDef.fs[1]} max={selDef.fs[2]} step={0.5} value={selStyle.fs ?? selDef.fs[0]} aria-label="Font size"
                          onChange={(e) => setStyle({ fs: Number(e.target.value) })} className="mt-1 w-full accent-blue-700" />
                      </label>
                    )}
                    {selDef.size && (
                      <label className="block text-sm">
                        <span className="flex justify-between text-gray-700"><span>{selDef.size[3]}</span><b>{selStyle.size ?? selDef.size[0]} px{selStyle.size === undefined ? ' (default)' : ''}</b></span>
                        <input type="range" min={selDef.size[1]} max={selDef.size[2]} step={1} value={selStyle.size ?? selDef.size[0]} aria-label={selDef.size[3]}
                          onChange={(e) => setStyle({ size: Number(e.target.value) })} className="mt-1 w-full accent-blue-700" />
                      </label>
                    )}
                    <div className="flex flex-wrap items-center gap-4">
                      {selDef.color && (
                        <ColorField label="Text colour" value={selStyle.color} shown={seen.color} onChange={(v) => setStyle({ color: v })} />
                      )}
                      {selDef.bg && (
                        <ColorField label="Background" value={selStyle.bg} shown={seen.bg} onChange={(v) => setStyle({ bg: v })} />
                      )}
                      {selDef.bold !== undefined && (
                        <label className="flex items-center gap-1.5 text-sm text-gray-700">
                          <input type="checkbox" checked={selStyle.bold ?? selDef.bold} onChange={(e) => setStyle({ bold: e.target.checked })} /> <b>Bold</b>
                        </label>
                      )}
                      {selDef.fs && (
                        <label className="flex items-center gap-1.5 text-sm text-gray-700">
                          <input type="checkbox" checked={!!selStyle.italic} onChange={(e) => setStyle({ italic: e.target.checked || undefined })} /> <i>Italic</i>
                        </label>
                      )}
                    </div>
                    {selDef.fs && (
                      <label className="block text-sm">
                        <span className="text-gray-700">Font</span>
                        <select value={selStyle.font || ''} onChange={(e) => setStyle({ font: e.target.value || undefined })} aria-label="Font"
                          className="mt-1 block w-full rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-sm">
                          <option value="">Default (same as the transcript)</option>
                          {FONTS.map((f) => <option key={f.key} value={f.key} style={{ fontFamily: f.stack }}>{f.label}</option>)}
                        </select>
                      </label>
                    )}
                    {selMove && (
                      <PosRow label="Position" shift={selShift} onSet={(dx, dy) => setShift(selMove, dx, dy)}
                        note={selMove !== sel ? `moves the ${selMove === 'info' ? 'whole information block' : 'marks table'}` : undefined} />
                    )}
                    <div className="flex flex-wrap gap-2 pt-1">
                      <Button type="button" size="sm" variant="secondary" disabled={!draft.styles[sel]}
                        onClick={() => setDraft((d) => { const styles = { ...d.styles }; delete styles[sel]; return { ...d, styles } })}>
                        <RotateCcw className="mr-1 h-3.5 w-3.5" /> Default for this part
                      </Button>
                      {boxKey && (boxStyle.w || boxStyle.h) ? (
                        <Button type="button" size="sm" variant="secondary" onClick={() => setPartBox(boxKey, undefined, undefined)}>
                          <RotateCcw className="mr-1 h-3.5 w-3.5" /> Reset box size
                        </Button>
                      ) : null}
                      <Button type="button" size="sm" variant="ghost" onClick={() => select(null)}>Done</Button>
                    </div>
                  </div>
                ) : (
                  <p className="flex items-center gap-1.5 text-xs text-gray-500"><MousePointerClick className="h-4 w-4" /> No part selected.</p>
                )}
                {(changedCount > 0 || Object.keys(draft.fieldPos).length > 0 || Object.keys(draft.parts).length > 0) && (
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-600">
                    <span>{changedCount} part{changedCount === 1 ? '' : 's'} changed{Object.keys(draft.fieldPos).length ? ` · ${Object.keys(draft.fieldPos).length} information row${Object.keys(draft.fieldPos).length === 1 ? '' : 's'} moved` : ''}</span>
                    <span className="flex gap-3">
                      {Object.keys(draft.fieldPos).length > 0 && (
                        <button type="button" className="font-medium text-red-600 hover:underline" onClick={() => setDraft((d) => ({ ...d, fieldPos: {} }))}>Reset rows (position &amp; size)</button>
                      )}
                      <button type="button" className="font-medium text-red-600 hover:underline" onClick={() => setDraft((d) => ({ ...d, styles: {}, fieldPos: {}, parts: {} }))}>Reset all parts</button>
                    </span>
                  </div>
                )}
              </section>

              {/* ---- watermark ---- */}
              <section className="rounded-lg border border-gray-200 p-3">
                <h4 className="mb-3 text-sm font-semibold text-gray-800">Watermark logo</h4>
                <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
                  <div className="space-y-4">
                    <label className="block text-sm">
                      <span className="flex justify-between text-gray-700"><span>Brightness</span><b>{draft.watermark.opacity === 0 ? 'Hidden' : pct(draft.watermark.opacity)}</b></span>
                      <input type="range" min={0} max={0.5} step={0.01} value={draft.watermark.opacity} aria-label="Watermark brightness"
                        onChange={(e) => setDraft({ ...draft, watermark: { ...draft.watermark, opacity: Number(e.target.value) } })} className="mt-1 w-full accent-blue-700" />
                      <span className="flex justify-between text-[10px] text-gray-400"><span>Hidden</span><span>Light</span><span>Strong</span></span>
                    </label>
                    <label className="block text-sm">
                      <span className="flex justify-between text-gray-700"><span>Size</span><b>{draft.watermark.size}% of page width</b></span>
                      <input type="range" min={20} max={100} step={1} value={draft.watermark.size} aria-label="Watermark size"
                        onChange={(e) => setDraft({ ...draft, watermark: { ...draft.watermark, size: Number(e.target.value) } })} className="mt-1 w-full accent-blue-700" />
                      <span className="flex justify-between text-[10px] text-gray-400"><span>Small</span><span>Large</span></span>
                    </label>
                  </div>
                  <div className="sm:col-span-2 flex flex-wrap items-center gap-2 rounded-md bg-blue-50 px-3 py-2 text-xs text-blue-900">
                    <Move className="h-4 w-4" /> <b>Position:</b> choose “Move watermark” above the preview, then drag the logo (or click where it should go) —
                    {' '}centre at {draft.watermark.x}% across, {draft.watermark.y}% down
                    <Button type="button" size="sm" variant="secondary" className="ml-auto"
                      onClick={() => setDraft({ ...draft, watermark: { ...draft.watermark, x: 50, y: 55 } })}><Crosshair className="mr-1 h-3.5 w-3.5" /> Center</Button>
                  </div>
                  {/* swatch: the logo at the chosen brightness */}
                  <div className="flex h-24 w-24 items-center justify-center rounded-lg border border-dashed border-gray-300 bg-white" title="Brightness preview">
                    {logoSrc && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={logoSrc} alt="" className="max-h-20 max-w-20" style={{ opacity: draft.watermark.opacity }} />
                    )}
                  </div>
                </div>
              </section>

              {msg && <p className={`rounded-lg px-3 py-2 text-sm ${msg.ok ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-700'}`}>{msg.text}</p>}
              <div className="flex flex-wrap gap-2">
                <Button onClick={save} disabled={busy || !dirty}><Save className="mr-1 h-4 w-4" /> {busy ? 'Saving…' : dirty ? 'Save settings' : 'Saved'}</Button>
                <Button variant="secondary" onClick={() => setDraft(config)} disabled={!dirty}><Undo2 className="mr-1 h-4 w-4" /> Undo changes</Button>
                <Button variant="ghost" onClick={() => setDraft(normalizeConfig(DEFAULT_TRANSCRIPT_CONFIG))}><RotateCcw className="mr-1 h-4 w-4" /> Reset to default</Button>
              </div>

              <DesignLibrary<SavedTranscriptDesign>
                type="transcript" what="transcript"
                current={() => ({ config: draft, ...(design ? { design } : {}) })}
                onLoad={(data, name) => {
                  setDraft(normalizeConfig(data?.config ?? {}))
                  if (data?.design && onDesignLoad) onDesignLoad(data.design)
                  setMsg({ ok: true, text: `"${name}" is in the editor. Press Save settings (and Save in Design & orientation) to make it the default, or just pick it above the transcripts.` })
                }}
              />
            </div>

            {/* ---- live preview (A4, zoom 50–125 %); on top on smaller screens, beside the settings (sticky) on wide ones ---- */}
            <div className="order-first min-w-0 2xl:order-none 2xl:sticky 2xl:top-20 2xl:self-start">
              <div className="mb-1.5 flex flex-wrap items-center gap-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Live preview{sample ? '' : ' (sample data)'}</p>
                <div className="ml-auto inline-flex overflow-hidden rounded-lg border border-gray-300 text-xs" role="radiogroup" aria-label="Preview size">
                  {ZOOMS.map((z) => (
                    <button key={z} type="button" role="radio" aria-checked={PREVIEW_SCALE === z} onClick={() => zoomTo(z)}
                      className={`px-2.5 py-1 font-medium ${PREVIEW_SCALE === z ? 'bg-gray-800 text-white' : 'bg-white text-gray-700 hover:bg-gray-50'}`}>{Math.round(z * 100)}%</button>
                  ))}
                </div>
              </div>
              <div className="mb-1.5 inline-flex overflow-hidden rounded-lg border border-gray-300 text-xs" role="radiogroup" aria-label="Preview mode">
                {([['design', 'Select parts', MousePointerClick], ['watermark', 'Move watermark', Move]] as const).map(([m, label, Icon]) => (
                  <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => setMode(m)}
                    className={`inline-flex items-center gap-1 px-3 py-1.5 font-medium ${mode === m ? 'bg-blue-700 text-white' : 'bg-white text-gray-700 hover:bg-gray-50'}`}>
                    <Icon className="h-3.5 w-3.5" /> {label}
                  </button>
                ))}
              </div>
              <div className="max-w-full overflow-auto rounded-lg">
              <div ref={previewRef} className={`relative overflow-hidden rounded-lg border border-gray-200 bg-gray-100 ${mode === 'design' ? 'ts-design' : ''}`} style={{ width: `${210 * PREVIEW_SCALE}mm`, height: `${297 * PREVIEW_SCALE}mm` }}
                onPointerDown={(e) => {
                  if (mode !== 'design') return
                  const target = e.target as HTMLElement
                  const row = target.closest('[data-el^="f:"]')?.getAttribute('data-el') // an information row moves on its own
                  const hit = row ? null : target.closest('[data-el]')?.getAttribute('data-el') as ElementKey | null
                  if (!row && !hit) return
                  e.preventDefault()
                  const sub = target.closest('[data-sub]')?.getAttribute('data-sub') || null
                  if (row) { setSel(null); setSelField(row) } else select(hit)
                  pickSub(sub)
                  const key = row || moveKey(hit as string), cur = shiftOf(key)
                  drag.current = { key, x: e.clientX, y: e.clientY, dx: cur.dx, dy: cur.dy, moved: false, id: e.pointerId }
                  e.currentTarget.setPointerCapture(e.pointerId)
                }}
                onPointerMove={(e) => {
                  const d = drag.current
                  if (!d || d.id !== e.pointerId) return
                  const mx = e.clientX - d.x, my = e.clientY - d.y
                  if (!d.moved && Math.hypot(mx, my) < 3) return // a click, not a drag
                  if (!d.moved) { d.moved = true; setDraggingKey(d.key) }
                  setShift(d.key, d.dx + mx / PREVIEW_SCALE, d.dy + my / PREVIEW_SCALE)
                }}
                onPointerUp={() => { drag.current = null; setDraggingKey(null) }}
                onPointerCancel={() => { drag.current = null; setDraggingKey(null) }}>
                {mode === 'design' && (
                  <style>{`.ts-design{touch-action:none;user-select:none}.ts-design img{-webkit-user-drag:none}.ts-design [data-el]{cursor:${draggingKey ? 'grabbing' : 'grab'}}.ts-design [data-el]:hover{outline:2px dashed rgba(37,99,235,.55);outline-offset:1px}${sel ? `.ts-design [data-el="${sel}"]{outline:3px solid #2563eb !important;outline-offset:2px}` : ''}${selField ? `.ts-design [data-el="${selField.replace(/"/g, '')}"]{outline:3px solid #2563eb !important;outline-offset:2px}` : ''}${selSub ? `.ts-design [data-sub="${selSub.replace(/"/g, '')}"]{outline:2px solid #f59e0b !important;outline-offset:-1px}` : ''}${selMove && selMove !== sel && !selField ? `.ts-design [data-el="${selMove}"]{outline:2px dashed #2563eb;outline-offset:3px}` : ''}`}</style>
                )}
                <div style={{ width: '210mm', transform: `scale(${PREVIEW_SCALE})`, transformOrigin: 'top left' }}>
                  <TranscriptSheet t={sample || SAMPLE} logoSrc={logoSrc} config={draft} design={design} qr={draft.show.qr ? PREVIEW_QR : undefined} />
                </div>
                {mode === 'design' && rbox && boxKey && (
                  <>
                    <div className="pointer-events-none absolute z-10 border border-blue-500"
                      style={{ left: rbox.left, top: rbox.top, width: rbox.width, height: rbox.height }} />
                    <span className="pointer-events-none absolute z-10 whitespace-nowrap rounded bg-blue-600 px-1.5 py-0.5 text-[10px] font-medium text-white shadow"
                      style={{ left: rbox.left + rbox.width + 18, top: rbox.top + rbox.height + 2 }}>{boxLabel()}</span>
                    {(() => {
                      // edge handles stay inside the box's middle (shorter on thin parts like one information row),
                      // the corner sits just outside the box, so the three never overlap
                      const eh = Math.max(6, Math.min(20, rbox.height - 6)), sw = Math.max(6, Math.min(20, rbox.width - 6))
                      return ([
                        ['e', 'Resize width', 'cursor-ew-resize', rbox.left + rbox.width - 5, rbox.top + (rbox.height - eh) / 2, 10, eh],
                        ['s', 'Resize height', 'cursor-ns-resize', rbox.left + (rbox.width - sw) / 2, rbox.top + rbox.height - 5, sw, 10],
                        ['se', 'Resize the selected part — drag, or use arrow keys', 'cursor-nwse-resize', rbox.left + rbox.width + 2, rbox.top + rbox.height + 2, 13, 13],
                      ] as const)
                    })().map(([dir, label, cls, x, y, w, h]) => (
                      <div key={dir} role="slider" tabIndex={dir === 'se' ? 0 : -1} aria-label={label} title={label}
                        aria-valuenow={Math.round((dir === 's' ? rbox.height : rbox.width) / PREVIEW_SCALE)}
                        className={`absolute z-10 rounded-sm border-2 border-white bg-blue-600 shadow outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${cls}`}
                        style={{ left: x, top: y, width: w, height: h, touchAction: 'none' }}
                        onPointerDown={(e) => startResize(e, dir)}
                        onPointerMove={moveResize}
                        onPointerUp={(e) => { e.stopPropagation(); rdrag.current = null }}
                        onPointerCancel={() => { rdrag.current = null }}
                        onKeyDown={(e) => {
                          const k: Record<string, [number, number]> = { ArrowRight: [2, 0], ArrowLeft: [-2, 0], ArrowDown: [0, 2], ArrowUp: [0, -2] }
                          if (!k[e.key] || !boxKey) return
                          e.preventDefault()
                          const w0 = rbox.width / PREVIEW_SCALE, h0 = rbox.height / PREVIEW_SCALE
                          setPartBox(boxKey, k[e.key][0] ? w0 + k[e.key][0] : boxStyle.w, k[e.key][1] ? h0 + k[e.key][1] : boxStyle.h)
                        }} />
                    ))}
                  </>
                )}
                {/* drag layer: press anywhere to move the logo centre there, drag to fine-tune;
                    arrow keys nudge it 1 % (Shift = 5 %) */}
                {mode === 'watermark' && <div
                  role="slider" tabIndex={0} aria-label="Watermark position — drag, click, or use arrow keys"
                  aria-valuenow={draft.watermark.x} aria-valuemin={0} aria-valuemax={100}
                  aria-valuetext={`${draft.watermark.x}% across, ${draft.watermark.y}% down`}
                  className="absolute inset-0 cursor-crosshair touch-none outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                  onPointerDown={(e) => { dragging.current = true; e.currentTarget.setPointerCapture(e.pointerId); placeAt(e.clientX, e.clientY) }}
                  onPointerMove={(e) => { if (dragging.current) placeAt(e.clientX, e.clientY) }}
                  onPointerUp={() => { dragging.current = false }}
                  onPointerCancel={() => { dragging.current = false }}
                  onKeyDown={(e) => {
                    const step = e.shiftKey ? 5 : 1
                    const k: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
                    if (k[e.key]) { e.preventDefault(); nudge(...k[e.key]) }
                  }}
                >
                  {box && draft.watermark.opacity > 0 && (
                    <div className="pointer-events-none absolute rounded-full border-2 border-dashed border-blue-500/80"
                      style={{
                        width: (box.width * draft.watermark.size) / 100, height: (box.width * draft.watermark.size) / 100,
                        left: box.left + (box.width * draft.watermark.x) / 100, top: box.top + (box.height * draft.watermark.y) / 100,
                        transform: 'translate(-50%, -50%)',
                      }}>
                      <span className="absolute left-1/2 top-1/2 flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-blue-600 text-white shadow"><Move className="h-3.5 w-3.5" /></span>
                    </div>
                  )}
                </div>}
              </div>
              </div>
              <p className="mt-1 text-center text-[11px] text-gray-500">
                {mode === 'design' ? 'Click a part to change it · drag a part to move it · drag the blue edges / corner to change its box size' : 'Drag the logo · or click where it should go · arrow keys nudge'}
              </p>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

/** "rgb(30, 58, 138)" → "#1e3a8a" (transparent → fallback). */
function rgbToHex(css: string, fallback: string): string {
  const m = css.match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+))?/)
  if (!m || (m[4] !== undefined && Number(m[4]) === 0)) return fallback
  return '#' + [m[1], m[2], m[3]].map((x) => Number(x).toString(16).padStart(2, '0')).join('')
}

function PosRow({ label, shift, onSet, note }: { label: string; shift: { dx: number; dy: number }; onSet: (dx: number, dy: number) => void; note?: string }) {
  const sgn = (v: number) => `${v > 0 ? '+' : ''}${v}`
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md bg-gray-50 px-2 py-1.5 text-sm text-gray-700">
      <Move className="h-4 w-4 text-blue-700" />
      <span>{label}{note && <span className="text-xs text-gray-500"> ({note})</span>}:</span>
      <b className="tabular-nums">{sgn(shift.dx)}, {sgn(shift.dy)} px</b>
      <span className="ml-auto inline-flex gap-1">
        {([[-2, 0, ChevronLeft, 'left'], [0, -2, ChevronUp, 'up'], [0, 2, ChevronDown, 'down'], [2, 0, ChevronRight, 'right']] as const).map(([x, y, Icon, n]) => (
          <button key={n} type="button" aria-label={`Move ${n}`} onClick={() => onSet(shift.dx + x, shift.dy + y)}
            className="rounded border border-gray-300 bg-white p-1 hover:bg-gray-100"><Icon className="h-3.5 w-3.5" /></button>
        ))}
        <button type="button" disabled={!shift.dx && !shift.dy} onClick={() => onSet(0, 0)}
          className="rounded border border-gray-300 bg-white px-2 text-xs hover:bg-gray-100 disabled:opacity-40">Reset position</button>
      </span>
    </div>
  )
}

/** Editor for ONE item: font size, font, bold, italic, text colour (and background for chips / table cells). */
function PartEditor({ k, st, seen, bg, onChange, onReset }: {
  k: string; st: PartStyle; seen: { fs: number; color: string; bg: string }; bg?: boolean
  onChange: (p: Partial<PartStyle>) => void; onReset: () => void
}) {
  const fs = st.fs ?? seen.fs
  return (
    <div className="space-y-2 rounded-md border border-amber-300 bg-amber-50/60 p-2.5">
      <p className="text-sm font-semibold text-amber-900">Only this: {partLabel(k)}</p>
      <label className="block text-sm">
        <span className="flex justify-between text-gray-700"><span>Font size</span><b>{fs} px{st.fs === undefined ? ' (as now)' : ''}</b></span>
        <input type="range" min={PART_FS[0]} max={PART_FS[1]} step={0.5} value={fs} aria-label="Item font size"
          onChange={(e) => onChange({ fs: Number(e.target.value) })} className="mt-1 w-full accent-amber-600" />
      </label>
      <label className="block text-sm">
        <span className="text-gray-700">Font</span>
        <select value={st.font || ''} onChange={(e) => onChange({ font: e.target.value || undefined })} aria-label="Item font"
          className="mt-1 block w-full rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-sm">
          <option value="">Same as the part</option>
          {FONTS.map((f) => <option key={f.key} value={f.key} style={{ fontFamily: f.stack }}>{f.label}</option>)}
        </select>
      </label>
      <div className="flex flex-wrap items-center gap-4">
        <ColorField label="Text colour" value={st.color} shown={seen.color} onChange={(v) => onChange({ color: v })} />
        {bg && <ColorField label="Background" value={st.bg} shown={seen.bg} onChange={(v) => onChange({ bg: v })} />}
        <label className="flex items-center gap-1.5 text-sm text-gray-700">
          <input type="checkbox" aria-label="Item bold" checked={st.bold ?? false} onChange={(e) => onChange({ bold: e.target.checked })} /> <b>Bold</b>
        </label>
        <label className="flex items-center gap-1.5 text-sm text-gray-700">
          <input type="checkbox" aria-label="Item italic" checked={!!st.italic} onChange={(e) => onChange({ italic: e.target.checked || undefined })} /> <i>Italic</i>
        </label>
        {Object.keys(st).length > 0 && (
          <button type="button" onClick={onReset} className="text-xs font-medium text-red-600 hover:underline">Reset this item</button>
        )}
      </div>
    </div>
  )
}

function ColorField({ label, value, shown, onChange }: { label: string; value?: string; shown: string; onChange: (v: string | undefined) => void }) {
  return (
    <span className="flex items-center gap-1.5 text-sm text-gray-700">
      <input type="color" aria-label={label} value={value || shown} onChange={(e) => onChange(e.target.value)}
        className="h-8 w-10 cursor-pointer rounded border border-gray-300 bg-white p-0.5" />
      {label}
      {value && <button type="button" onClick={() => onChange(undefined)} className="text-xs text-blue-700 hover:underline">default</button>}
    </span>
  )
}

const ZOOMS = [0.5, 0.75, 1, 1.25]

// small grey placeholder square for the QR in the preview (real QR is generated with the transcript)
const PREVIEW_QR = 'data:image/svg+xml;utf8,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#fff"/><path d="M0 0h4v4H0zM6 0h4v4H6zM0 6h4v4H0zM5 5h1v1H5zM7 6h1v3H7zM9 5h1v2H9z" fill="#111"/></svg>')
