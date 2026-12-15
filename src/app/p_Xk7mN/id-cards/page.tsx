'use client'

import { useEffect, useMemo, useState } from 'react'
import { PanelLayout } from '@/components/layout'
import { Button, Card, CardContent } from '@/components/ui'
import { api } from '@/lib/api'
import { CreditCard, Download, Search, Loader2, Save } from 'lucide-react'
import { CardTemplate, CardAssets, Person, buildPrintDoc, niceDate } from '@/lib/idcard'
import { StudentFilters, filterStudents, EMPTY_STUDENT_FILTERS, StudentFilterState } from '@/components/students/StudentFilters'
// Session 36: the designer now lives in a shared component (the Admit Card page uses it too).
import { CardDesigner, ID_AUDIENCES as AUDIENCES, inputCls, loadAssets, qrFor } from '@/components/cards/CardDesigner'
import { DesignPicker } from '@/components/designs/DesignPicker'
import { usePickedDesign, type DesignDocType } from '@/lib/designLibrary'

type Audience = 'students' | 'teachers' | 'staff'
const Designer = () => <CardDesigner />

// ---------------- Print ----------------

function Printer() {
  const [type, setType] = useState<Audience>('students')
  // Session 59: a saved design picked for this print — used for everyone (personal designs are skipped).
  const design = usePickedDesign<CardTemplate>(`id_${type}` as DesignDocType)
  const [people, setPeople] = useState<Person[]>([])
  const [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [generating, setGenerating] = useState(false)
  const [search, setSearch] = useState('')
  const [sf, setSf] = useState<StudentFilterState>(EMPTY_STUDENT_FILTERS)

  // Fetch when the type changes. Resets happen in the type <select> handler (changeType) to avoid
  // synchronous setState inside the effect.
  useEffect(() => {
    let alive = true
    api.get(`/admin/id-cards?type=${type}`)
      .then((r: any) => { if (alive) { setPeople(r.data || []); setLoading(false) } })
      .catch(() => { if (alive) { setPeople([]); setLoading(false) } })
    return () => { alive = false }
  }, [type])

  const changeType = (t: Audience) => {
    setLoading(true); setSelected(new Set()); setSearch(''); setSf(EMPTY_STUDENT_FILTERS)
    setType(t)
  }

  const classes = useMemo(() => {
    const seen = new Map<string, string>()
    for (const p of people) { const v = String(p.class ?? '').trim(); if (v) seen.set(v, v) }
    return [...seen.values()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).map((c) => ({ value: c, label: c }))
  }, [people])

  const filtered = useMemo(() => (
    type === 'students'
      ? filterStudents(people, sf)
      : people.filter((p) => Object.values(p).some((v) => String(v).toLowerCase().includes(search.toLowerCase())))
  ), [type, people, sf, search])

  const allSelected = filtered.length > 0 && filtered.every((p) => selected.has(Number(p.id)))
  const toggle = (id: number) => setSelected((prev) => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n })
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(filtered.map((p) => Number(p.id))))

  const printSelected = async () => {
    if (selected.size === 0) return
    setGenerating(true)
    try {
      const chosen = people.filter((p) => selected.has(Number(p.id)))
      const [tplRes, assets] = await Promise.all([
        api.get(`/admin/card-templates?audience=${type}&ids=${chosen.map((p) => Number(p.id)).join(',')}`) as Promise<any>,
        loadAssets(),
      ])
      const tpl: CardTemplate = tplRes.data.template
      const personTemplates: Record<string, CardTemplate> = tplRes.data.person_templates || {}
      const qrMap: Record<string, string> = {}
      for (const p of chosen) qrMap[String(p.id)] = await qrFor(p)
      // Each person prints with their own saved design if they have one, else the general template.
      const picked = design.picked?.data
      const templateFor = (p: Person) => picked || personTemplates[String(p.id)] || tpl
      const doc = buildPrintDoc(`${type} ID Cards`, templateFor, chosen, type, assets, qrMap)
      const win = window.open('', '_blank')
      if (!win) { alert('Popup blocked. Please allow popups for this site.'); return }
      win.document.write(doc)
      win.document.close()
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Could not generate cards')
    } finally { setGenerating(false) }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label className="mb-1 block text-sm font-medium text-gray-700">Type</label>
          <select value={type} onChange={(e) => changeType(e.target.value as Audience)} className={inputCls}>
            {AUDIENCES.map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}
          </select>
        </div>
        <DesignPicker list={design.list} pickedId={design.pickedId} setPickedId={design.setPickedId}
          loaded={design.loaded} failed={design.failed} className="self-center"
          note="Everyone selected prints with this design (personal designs are not used)." />
        {type !== 'students' && (
          <div className="min-w-[220px] flex-1">
            <label className="mb-1 block text-sm font-medium text-gray-700">Search</label>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name, designation, mobile…" className={`${inputCls} w-full pl-9`} />
            </div>
          </div>
        )}
        <div className="ml-auto flex gap-2">
          <Button variant="outline" size="sm" onClick={toggleAll}>{allSelected ? 'Deselect all' : `Select all (${filtered.length})`}</Button>
          <Button size="sm" disabled={selected.size === 0 || generating} onClick={printSelected}>
            {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />} Print / PDF ({selected.size})
          </Button>
        </div>
      </div>

      {type === 'students' && !loading && (
        <StudentFilters students={people} value={sf} onChange={setSf} shown={filtered.length} classes={classes} reorderNote={false} />
      )}

      <div className="overflow-x-auto rounded-lg border border-gray-200">
        {loading ? <div className="p-8 text-center text-sm text-gray-500">Loading…</div>
          : filtered.length === 0 ? <div className="p-8 text-center text-sm text-gray-500">No records found</div>
          : (
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500">
                <tr>
                  <th className="w-10 px-3 py-2"><input type="checkbox" checked={allSelected} onChange={toggleAll} /></th>
                  <th className="px-3 py-2">Name</th>
                  <th className="px-3 py-2">{type === 'students' ? 'ID' : 'Designation'}</th>
                  <th className="px-3 py-2">{type === 'students' ? 'Class' : 'Mobile'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filtered.map((p) => (
                  <tr key={Number(p.id)} className={`cursor-pointer hover:bg-blue-50 ${selected.has(Number(p.id)) ? 'bg-blue-50' : ''}`} onClick={() => toggle(Number(p.id))}>
                    <td className="px-3 py-2"><input type="checkbox" checked={selected.has(Number(p.id))} onChange={() => toggle(Number(p.id))} onClick={(e) => e.stopPropagation()} /></td>
                    <td className="px-3 py-2 font-medium text-gray-900">{String(p.name)}</td>
                    <td className="px-3 py-2 text-gray-600">{String(p.student_id || p.designation || '-')}</td>
                    <td className="px-3 py-2 text-gray-600">{type === 'students' ? `${p.class || ''}${p.section ? `(${p.section})` : ''}` : String(p.mobile || '-')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
      </div>
    </div>
  )
}

// ---------------- Expiry ----------------

function Expiry() {
  const [audience, setAudience] = useState<Audience>('students')
  const [def, setDef] = useState('')
  const [people, setPeople] = useState<Person[]>([])
  const [loading, setLoading] = useState(true)
  const [sel, setSel] = useState<Set<number>>(new Set())
  const [date, setDate] = useState('')
  const [search, setSearch] = useState('')
  const [sf, setSf] = useState<StudentFilterState>(EMPTY_STUDENT_FILTERS)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let alive = true
    api.get(`/admin/card-expiry?audience=${audience}`).then((r: any) => { if (alive) setDef(r.data.default || '') }).catch(() => {})
    api.get(`/admin/id-cards?type=${audience}`)
      .then((r: any) => { if (alive) { setPeople(r.data || []); setLoading(false) } })
      .catch(() => { if (alive) { setPeople([]); setLoading(false) } })
    return () => { alive = false }
  }, [audience, reloadKey])

  const changeAudience = (a: Audience) => { setLoading(true); setSel(new Set()); setSearch(''); setSf(EMPTY_STUDENT_FILTERS); setMsg(null); setAudience(a) }

  const classes = useMemo(() => {
    const seen = new Map<string, string>()
    for (const p of people) { const v = String(p.class ?? '').trim(); if (v) seen.set(v, v) }
    return [...seen.values()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).map((c) => ({ value: c, label: c }))
  }, [people])

  const filtered = useMemo(() => (
    audience === 'students' ? filterStudents(people, sf)
      : people.filter((p) => Object.values(p).some((v) => String(v).toLowerCase().includes(search.toLowerCase())))
  ), [audience, people, sf, search])

  const allSel = filtered.length > 0 && filtered.every((p) => sel.has(Number(p.id)))
  const toggle = (id: number) => setSel((prev) => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n })

  const saveDefault = async () => {
    setBusy(true); setMsg(null)
    try {
      await api.put('/admin/card-expiry/default', { audience, expire_date: def || null })
      setMsg({ ok: true, text: def ? `Default expiry set to ${niceDate(def)} for all ${audience}.` : `Removed the default expiry for all ${audience}.` })
      setReloadKey((k) => k + 1)
    } catch (e: unknown) { setMsg({ ok: false, text: e instanceof Error ? e.message : 'Save failed' }) }
    finally { setBusy(false) }
  }
  const applyPeople = async (clear: boolean) => {
    if (!sel.size) return
    if (!clear && !date) { setMsg({ ok: false, text: 'Pick a date first.' }); return }
    setBusy(true); setMsg(null)
    try {
      const r: any = await api.put('/admin/card-expiry/people', { audience, ids: [...sel], expire_date: clear ? null : date })
      setMsg({ ok: true, text: r.message })
      setSel(new Set()); setReloadKey((k) => k + 1)
    } catch (e: unknown) { setMsg({ ok: false, text: e instanceof Error ? e.message : 'Save failed' }) }
    finally { setBusy(false) }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <select value={audience} onChange={(e) => changeAudience(e.target.value as Audience)} className={inputCls} aria-label="Card for">
          {AUDIENCES.map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}
        </select>
      </div>

      {msg && <p className={`rounded-lg px-3 py-2 text-sm ${msg.ok ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-700'}`}>{msg.text}</p>}

      <div className="rounded-lg border border-gray-200 p-4">
        <h4 className="mb-1 text-sm font-semibold text-gray-800">Expiry for all {audience}</h4>
        <p className="mb-3 text-xs text-gray-500">This &quot;valid till&quot; date applies to everyone, unless a person has their own date below.</p>
        <div className="flex flex-wrap items-center gap-2">
          <input type="date" value={def} onChange={(e) => setDef(e.target.value)} className={inputCls} aria-label="Default expiry date" />
          <Button size="sm" onClick={saveDefault} disabled={busy}>Save for all</Button>
          {def && <Button size="sm" variant="ghost" onClick={() => { setDef(''); }}>Clear</Button>}
        </div>
      </div>

      <div className="rounded-lg border border-gray-200 p-4">
        <h4 className="mb-1 text-sm font-semibold text-gray-800">Expiry for specific people</h4>
        <p className="mb-3 text-xs text-gray-500">Select one or more people, pick a date, and apply. Their date overrides the default. &quot;Remove&quot; puts them back on the default.</p>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} aria-label="Expiry date for selected" />
          <Button size="sm" onClick={() => applyPeople(false)} disabled={busy || !sel.size || !date}>Set for selected ({sel.size})</Button>
          <Button size="sm" variant="outline" onClick={() => applyPeople(true)} disabled={busy || !sel.size}>Remove expiry for selected</Button>
        </div>

        {audience === 'students' ? (
          !loading && <StudentFilters students={people} value={sf} onChange={setSf} shown={filtered.length} classes={classes} reorderNote={false} />
        ) : (
          <div className="relative mb-3 max-w-sm">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, designation…" className={`${inputCls} w-full pl-9`} />
          </div>
        )}

        <div className="max-h-[460px] overflow-auto rounded-lg border border-gray-200">
          {loading ? <div className="p-6 text-center text-sm text-gray-500">Loading…</div>
            : filtered.length === 0 ? <div className="p-6 text-center text-sm text-gray-500">No records</div>
            : (
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500">
                  <tr>
                    <th className="w-10 px-3 py-2"><input type="checkbox" checked={allSel} onChange={() => setSel(allSel ? new Set() : new Set(filtered.map((p) => Number(p.id))))} /></th>
                    <th className="px-3 py-2">Name</th>
                    <th className="px-3 py-2">{audience === 'students' ? 'ID' : 'Designation'}</th>
                    <th className="px-3 py-2">Valid till</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {filtered.map((p) => (
                    <tr key={Number(p.id)} className={`cursor-pointer hover:bg-blue-50 ${sel.has(Number(p.id)) ? 'bg-blue-50' : ''}`} onClick={() => toggle(Number(p.id))}>
                      <td className="px-3 py-2"><input type="checkbox" checked={sel.has(Number(p.id))} onChange={() => toggle(Number(p.id))} onClick={(e) => e.stopPropagation()} /></td>
                      <td className="px-3 py-2 font-medium text-gray-900">{String(p.name)}</td>
                      <td className="px-3 py-2 text-gray-600">{String(p.student_id || p.designation || '-')}</td>
                      <td className="px-3 py-2 text-gray-700">{p.expire_date ? niceDate(p.expire_date) : <span className="text-gray-400">No expiry</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
        </div>
      </div>
    </div>
  )
}

export default function IdCardsPage() {
  const [tab, setTab] = useState<'design' | 'print' | 'expiry'>('print')
  return (
    <PanelLayout role="admin" title="ID Cards">
      <div className="mx-auto max-w-6xl">
        <div className="mb-4 flex items-center gap-2">
          <CreditCard className="h-6 w-6 text-gray-700" />
          <h1 className="text-2xl font-bold text-gray-800">ID Cards</h1>
        </div>
        <div className="mb-4 flex gap-1 rounded-lg bg-gray-100 p-1 text-sm font-medium">
          <button onClick={() => setTab('print')} className={`rounded-md px-4 py-1.5 ${tab === 'print' ? 'bg-white shadow text-gray-900' : 'text-gray-600'}`}>Print cards</button>
          <button onClick={() => setTab('design')} className={`rounded-md px-4 py-1.5 ${tab === 'design' ? 'bg-white shadow text-gray-900' : 'text-gray-600'}`}>Design</button>
          <button onClick={() => setTab('expiry')} className={`rounded-md px-4 py-1.5 ${tab === 'expiry' ? 'bg-white shadow text-gray-900' : 'text-gray-600'}`}>Expiry date</button>
        </div>
        <Card>
          <CardContent className="p-5">
            {tab === 'print' ? <Printer /> : tab === 'design' ? <Designer /> : <Expiry />}
          </CardContent>
        </Card>
      </div>
    </PanelLayout>
  )
}
