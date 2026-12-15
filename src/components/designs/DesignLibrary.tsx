'use client'

// "Saved designs" box (Session 59), placed inside each designer. Save the design now in the editor
// under a name ("Exam design 1"), load a saved one back into the editor, overwrite it with the current
// design, rename or delete it. Saved designs are then picked on the print page (DesignPicker).

import { useState } from 'react'
import { Bookmark, Download, Pencil, Save, Trash2, Upload } from 'lucide-react'
import { Button } from '@/components/ui'
import {
  createDesign, deleteDesign, updateDesign, useDesignList, type DesignDocType, type SavedDesign,
} from '@/lib/designLibrary'

interface Props<T> {
  type: DesignDocType
  /** The design now in the editor (what "Save as" / "Overwrite" store). */
  current: () => T
  /** Put a saved design into the editor (it is not the default until the admin saves it). */
  onLoad: (data: T, name: string) => void
  /** e.g. "admit card" — used in the help text. */
  what: string
}

const inputCls = 'h-8 w-full rounded-lg border border-gray-300 bg-white px-2 text-sm focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-200'

export function DesignLibrary<T>({ type, current, onLoad, what }: Props<T>) {
  const { list, loaded, failed } = useDesignList<T>(type)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [renaming, setRenaming] = useState<{ id: number; name: string } | null>(null)

  const run = async (fn: () => Promise<string>) => {
    setBusy(true); setMsg(null)
    try { setMsg({ ok: true, text: await fn() }) }
    catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : 'Something went wrong' }) }
    finally { setBusy(false) }
  }

  const saveAs = () => run(async () => {
    const n = name.trim()
    if (!n) throw new Error('Type a name for the design first')
    await createDesign(type, n, current())
    setName('')
    return `Saved as "${n}". Pick it on the print page as the design to use.`
  })
  const overwrite = (d: SavedDesign<T>) => {
    if (!window.confirm(`Replace the saved design "${d.name}" with the design now in the editor?`)) return
    run(async () => { await updateDesign(type, d.id, { data: current() }); return `"${d.name}" updated.` })
  }
  const remove = (d: SavedDesign<T>) => {
    if (!window.confirm(`Delete the saved design "${d.name}"? This cannot be undone.`)) return
    run(async () => { await deleteDesign(type, d.id); return `"${d.name}" deleted.` })
  }
  const rename = () => {
    if (!renaming) return
    const r = renaming
    run(async () => { await updateDesign(type, r.id, { name: r.name }); setRenaming(null); return 'Renamed.' })
  }

  if (failed) return null

  return (
    <section className="rounded-lg border border-indigo-200 bg-indigo-50/50 p-3">
      <h4 className="mb-1 flex items-center gap-1.5 text-sm font-semibold text-indigo-900">
        <Bookmark className="h-4 w-4" /> Saved designs
      </h4>
      <p className="mb-2 text-xs text-gray-600">
        Keep as many {what} designs as you like, each with a name. When printing, choose which one to use from the
        <b> Design</b> list. <b>Load</b> puts a saved design into this editor so you can change it or make it the default.
      </p>

      <div className="mb-2 flex flex-wrap items-center gap-2">
        <input className={`${inputCls} max-w-xs flex-1`} placeholder='Name, e.g. "Exam design 1"' maxLength={80}
          value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); saveAs() } }} />
        <Button type="button" size="sm" variant="primary" onClick={saveAs} disabled={busy || !name.trim()}>
          <Save className="mr-1 h-4 w-4" /> Save current design as new
        </Button>
      </div>

      {!loaded ? <p className="text-xs text-gray-500">Loading…</p> : list.length === 0 ? (
        <p className="text-xs text-gray-500">No saved designs yet.</p>
      ) : (
        <ul className="divide-y divide-indigo-100 rounded-lg border border-indigo-100 bg-white">
          {list.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-2 px-2 py-1.5">
              {renaming?.id === d.id ? (
                <>
                  <input className={`${inputCls} max-w-xs flex-1`} autoFocus maxLength={80} value={renaming.name}
                    onChange={(e) => setRenaming({ id: d.id, name: e.target.value })}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); rename() } if (e.key === 'Escape') setRenaming(null) }} />
                  <Button type="button" size="sm" variant="primary" onClick={rename} disabled={busy || !renaming.name.trim()}>OK</Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setRenaming(null)}>Cancel</Button>
                </>
              ) : (
                <>
                  <span className="min-w-0 flex-1 truncate text-sm font-medium text-gray-800" title={d.name}>{d.name}</span>
                  <Button type="button" size="sm" variant="outline" disabled={busy} title="Put this design into the editor"
                    onClick={() => { onLoad(d.data, d.name); setMsg({ ok: true, text: `"${d.name}" loaded into the editor.` }) }}>
                    <Download className="mr-1 h-3.5 w-3.5" /> Load
                  </Button>
                  <Button type="button" size="sm" variant="ghost" disabled={busy} title="Replace it with the design now in the editor" onClick={() => overwrite(d)}>
                    <Upload className="mr-1 h-3.5 w-3.5" /> Overwrite
                  </Button>
                  <Button type="button" size="sm" variant="ghost" disabled={busy} title="Rename" onClick={() => setRenaming({ id: d.id, name: d.name })}>
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                  <Button type="button" size="sm" variant="ghost" disabled={busy} title="Delete" onClick={() => remove(d)} className="text-red-600">
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {msg && <p className={`mt-2 text-xs ${msg.ok ? 'text-green-700' : 'text-red-600'}`}>{msg.text}</p>}
    </section>
  )
}
