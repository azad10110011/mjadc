'use client'

// "Design:" drop-down on a print page (Session 59): Default design, or any saved design of that type.
// Hidden when there are no saved designs (or the user may not read them).

import { Bookmark } from 'lucide-react'
import type { SavedDesign } from '@/lib/designLibrary'

interface Props {
  list: SavedDesign[]
  pickedId: number
  setPickedId: (id: number) => void
  loaded: boolean
  failed: boolean
  className?: string
  /** Shown under the list when a saved design is picked. */
  note?: string
}

export function DesignPicker({ list, pickedId, setPickedId, loaded, failed, className = '', note }: Props) {
  if (!loaded || failed || list.length === 0) return null
  return (
    <div className={className}>
      <label className="flex flex-wrap items-center gap-2 text-sm text-gray-700">
        <Bookmark className="h-4 w-4 text-indigo-600" />
        <span className="font-medium">Design:</span>
        <select value={pickedId} onChange={(e) => setPickedId(Number(e.target.value))}
          className={`h-9 rounded-lg border px-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-200 ${pickedId ? 'border-indigo-400 bg-indigo-50 font-medium text-indigo-900' : 'border-gray-300 bg-white'}`}>
          <option value={0}>Default design</option>
          {list.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
      </label>
      {pickedId > 0 && note && <p className="mt-1 text-xs text-indigo-700">{note}</p>}
    </div>
  )
}
