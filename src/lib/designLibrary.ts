'use client'

// Design library (Session 59): any number of NAMED designs per document type, kept on the server
// (/api/admin/design-library). The admin saves the current design under a name in each designer and
// picks one on the print page for a particular print (e.g. "Exam design 1" for any exam's admit cards).
// The picked design is remembered in this browser per document type. "Default" = the normal saved design.

import { useCallback, useEffect, useState } from 'react'
import { api } from '@/lib/api'

export type DesignDocType = 'admit' | 'id_students' | 'id_teachers' | 'id_staff' | 'transcript' | 'summary'

export interface SavedDesign<T = unknown> {
  id: number
  doc_type: DesignDocType
  name: string
  data: T
  updated_at: string
}

const EVT = 'design-library-changed'
const EMPTY: never[] = []

function notify(type: DesignDocType) {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(EVT, { detail: type }))
}

export async function listDesigns<T = unknown>(type: DesignDocType): Promise<SavedDesign<T>[]> {
  const r = await api.get<{ data?: SavedDesign<T>[] }>(`/admin/design-library?type=${type}`)
  return Array.isArray(r.data) ? r.data : []
}

export async function createDesign(type: DesignDocType, name: string, data: unknown): Promise<SavedDesign> {
  const r = await api.post<{ data: SavedDesign }>('/admin/design-library', { type, name, data })
  notify(type)
  return r.data
}

export async function updateDesign(type: DesignDocType, id: number, patch: { name?: string; data?: unknown }): Promise<SavedDesign> {
  const r = await api.put<{ data: SavedDesign }>(`/admin/design-library/${id}`, patch)
  notify(type)
  return r.data
}

export async function deleteDesign(type: DesignDocType, id: number): Promise<void> {
  await api.delete(`/admin/design-library/${id}`)
  notify(type)
}

/** The saved designs of one type; refreshes whenever any component changes the library. */
export function useDesignList<T = unknown>(type: DesignDocType | null): {
  list: SavedDesign<T>[]
  loaded: boolean
  failed: boolean
  reload: () => void
} {
  // Results are kept with the type they belong to, so a type change shows "not loaded" without a reset.
  const [res, setRes] = useState<{ type: DesignDocType; v: number; list: SavedDesign<T>[]; failed: boolean } | null>(null)
  const [v, setV] = useState(0)
  const reload = useCallback(() => setV((x) => x + 1), [])
  useEffect(() => {
    const on = (e: Event) => { if ((e as CustomEvent).detail === type) reload() }
    window.addEventListener(EVT, on)
    return () => window.removeEventListener(EVT, on)
  }, [type, reload])
  useEffect(() => {
    if (!type) return
    let alive = true
    listDesigns<T>(type)
      .then((l) => { if (alive) setRes({ type, v, list: l, failed: false }) })
      .catch(() => { if (alive) setRes({ type, v, list: [], failed: true }) })
    return () => { alive = false }
  }, [type, v])
  const mine = res && res.type === type ? res : null
  const list = mine?.list ?? EMPTY
  const loaded = !!mine
  const failed = !!mine?.failed
  return { list, loaded, failed, reload }
}

const pickKey = (type: DesignDocType) => `design_pick_${type}`
function readPick(type: DesignDocType): number {
  if (typeof window === 'undefined') return 0
  try { return Number(localStorage.getItem(pickKey(type)) || 0) || 0 } catch { return 0 }
}

/**
 * The design picked for printing this document type ("" = Default design). Remembered in this
 * browser. Returns the picked design (null = default), the picked id, a setter and the list.
 */
export function usePickedDesign<T = unknown>(type: DesignDocType | null) {
  const { list, loaded, failed } = useDesignList<T>(type)
  // Picks made in this page; otherwise the one remembered in this browser.
  const [picks, setPicks] = useState<Partial<Record<DesignDocType, number>>>({})
  const pickedId = !type ? 0 : picks[type] ?? readPick(type)
  const setPickedId = useCallback((id: number) => {
    if (!type) return
    setPicks((p) => ({ ...p, [type]: id }))
    try {
      if (id) localStorage.setItem(pickKey(type), String(id))
      else localStorage.removeItem(pickKey(type))
    } catch { /* storage blocked */ }
  }, [type])
  // A picked design that was deleted falls back to the default.
  const picked = pickedId ? list.find((d) => d.id === pickedId) ?? null : null
  return { picked, pickedId: picked ? pickedId : 0, setPickedId, list, loaded, failed }
}
