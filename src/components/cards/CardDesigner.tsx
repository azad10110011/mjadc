'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import QRCode from 'qrcode'
import { Button } from '@/components/ui'
import { api, UPLOAD_BASE } from '@/lib/api'
import {
  Search, Loader2, Trash2, Copy, ArrowUp, ArrowDown, RotateCcw, RotateCw, Save,
} from 'lucide-react'
import {
  CardTemplate, CardElement, CardAssets, Person,
  elementInnerHtml, elementBoxCss, verifyUrlForCode, hasLabelStyle,
} from '@/lib/idcard'
import { DesignLibrary } from '@/components/designs/DesignLibrary'
import type { DesignDocType } from '@/lib/designLibrary'

// Session 36: the ID Card designer, shared with the Admit Card page (audience 'admit').
export type Audience = string
export const ID_AUDIENCES: { key: Audience; label: string }[] = [
  { key: 'students', label: 'Students' },
  { key: 'teachers', label: 'Teachers' },
  { key: 'staff', label: 'Staff' },
]
export interface FieldKey { key: string; label: string }
interface PersonRow { id: number; name: string; sub: string; custom?: boolean }

export const inputCls = 'h-9 rounded-lg border border-gray-300 bg-white px-2 text-sm focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-200'

export function siteBase(): string {
  const env = process.env.NEXT_PUBLIC_SITE_URL
  if (env) return env.replace(/\/+$/, '')
  if (typeof window !== 'undefined') return window.location.origin
  return 'https://www.mjadc.ac.bd'
}

export async function loadAssets(): Promise<CardAssets> {
  const assets: CardAssets = { uploadBase: UPLOAD_BASE }
  try {
    const res: any = await api.get('/admin/settings')
    const arr = res.data || []
    const logo = arr.find((s: any) => s.setting_key === 'college_logo')
    const sig = arr.find((s: any) => s.setting_key === 'principal_signature')
    if (logo?.setting_value) assets.logo = `${UPLOAD_BASE}/${String(logo.setting_value).replace(/^\/+/, '')}`
    if (sig?.setting_value) assets.signature = `${UPLOAD_BASE}/${String(sig.setting_value).replace(/^\/+/, '')}`
  } catch {}
  return assets
}

export async function qrFor(person: Person): Promise<string> {
  // Session 134: QR carries an opaque code (no id). Falls back to empty if the code isn't present.
  const code = String(person.verify_code || '')
  if (!code) return ''
  try {
    return await QRCode.toDataURL(verifyUrlForCode(siteBase(), code), { width: 240, margin: 0 })
  } catch {
    return ''
  }
}


export interface CardDesignerProps {
  /** Which designs can be edited (a selector is shown when there is more than one). */
  audiences?: { key: Audience; label: string }[]
  /** Show the "save for specific people" list (ID cards). Off for the admit card. */
  perPerson?: boolean
  /** Add preview-only data to the sample (e.g. admit card routine rows). */
  prepareSample?: (sample: Person) => Person
  /** Widest the canvas may be, in px (the admit card is much wider than an ID card). */
  maxCanvasPx?: number
  /** Text shown under the canvas. */
  note?: string
  /** Called after a successful save / reset with the new template. */
  onSaved?: (tpl: CardTemplate) => void
}

export function CardDesigner({ audiences = ID_AUDIENCES, perPerson = true, prepareSample, maxCanvasPx = 340, note, onSaved }: CardDesignerProps) {
  const [audience, setAudience] = useState<Audience>(audiences[0].key)
  const [tpl, setTpl] = useState<CardTemplate | null>(null)
  const [fields, setFields] = useState<FieldKey[]>([])
  const [sample, setSample] = useState<Person>({})
  const [assets, setAssets] = useState<CardAssets>({ uploadBase: UPLOAD_BASE })
  const [qr, setQr] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [addKind, setAddKind] = useState('')
  const [people, setPeople] = useState<PersonRow[]>([])
  const [peopleLoading, setPeopleLoading] = useState(perPerson)
  const [pickSel, setPickSel] = useState<Set<number>>(new Set())
  const [personQuery, setPersonQuery] = useState('')
  const [customIds, setCustomIds] = useState<Set<number>>(new Set())

  const canvasRef = useRef<HTMLDivElement>(null)
  const drag = useRef<null | { mode: string; sx: number; sy: number; ox: number; oy: number; ow: number; oh: number; id: string }>(null)
  // Session 57: watermark moved / resized with the mouse while "Move / resize watermark" is on.
  const [wmEdit, setWmEdit] = useState(false)
  const [wmAr, setWmAr] = useState(1)
  const wmDrag = useRef<null | { mode: 'move' | 'size'; sx: number; sy: number; x: number; y: number; scale: number }>(null)

  // People picker list for the chosen audience. The loading flag is set true in the audience handler
  // (and starts true) so no setState runs synchronously in the effect body.
  useEffect(() => {
    if (!perPerson) return
    let alive = true
    api.get(`/admin/id-cards?type=${audience}`)
      .then((r: any) => { if (alive) setPeople((r.data || []).map((p: any) => ({ id: Number(p.id), name: String(p.name || ''), sub: String(p.student_id || p.designation || '') }))) })
      .catch(() => { if (alive) setPeople([]) })
      .finally(() => { if (alive) setPeopleLoading(false) })
    return () => { alive = false }
  }, [audience, perPerson])

  // Load a template + its field list + sample + which people have their own design, when the audience
  // changes. State is reset in the audience <select> handler to avoid synchronous setState in the effect.
  useEffect(() => {
    let alive = true
    api.get(`/admin/card-templates?audience=${audience}`)
      .then((r: any) => {
        if (!alive) return
        setTpl(r.data.template)
        setFields(r.data.fields || [])
        setSample(r.data.sample || {})
        setCustomIds(new Set<number>(r.data.custom_ids || []))
      })
      .catch((e: unknown) => alive && setMsg({ ok: false, text: e instanceof Error ? e.message : 'Could not load' }))
    return () => { alive = false }
  }, [audience])

  const changeAudience = (a: Audience) => {
    setTpl(null); setSelectedId(null); setDirty(false); setMsg(null); setPickSel(new Set()); setPersonQuery(''); setPeopleLoading(perPerson)
    setAudience(a)
  }

  // No uploaded logo in settings → use the site's own copy (same as the admit card page).
  useEffect(() => { loadAssets().then((a) => setAssets({ ...a, logo: a.logo || '/college_logo.png' })) }, [])
  const shown = useMemo(() => (prepareSample ? prepareSample(sample) : sample), [prepareSample, sample])
  useEffect(() => { if (sample && sample.id !== undefined) qrFor(sample).then(setQr) }, [sample, audience])

  // Fit the card into the canvas width (340px for ID cards, wider for the admit card).
  const pxPerMm = useMemo(() => (tpl ? Math.min(6, maxCanvasPx / tpl.width_mm) : 4), [tpl, maxCanvasPx])

  const selected = tpl?.elements.find((e) => e.id === selectedId) || null

  // Resize handles for the selected element (computed, not inside render as an IIFE).
  const handles = useMemo(() => {
    if (!selected || !tpl) return [] as { m: string; cx: number; cy: number; cur: string }[]
    const b = elementBoxCss(selected, 'screen', pxPerMm)
    const left = parseFloat(b.left), top = parseFloat(b.top), w = parseFloat(b.width), h = parseFloat(b.height)
    return [
      { m: 'nw', cx: left, cy: top, cur: 'nwse-resize' },
      { m: 'ne', cx: left + w, cy: top, cur: 'nesw-resize' },
      { m: 'sw', cx: left, cy: top + h, cur: 'nesw-resize' },
      { m: 'se', cx: left + w, cy: top + h, cur: 'nwse-resize' },
    ]
  }, [selected, tpl, pxPerMm])

  const patchEl = useCallback((id: string, patch: Partial<CardElement>) => {
    setTpl((t) => (t ? { ...t, elements: t.elements.map((e) => (e.id === id ? { ...e, ...patch } : e)) } : t))
    setDirty(true)
  }, [])

  const onPointerDown = (e: React.PointerEvent, el: CardElement, mode: string) => {
    e.stopPropagation()
    e.preventDefault()
    setSelectedId(el.id)
    drag.current = { mode, sx: e.clientX, sy: e.clientY, ox: el.x, oy: el.y, ow: el.w, oh: el.h, id: el.id }
    canvasRef.current?.setPointerCapture?.(e.pointerId)
  }
  const onWmDown = (e: React.PointerEvent, mode: 'move' | 'size') => {
    if (!tpl?.watermark) return
    e.stopPropagation()
    e.preventDefault()
    const wm = tpl.watermark
    wmDrag.current = { mode, sx: e.clientX, sy: e.clientY, x: wm.x ?? 50, y: wm.y ?? 50, scale: wm.scale ?? 60 }
    canvasRef.current?.setPointerCapture?.(e.pointerId)
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const wd = wmDrag.current
    if (wd && tpl) {
      const W = tpl.width_mm * pxPerMm, H = tpl.height_mm * pxPerMm
      const dx = e.clientX - wd.sx, dy = e.clientY - wd.sy
      const c = (n: number, lo: number, hi: number) => Math.round(Math.max(lo, Math.min(hi, n)) * 10) / 10
      const patch = wd.mode === 'move'
        ? { x: c(wd.x + (dx / W) * 100, 0, 100), y: c(wd.y + (dy / H) * 100, 0, 100) }
        // the logo grows from its centre, so a corner moved d px makes it 2d px wider
        : { scale: c(wd.scale + ((dx * 2) / W) * 100, 20, 100) }
      setTpl((t) => (t ? { ...t, watermark: { ...t.watermark, enabled: true, ...patch } } : t))
      setDirty(true)
      return
    }
    const d = drag.current
    if (!d || !tpl) return
    const dx = (e.clientX - d.sx) / pxPerMm
    const dy = (e.clientY - d.sy) / pxPerMm
    const r = (n: number) => Math.round(n * 100) / 100
    let { ox: x, oy: y, ow: w, oh: h } = d
    // Session 36 fix: "move" contains an 'e', so a plain move used to ALSO widen the item (drag right =
    // wider, drag left = narrower). Corner letters only apply to the resize handles (nw / ne / sw / se).
    if (d.mode === 'move') { x = d.ox + dx; y = d.oy + dy }
    else {
      if (d.mode.includes('e')) w = d.ow + dx
      if (d.mode.includes('s')) h = d.oh + dy
      if (d.mode.includes('w')) { x = d.ox + dx; w = d.ow - dx }
      if (d.mode.includes('n')) { y = d.oy + dy; h = d.oh - dy }
    }
    w = Math.max(1, w); h = Math.max(0.3, h)
    patchEl(d.id, { x: r(x), y: r(y), w: r(w), h: r(h) })
  }
  const onPointerUp = (e: React.PointerEvent) => {
    drag.current = null
    wmDrag.current = null
    canvasRef.current?.releasePointerCapture?.(e.pointerId)
  }

  const addElement = (kind: string) => {
    if (!tpl || !kind) return
    const id = 'e' + Math.random().toString(36).slice(2, 8)
    const cx = Math.max(0, tpl.width_mm / 2 - 10)
    const cy = Math.max(0, tpl.height_mm / 2 - 3)
    const z = Math.max(1, ...tpl.elements.map((e) => e.z || 1)) + 1
    let el: CardElement
    if (kind === '__text') el = { id, type: 'text', text: 'Text', x: cx, y: cy, w: 24, h: 6, z, fontSize: 8, color: '#374151', align: 'left' }
    else if (kind === '__photo') el = { id, type: 'photo', x: cx, y: cy, w: 16, h: 20, z, border: '#d1d5db' }
    else if (kind === '__qr') el = { id, type: 'qr', x: cx, y: cy, w: 13, h: 13, z }
    else if (kind === '__logo') el = { id, type: 'image', src: 'logo', x: cx, y: cy, w: 16, h: 16, z }
    else if (kind === '__sig') el = { id, type: 'image', src: 'signature', x: cx, y: cy, w: 20, h: 8, z }
    else if (kind === '__box') el = { id, type: 'box', x: cx, y: cy, w: 24, h: 12, z: 1, bg: '#eef2ff' }
    else if (kind === '__line') el = { id, type: 'line', x: cx, y: cy, w: 30, h: 0.5, z, color: '#9ca3af' }
    else if (kind === '__routine') el = { id, type: 'routine', x: 5, y: cy, w: Math.max(40, tpl.width_mm - 10), h: 40, z, fontSize: 8.5, color: '#1f2937', bg: '#1e3a5f', border: '#9ca3af' }
    else {
      const f = fields.find((x) => x.key === kind)
      el = { id, type: 'field', field: kind, label: f?.label || '', x: cx, y: cy, w: 30, h: 5, z, fontSize: 8, color: '#374151', align: 'left' }
    }
    setTpl({ ...tpl, elements: [...tpl.elements, el] })
    setSelectedId(id)
    setDirty(true)
    setAddKind('')
  }

  const removeEl = (id: string) => { setTpl((t) => (t ? { ...t, elements: t.elements.filter((e) => e.id !== id) } : t)); setSelectedId(null); setDirty(true) }
  const dupEl = (el: CardElement) => {
    const id = 'e' + Math.random().toString(36).slice(2, 8)
    setTpl((t) => (t ? { ...t, elements: [...t.elements, { ...el, id, x: el.x + 2, y: el.y + 2 }] } : t))
    setSelectedId(id); setDirty(true)
  }
  const bump = (el: CardElement, dir: 1 | -1) => patchEl(el.id, { z: Math.max(0, (el.z || 1) + dir) })

  // Save scope: no checkbox selection -> everyone of this audience; selection -> only those people.
  const save = async () => {
    if (!tpl) return
    const ids = [...pickSel]
    if (ids.length && !confirm(`Save this design only for the ${ids.length} selected person(s)? Everyone else keeps the current design.`)) return
    setSaving(true); setMsg(null)
    try {
      await api.put('/admin/card-templates', { audience, ids, ...tpl })
      setDirty(false)
      setMsg(ids.length
        ? { ok: true, text: `Design saved only for the selected ${ids.length} person(s). Other people keep the general design.` }
        : { ok: true, text: audience === 'admit' ? 'Admit card design saved. Preview, Print and Download PDF use it.' : 'ID card design saved for all. It is used for printing and for the QR verification.' })
      onSaved?.(tpl)
      // Refresh the "own design" badges after a per-person save.
      const r: any = await api.get(`/admin/card-templates?audience=${audience}`)
      setCustomIds(new Set<number>(r.data.custom_ids || []))
    } catch (e: unknown) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Save failed' })
    } finally { setSaving(false) }
  }
  const reset = async () => {
    const ids = [...pickSel]
    const q = ids.length
      ? `Remove the personal design of the ${ids.length} selected person(s)? They will use the general design.`
      : perPerson ? 'Reset this card to the default design? The general design and every personal design will be removed.' : 'Reset this design to the default layout?'
    if (!confirm(q)) return
    setSaving(true); setMsg(null)
    try {
      const r: any = await api.post('/admin/card-templates/reset', { audience, ids })
      setTpl(r.data.template); setSelectedId(null); setDirty(false); onSaved?.(r.data.template)
      setCustomIds(new Set<number>(r.data.custom_ids || []))
      setMsg({ ok: true, text: ids.length ? 'Removed the personal design of the selected people.' : 'Reset to the default design.' })
    } catch (e: unknown) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Reset failed' })
    } finally { setSaving(false) }
  }
  // Open a person's own design (falls back to the general one if they have none) and mark it selected.
  const loadPersonDesign = async (p: PersonRow) => {
    setSaving(true); setMsg(null)
    try {
      const r: any = await api.get(`/admin/card-templates?audience=${audience}&person_id=${p.id}`)
      setTpl(r.data.template); setSample(r.data.sample || {}); setSelectedId(null); setDirty(false)
      setMsg({ ok: true, text: customIds.has(p.id) ? `Editing the personal design of ${p.name}.` : `${p.name} has no personal design — showing the general one. Save with them ticked to give them their own.` })
    } catch (e: unknown) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Could not load' })
    } finally { setSaving(false) }
  }

  const filteredPeople = useMemo(() => {
    const q = personQuery.trim().toLowerCase()
    if (!q) return people
    return people.filter((p) => p.name.toLowerCase().includes(q) || p.sub.toLowerCase().includes(q))
  }, [people, personQuery])
  const allPicked = filteredPeople.length > 0 && filteredPeople.every((p) => pickSel.has(p.id))
  const togglePick = (id: number) => setPickSel((prev) => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n })

  return (
    <div className="grid gap-4 lg:grid-cols-[auto_1fr]">
      {/* Canvas */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {audiences.length > 1 && (
            <select value={audience} onChange={(e) => changeAudience(e.target.value as Audience)} className={inputCls} aria-label="Card for">
              {audiences.map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}
            </select>
          )}
          <select value={addKind} onChange={(e) => addElement(e.target.value)} className={inputCls} aria-label="Add item">
            <option value="">+ Add item…</option>
            <optgroup label="Fields">
              {fields.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
            </optgroup>
            <optgroup label="Other">
              <option value="__text">Fixed text</option>
              <option value="__photo">Photo</option>
              <option value="__qr">QR code</option>
              <option value="__logo">College logo</option>
              <option value="__sig">Signature</option>
              <option value="__box">Box / background</option>
              <option value="__line">Line</option>
              {audience === 'admit' && <option value="__routine">Exam routine table</option>}
            </optgroup>
          </select>
          <Button size="sm" onClick={save} disabled={!tpl || saving || !dirty}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            {pickSel.size ? `Save for selected (${pickSel.size})` : perPerson ? 'Save for all' : 'Save design'}
          </Button>
          <Button size="sm" variant="outline" onClick={reset} disabled={!tpl || saving}>
            <RotateCcw className="h-4 w-4" /> Reset
          </Button>
          {tpl && (
            <Button size="sm" variant="ghost" onClick={() => { setTpl({ ...tpl, width_mm: tpl.height_mm, height_mm: tpl.width_mm }); setDirty(true) }}
              title="Swap width and height">
              <RotateCw className="h-4 w-4" /> {tpl.width_mm < tpl.height_mm ? 'Make landscape' : 'Make portrait'}
            </Button>
          )}
        </div>

        {msg && <p className={`rounded-lg px-3 py-2 text-sm ${msg.ok ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-700'}`}>{msg.text}</p>}

        {!tpl ? (
          <div className="flex h-80 w-80 items-center justify-center rounded-lg border border-gray-200 bg-gray-50 text-sm text-gray-500">Loading…</div>
        ) : (
          <div
            ref={canvasRef}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerDown={() => setSelectedId(null)}
            className="relative touch-none select-none rounded-lg border border-gray-300 shadow-inner"
            style={{ width: tpl.width_mm * pxPerMm, height: tpl.height_mm * pxPerMm, background: tpl.background, overflow: 'hidden' }}
          >
            {[...tpl.elements].sort((a, b) => (a.z || 1) - (b.z || 1)).map((el) => {
              const isSel = el.id === selectedId
              const style = elementBoxCss(el, 'screen', pxPerMm)
              return (
                <div
                  key={el.id}
                  onPointerDown={(e) => onPointerDown(e, el, 'move')}
                  style={{ ...(Object.fromEntries(Object.entries(style).map(([k, v]) => [k.replace(/-([a-z])/g, (_, c) => c.toUpperCase()), v])) as any), cursor: 'move', outline: isSel ? '2px solid #2563eb' : '1px dashed rgba(37,99,235,0.25)' }}
                  dangerouslySetInnerHTML={{ __html: elementInnerHtml(el, shown, audience, assets, qr, 'screen', pxPerMm) }}
                />
              )
            })}
            {tpl.watermark?.enabled && assets.logo && (() => {
              const W = tpl.width_mm * pxPerMm, H = tpl.height_mm * pxPerMm
              const scale = Math.max(20, Math.min(100, tpl.watermark.scale ?? 60))
              const cx = (W * Math.max(0, Math.min(100, tpl.watermark.x ?? 50))) / 100
              const cy = (H * Math.max(0, Math.min(100, tpl.watermark.y ?? 50))) / 100
              let w = (W * scale) / 100, h = w / wmAr
              const maxH = (H * scale) / 100
              if (h > maxH) { h = maxH; w = h * wmAr }
              return (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={assets.logo} alt="" crossOrigin="anonymous" draggable={false}
                    onLoad={(e) => { const im = e.currentTarget; if (im.naturalWidth && im.naturalHeight) setWmAr(im.naturalWidth / im.naturalHeight) }}
                    onPointerDown={wmEdit ? (e) => onWmDown(e, 'move') : undefined}
                    title={wmEdit ? 'Drag to move the watermark' : undefined}
                    style={{ position: 'absolute', left: cx - w / 2, top: cy - h / 2, width: w, height: h, objectFit: 'contain',
                      opacity: Math.max(0.02, Math.min(0.6, tpl.watermark.opacity ?? 0.1)),
                      zIndex: wmEdit ? 1000 : 998, pointerEvents: wmEdit ? 'auto' : 'none', cursor: wmEdit ? 'move' : undefined,
                      outline: wmEdit ? '2px dashed #d97706' : undefined, touchAction: 'none' }} />
                  {wmEdit && (
                    <div onPointerDown={(e) => onWmDown(e, 'size')} title="Drag to resize the watermark"
                      style={{ position: 'absolute', left: cx + w / 2 - 7, top: cy + h / 2 - 7, width: 14, height: 14, borderRadius: 3, background: '#fff', border: '2px solid #d97706', zIndex: 1001, cursor: 'nwse-resize', touchAction: 'none' }} />
                  )}
                </>
              )
            })()}
            {/* resize handles for the selected element */}
            {selected && handles.map((c) => (
              <div
                key={c.m}
                onPointerDown={(e) => onPointerDown(e, selected, c.m)}
                style={{ position: 'absolute', left: c.cx - 6, top: c.cy - 6, width: 12, height: 12, borderRadius: 3, background: '#fff', border: '2px solid #2563eb', zIndex: 999, cursor: c.cur, touchAction: 'none' }}
              />
            ))}
          </div>
        )}
        <p className="text-xs text-gray-500" style={{ maxWidth: Math.max(320, (tpl?.width_mm || 0) * pxPerMm) }}>{note || 'Drag an item to move it, drag a blue corner to resize. Tap an empty area to deselect. The QR on the card opens a public page that verifies the card.'}</p>

        {/* Save scope: tick people to give them their own design; leave empty to save for everyone. */}
        {perPerson && (
        <div className="w-80 rounded-lg border border-gray-200">
          <div className="flex items-center justify-between border-b border-gray-100 px-3 py-2">
            <span className="text-sm font-semibold text-gray-800">Save for specific {audience}</span>
            <button type="button" className="text-xs text-blue-600 underline" onClick={() => setPickSel(allPicked ? new Set() : new Set(filteredPeople.map((p) => p.id)))}>
              {allPicked ? 'Deselect all' : 'Select all'}
            </button>
          </div>
          <p className="px-3 pt-2 text-[11px] text-gray-500">Tick one or more people and press Save — only they get this design. Leave unticked to save for all.</p>
          <div className="px-3 py-2">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <input value={personQuery} onChange={(e) => setPersonQuery(e.target.value)} placeholder={`Search ${audience}…`} className={`${inputCls} w-full pl-9`} />
            </div>
          </div>
          <div className="max-h-60 overflow-auto">
            {peopleLoading ? <div className="p-4 text-center text-xs text-gray-500">Loading…</div>
              : filteredPeople.length === 0 ? <div className="p-4 text-center text-xs text-gray-500">No records</div>
              : filteredPeople.map((p) => (
                <div key={p.id} className="flex cursor-pointer items-center gap-2 px-3 py-1.5 hover:bg-blue-50" onClick={() => togglePick(p.id)}>
                  <input type="checkbox" checked={pickSel.has(p.id)} onChange={() => togglePick(p.id)} onClick={(e) => e.stopPropagation()} />
                  <span className="flex-1 truncate text-sm text-gray-800">
                    {p.name}
                    {customIds.has(p.id) && <span className="ml-1 rounded bg-blue-100 px-1 text-[10px] font-medium text-blue-700">own design</span>}
                  </span>
                  <span className="text-xs text-gray-500">{p.sub}</span>
                  <button type="button" className="text-[11px] text-blue-600 underline" onClick={(e) => { e.stopPropagation(); loadPersonDesign(p) }} title="Load this person's design in the canvas">edit</button>
                </div>
              ))}
          </div>
        </div>
        )}
      </div>

      {/* Properties */}
      <div>
        {selected ? (
          <ElementProps el={selected} fields={fields} onChange={(patch) => patchEl(selected.id, patch)}
            onDelete={() => removeEl(selected.id)} onDup={() => dupEl(selected)} onBump={(d) => bump(selected, d)} />
        ) : (
          <div className="rounded-lg border border-dashed border-gray-300 p-6 text-sm text-gray-500">
            Select an item on the card to edit it, or use <b>+ Add item</b> to add one.
            {tpl && (
              <div className="mt-4 grid grid-cols-2 gap-3">
                <label className="text-xs text-gray-600">Card width (mm)
                  <input type="number" min={20} max={300} value={tpl.width_mm} onChange={(e) => { setTpl({ ...tpl, width_mm: Number(e.target.value) || tpl.width_mm }); setDirty(true) }} className={`${inputCls} mt-1 w-full`} />
                </label>
                <label className="text-xs text-gray-600">Card height (mm)
                  <input type="number" min={20} max={300} value={tpl.height_mm} onChange={(e) => { setTpl({ ...tpl, height_mm: Number(e.target.value) || tpl.height_mm }); setDirty(true) }} className={`${inputCls} mt-1 w-full`} />
                </label>
                <label className="col-span-2 flex items-center gap-2 text-xs text-gray-600">Background
                  <input type="color" value={tpl.background} onChange={(e) => { setTpl({ ...tpl, background: e.target.value }); setDirty(true) }} className="h-8 w-14 rounded border border-gray-300" />
                </label>
                <div className="col-span-2 mt-1 border-t border-gray-100 pt-3">
                  <label className="flex items-center gap-2 text-xs font-medium text-gray-700">
                    <input type="checkbox" checked={!!tpl.watermark?.enabled}
                      onChange={(e) => { setTpl({ ...tpl, watermark: { ...tpl.watermark, enabled: e.target.checked } }); setDirty(true) }}
                      className="h-4 w-4 rounded border-gray-300" />
                    Logo watermark
                  </label>
                  {!assets.logo && (
                    <p className="mt-1 text-[11px] text-amber-600">Upload a college logo in ID Card settings to use a watermark.</p>
                  )}
                  {tpl.watermark?.enabled && (
                    <div className="mt-2 grid grid-cols-2 gap-3">
                      <label className="text-xs text-gray-600">Opacity: {Math.round((tpl.watermark?.opacity ?? 0.1) * 100)}%
                        <input type="range" min={2} max={60} value={Math.round((tpl.watermark?.opacity ?? 0.1) * 100)}
                          onChange={(e) => { setTpl({ ...tpl, watermark: { ...tpl.watermark, enabled: true, opacity: Number(e.target.value) / 100 } }); setDirty(true) }}
                          className="mt-1 w-full" />
                      </label>
                      <label className="text-xs text-gray-600">Size: {Math.round(tpl.watermark?.scale ?? 60)}%
                        <input type="range" min={20} max={100} value={tpl.watermark?.scale ?? 60}
                          onChange={(e) => { setTpl({ ...tpl, watermark: { ...tpl.watermark, enabled: true, scale: Number(e.target.value) } }); setDirty(true) }}
                          className="mt-1 w-full" />
                      </label>
                      <div className="col-span-2 flex flex-wrap items-center gap-2">
                        <button type="button" onClick={() => { setWmEdit((v) => !v); setSelectedId(null) }}
                          className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${wmEdit ? 'border-amber-500 bg-amber-50 text-amber-800' : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'}`}>
                          {wmEdit ? 'Done moving watermark' : 'Move / resize watermark with mouse'}
                        </button>
                        <button type="button" className="text-xs text-blue-600 underline"
                          onClick={() => { setTpl({ ...tpl, watermark: { ...tpl.watermark, enabled: true, x: 50, y: 50 } }); setDirty(true) }}>
                          centre it
                        </button>
                      </div>
                      {wmEdit && <p className="col-span-2 text-[11px] text-amber-700">Drag the logo to move it; drag its orange corner to resize. Items under it can&apos;t be moved until you press Done.</p>}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
      {tpl && (
        <div className="lg:col-span-2">
          <DesignLibrary<CardTemplate>
            type={(audience === 'admit' ? 'admit' : `id_${audience}`) as DesignDocType}
            what={audience === 'admit' ? 'admit card' : 'ID card'}
            current={() => tpl}
            onLoad={(data, name) => {
              setTpl({ ...data, elements: Array.isArray(data.elements) ? data.elements : [] })
              setSelectedId(null); setDirty(true)
              setMsg({ ok: true, text: `"${name}" is in the editor. Press Save to make it the default design, or just pick it on the print page.` })
            }}
          />
        </div>
      )}
    </div>
  )
}

function PlaceholderHint({ fields }: { fields: FieldKey[] }) {
  return (
    <div className="rounded-md bg-gray-50 px-2 py-1.5 text-[11px] leading-relaxed text-gray-500">
      Shown exactly as typed — add <b>:</b> yourself if you want one. Insert values with <code className="rounded bg-gray-200 px-1">{'{field}'}</code>, e.g.{' '}
      <code className="rounded bg-gray-200 px-1">{'Designation: {designation} ({subject})'}</code>.
      <div className="mt-1">Available: {fields.map((f) => <span key={f.key} className="mr-1 whitespace-nowrap font-mono text-gray-600">{`{${f.key}}`}</span>)}</div>
    </div>
  )
}

function ElementProps({ el, fields, onChange, onDelete, onDup, onBump }: {
  el: CardElement; fields: FieldKey[]; onChange: (p: Partial<CardElement>) => void
  onDelete: () => void; onDup: () => void; onBump: (d: 1 | -1) => void
}) {
  const num = (k: keyof CardElement) => (
    <input type="number" step={0.5} value={(el[k] as number) ?? 0} onChange={(e) => onChange({ [k]: Number(e.target.value) } as any)} className={`${inputCls} w-full`} />
  )
  return (
    <div className="space-y-3 rounded-lg border border-gray-200 p-4">
      <div className="flex items-center justify-between">
        <h4 className="text-sm font-semibold capitalize text-gray-800">{el.type} item</h4>
        <div className="flex gap-1">
          <Button size="sm" variant="ghost" onClick={() => onBump(1)} title="Bring forward"><ArrowUp className="h-4 w-4" /></Button>
          <Button size="sm" variant="ghost" onClick={() => onBump(-1)} title="Send back"><ArrowDown className="h-4 w-4" /></Button>
          <Button size="sm" variant="ghost" onClick={onDup} title="Duplicate"><Copy className="h-4 w-4" /></Button>
          <Button size="sm" variant="ghost" onClick={onDelete} title="Remove"><Trash2 className="h-4 w-4 text-red-600" /></Button>
        </div>
      </div>

      {el.type === 'field' && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-xs text-gray-600">Value from
              <select value={el.field || ''} onChange={(e) => onChange({ field: e.target.value })} className={`${inputCls} mt-1 w-full`}>
                {fields.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
              </select>
            </label>
            <label className="block text-xs text-gray-600">Label (optional)
              <input value={el.label ?? ''} maxLength={120} onChange={(e) => onChange({ label: e.target.value })} placeholder={'e.g. ID:   or   {designation} ({subject})'} className={`${inputCls} mt-1 w-full`} />
            </label>
          </div>
          <PlaceholderHint fields={fields} />
        </>
      )}
      {el.type === 'text' && (
        <>
          <label className="block text-xs text-gray-600">Text
            <input value={el.text || ''} onChange={(e) => onChange({ text: e.target.value })} placeholder={'Any text, e.g. {name} — {full_class}'} className={`${inputCls} mt-1 w-full`} />
          </label>
          <PlaceholderHint fields={fields} />
        </>
      )}
      {el.type === 'image' && (
        <label className="block text-xs text-gray-600">Image
          <select value={el.src || 'logo'} onChange={(e) => onChange({ src: e.target.value as 'logo' | 'signature' })} className={`${inputCls} mt-1 w-full`}>
            <option value="logo">College logo</option>
            <option value="signature">Principal signature</option>
          </select>
        </label>
      )}

      {(el.type === 'field' || el.type === 'text') && (
        <div>
          {el.type === 'field' && el.label ? <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-gray-500">Value style</p> : null}
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs text-gray-600">Font size (pt){num('fontSize')}</label>
            <label className="text-xs text-gray-600">Align
              <select value={el.align || 'left'} onChange={(e) => onChange({ align: e.target.value as any })} className={`${inputCls} mt-1 w-full`}>
                <option value="left">Left</option><option value="center">Center</option><option value="right">Right</option>
              </select>
            </label>
            <label className="text-xs text-gray-600">Font type
              <select value={el.font || 'sans'} onChange={(e) => onChange({ font: e.target.value as any })} className={`${inputCls} mt-1 w-full`}>
                <option value="sans">Sans (Arial)</option><option value="serif">Serif (Times)</option><option value="mono">Mono (Courier)</option>
              </select>
            </label>
            <label className="flex items-center gap-2 text-xs text-gray-600">Text color<input type="color" value={el.color || '#374151'} onChange={(e) => onChange({ color: e.target.value })} className="h-7 w-10 rounded border border-gray-300" /></label>
            <label className="flex items-center gap-2 text-xs text-gray-600"><input type="checkbox" checked={!!el.bold} onChange={(e) => onChange({ bold: e.target.checked })} /> Bold</label>
            <label className="flex items-center gap-2 text-xs text-gray-600"><input type="checkbox" checked={!!el.italic} onChange={(e) => onChange({ italic: e.target.checked })} /> Italic</label>
          </div>
        </div>
      )}
      {el.type === 'field' && el.label && (
        <div className="rounded-lg border border-gray-200 bg-gray-50/60 p-2">
          <div className="mb-1 flex items-center justify-between">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Title (&quot;{el.label}&quot;) style</p>
            {hasLabelStyle(el) && (
              <button type="button" className="text-[11px] text-blue-600 underline"
                onClick={() => onChange({ labelColor: undefined, labelSize: undefined, labelBold: undefined, labelItalic: undefined, labelFont: undefined })}>
                same as value
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs text-gray-600">Font size (pt)
              <input type="number" step={0.5} value={el.labelSize ?? (el.fontSize ?? 8)} onChange={(e) => onChange({ labelSize: Number(e.target.value) })} className={`${inputCls} mt-1 w-full`} />
            </label>
            <label className="text-xs text-gray-600">Font type
              <select value={el.labelFont ?? el.font ?? 'sans'} onChange={(e) => onChange({ labelFont: e.target.value as any })} className={`${inputCls} mt-1 w-full`}>
                <option value="sans">Sans (Arial)</option><option value="serif">Serif (Times)</option><option value="mono">Mono (Courier)</option>
              </select>
            </label>
            <label className="flex items-center gap-2 text-xs text-gray-600">Title color<input type="color" value={el.labelColor ?? el.color ?? '#374151'} onChange={(e) => onChange({ labelColor: e.target.value })} className="h-7 w-10 rounded border border-gray-300" /></label>
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-1.5 text-xs text-gray-600"><input type="checkbox" checked={el.labelBold ?? !!el.bold} onChange={(e) => onChange({ labelBold: e.target.checked })} /> Bold</label>
              <label className="flex items-center gap-1.5 text-xs text-gray-600"><input type="checkbox" checked={el.labelItalic ?? !!el.italic} onChange={(e) => onChange({ labelItalic: e.target.checked })} /> Italic</label>
            </div>
          </div>
        </div>
      )}

      {(el.type === 'box' || el.type === 'photo' || el.type === 'field' || el.type === 'text') && (
        <div className="grid grid-cols-2 gap-2">
          <label className="flex items-center gap-2 text-xs text-gray-600">Fill
            <input type="color" value={el.bg || '#ffffff'} onChange={(e) => onChange({ bg: e.target.value })} className="h-7 w-10 rounded border border-gray-300" />
            {el.bg && <button type="button" className="text-xs text-blue-600 underline" onClick={() => onChange({ bg: undefined })}>none</button>}
          </label>
          <label className="flex items-center gap-2 text-xs text-gray-600">Border
            <input type="color" value={el.border || '#d1d5db'} onChange={(e) => onChange({ border: e.target.value })} className="h-7 w-10 rounded border border-gray-300" />
            {el.border && <button type="button" className="text-xs text-blue-600 underline" onClick={() => onChange({ border: undefined })}>none</button>}
          </label>
        </div>
      )}
      {el.type === 'routine' && (
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs text-gray-600">Font size (pt){num('fontSize')}</label>
          <label className="flex items-center gap-2 text-xs text-gray-600">Text color<input type="color" value={el.color || '#1f2937'} onChange={(e) => onChange({ color: e.target.value })} className="h-7 w-10 rounded border border-gray-300" /></label>
          <label className="flex items-center gap-2 text-xs text-gray-600">Header color<input type="color" value={el.bg || '#1e3a5f'} onChange={(e) => onChange({ bg: e.target.value })} className="h-7 w-10 rounded border border-gray-300" /></label>
          <label className="flex items-center gap-2 text-xs text-gray-600">Grid lines<input type="color" value={el.border || '#9ca3af'} onChange={(e) => onChange({ border: e.target.value })} className="h-7 w-10 rounded border border-gray-300" /></label>
          <p className="col-span-2 text-[11px] text-gray-500">Shows each student&apos;s own exam dates. Make the box tall enough for the longest routine — rows that don&apos;t fit are cut off.</p>
        </div>
      )}
      {(el.type === 'field' || el.type === 'text' || el.type === 'box') && (
        <label className="text-xs text-gray-600">Corner radius (mm){num('radius')}</label>
      )}
      {el.type === 'line' && (
        <label className="flex items-center gap-2 text-xs text-gray-600">Color<input type="color" value={el.color || '#9ca3af'} onChange={(e) => onChange({ color: e.target.value })} className="h-7 w-10 rounded border border-gray-300" /></label>
      )}

      <div className="grid grid-cols-4 gap-2 border-t border-gray-100 pt-2">{/* position + size */}
        <label className="text-xs text-gray-600">X (mm){num('x')}</label>
        <label className="text-xs text-gray-600">Y (mm){num('y')}</label>
        <label className="text-xs text-gray-600">W (mm){num('w')}</label>
        <label className="text-xs text-gray-600">H (mm){num('h')}</label>
      </div>
    </div>
  )
}

