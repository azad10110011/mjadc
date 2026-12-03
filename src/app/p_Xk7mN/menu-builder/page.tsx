'use client'

// Admin › Menu Builder (Session 28). Arrange the sidebar menu of ANY panel:
//  - drag an item onto the top / bottom edge of another to place it before / after it,
//    or onto its middle to put it UNDER that item (sub-menu). Arrow buttons do the same on phones.
//  - add a page (from any panel), an outside link or a group heading; rename, change icon, hide, delete.
//  - Save stores the layout in site_settings "panel_menu_<role>"; Reset goes back to the built-in menu.
// Menus have two levels (item › sub-items). The menu only decides what is SHOWN — a page from another panel
// still appears only for users allowed to open it (role or User Permissions).

import { useEffect, useMemo, useState } from 'react'
import {
  ArrowDown, ArrowUp, ChevronDown, ExternalLink, Eye, EyeOff, GripVertical, IndentDecrease, IndentIncrease, Pencil,
  Plus, RotateCcw, Save, Search, Trash2,
} from 'lucide-react'
import { PanelLayout, panelNav, ROLE_LABELS, type PanelRole } from '@/components/layout/PanelLayout'
import { Button, Card, CardContent } from '@/components/ui'
import { api } from '@/lib/api'
import {
  buildNav, canDrop, cloneTree as clone, defaultHrefs, defaultsToNodes, detachNode as detach, hrefKey, iconEl, isExternal,
  loadMenuConfig, locateNode as locate, MENU_ICONS, menuKey, moveNode as move, newId, PINNED, setCachedMenuConfig, treeHrefs,
  type DropPos as Pos, type MenuConfig, type MenuNode,
} from '@/lib/panelMenu'

const ROLES: PanelRole[] = ['admin', 'student', 'teacher', 'staff', 'exam_controller', 'principal', 'administration']

// ------------------------------------------------------------------ page

interface PageOption { href: string; label: string; panel: PanelRole }

export default function MenuBuilderPage() {
  const [role, setRole] = useState<PanelRole>('admin')
  const [items, setItems] = useState<MenuNode[]>([])
  const [removed, setRemoved] = useState<string[]>([])
  const [custom, setCustom] = useState(false)
  const [loading, setLoading] = useState(true)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [drag, setDrag] = useState<string | null>(null)
  const [over, setOver] = useState<{ id: string; pos: Pos } | null>(null)
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const [editing, setEditing] = useState<{ mode: 'add' } | { mode: 'edit'; id: string } | null>(null)

  const defaults = panelNav[role]
  const pinned = useMemo(() => new Set((PINNED[role] || []).map(hrefKey)), [role])
  const builtIn = useMemo(() => defaultHrefs(defaults), [defaults])

  // load the saved layout (or the built-in one) whenever the panel changes
  useEffect(() => {
    let alive = true
    loadMenuConfig(role).then((cfg) => {
      if (!alive) return
      // a saved layout + built-in items added since (so admin sees everything that will show)
      const base = cfg ? clone(cfg.items) : defaultsToNodes(panelNav[role])
      if (cfg) {
        const present = treeHrefs(base)
        const gone = new Set(cfg.removed.map(hrefKey))
        for (const n of defaultsToNodes(panelNav[role])) {
          const fresh = (h?: string) => !!h && !present.has(hrefKey(h)) && !gone.has(hrefKey(h))
          if (n.href) { if (fresh(n.href)) base.push(n); continue }
          const kids = (n.children || []).filter((c) => fresh(c.href))
          if (kids.length) base.push({ ...n, children: kids })
        }
      }
      setItems(base)
      setRemoved(cfg?.removed || [])
      setCustom(!!cfg)
      setDirty(false)
      setLoading(false)
    })
    return () => { alive = false }
  }, [role])

  const change = (next: MenuNode[]) => { setItems(next); setDirty(true); setMsg(null) }

  const switchPanel = (r: PanelRole) => {
    if (r === role) return
    if (dirty && !confirm('You have unsaved changes for this panel. Discard them?')) return
    setLoading(true)
    setEditing(null)
    setRole(r)
  }

  // ---- row actions
  const moveBy = (id: string, delta: -1 | 1) => {
    const l = locate(items, id)
    if (!l) return
    const list = l.parent ? l.parent.children! : items
    const j = l.index + delta
    if (j < 0 || j >= list.length) return
    change(move(items, id, list[j].id, delta < 0 ? 'before' : 'after'))
  }
  const indent = (id: string) => { // under the item above it
    const l = locate(items, id)
    if (!l || l.parent || l.index === 0) return
    change(move(items, id, items[l.index - 1].id, 'inside'))
  }
  const outdent = (id: string) => { // out of its parent, just below it
    const l = locate(items, id)
    if (!l?.parent) return
    const [rest, node] = detach(items, id)
    const p = locate(rest, l.parent.id)
    if (!node || !p) return
    rest.splice(p.index + 1, 0, node)
    change(rest)
  }
  const toggleHidden = (id: string) => {
    const out = clone(items)
    const l = locate(out, id)
    if (!l) return
    l.node.hidden = !l.node.hidden || undefined
    change(out)
  }
  const remove = (id: string) => {
    const l = locate(items, id)
    if (!l) return
    const kids = l.node.children?.length || 0
    if (!confirm(kids ? `Delete "${l.node.label}" and its ${kids} sub-item(s)?` : `Delete "${l.node.label}" from this menu?`)) return
    const [rest] = detach(items, id)
    // built-in pages deleted on purpose must not come back automatically
    const gone = [l.node, ...(l.node.children || [])].map((n) => n.href).filter((h): h is string => !!h && builtIn.has(hrefKey(h)))
    setRemoved((prev) => Array.from(new Set([...prev, ...gone])))
    change(rest)
  }

  const isLocked = (n: MenuNode) => !!n.href && pinned.has(hrefKey(n.href))

  // ---- drag and drop
  const posFromEvent = (e: React.DragEvent, el: HTMLElement): Pos => {
    const r = el.getBoundingClientRect()
    const y = (e.clientY - r.top) / r.height
    return y < 0.3 ? 'before' : y > 0.7 ? 'after' : 'inside'
  }
  const onDragOver = (e: React.DragEvent<HTMLDivElement>, targetId: string) => {
    if (!drag) return
    let pos = posFromEvent(e, e.currentTarget)
    // middle of a row that can't take children → treat as before/after
    if (pos === 'inside' && !canDrop(items, drag, targetId, 'inside')) {
      const r = e.currentTarget.getBoundingClientRect()
      pos = e.clientY - r.top < r.height / 2 ? 'before' : 'after'
    }
    if (!canDrop(items, drag, targetId, pos)) { setOver(null); return }
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    if (over?.id !== targetId || over.pos !== pos) setOver({ id: targetId, pos })
  }
  const onDrop = (e: React.DragEvent, targetId: string) => {
    e.preventDefault()
    if (drag && over && over.id === targetId) {
      change(move(items, drag, targetId, over.pos))
      if (over.pos === 'inside') setCollapsed((c) => ({ ...c, [targetId]: false }))
    }
    setDrag(null)
    setOver(null)
  }

  // ---- save / reset
  const save = async () => {
    setSaving(true)
    try {
      const cfg: MenuConfig = { version: 1, items, removed }
      await api.put(`/admin/settings/${menuKey(role)}`, { setting_value: JSON.stringify(cfg) })
      setCachedMenuConfig(role, cfg)
      setCustom(true)
      setDirty(false)
      setMsg({ ok: true, text: `${ROLE_LABELS[role]} menu saved. Users see it the next time they open a page.` })
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : 'Could not save' }) }
    finally { setSaving(false) }
  }
  const reset = async () => {
    if (!confirm(`Reset the ${ROLE_LABELS[role]} menu to the built-in default? Your custom layout for this panel is removed.`)) return
    setSaving(true)
    try {
      await api.put(`/admin/settings/${menuKey(role)}`, { setting_value: '' })
      setCachedMenuConfig(role, null)
      setItems(defaultsToNodes(panelNav[role]))
      setRemoved([])
      setCustom(false)
      setDirty(false)
      setMsg({ ok: true, text: `${ROLE_LABELS[role]} menu reset to default.` })
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : 'Could not reset' }) }
    finally { setSaving(false) }
  }

  // ---- add / edit
  const allPages = useMemo<PageOption[]>(() => {
    const out: PageOption[] = []
    const seen = new Set<string>()
    for (const r of ROLES) for (const it of panelNav[r]) {
      for (const p of [it.href ? { href: it.href, label: it.label } : null, ...(it.children || [])]) {
        if (!p || seen.has(hrefKey(p.href))) continue
        seen.add(hrefKey(p.href))
        out.push({ href: p.href, label: p.label, panel: r })
      }
    }
    if (!seen.has('/change-password')) out.push({ href: '/change-password', label: 'Change Password', panel: 'student' })
    return out
  }, [])

  const saveNode = (data: NodeForm) => {
    if (editing?.mode === 'edit') {
      const out = clone(items)
      const l = locate(out, editing.id)
      if (!l) return
      Object.assign(l.node, { label: data.label, href: data.href || undefined, icon: data.icon || undefined, appOnly: data.appOnly || undefined })
      if (!l.node.href && l.parent) { alert('A sub-item must link to a page.'); return }
      change(out)
    } else {
      const node: MenuNode = { id: newId(), label: data.label, href: data.href || undefined, icon: data.icon || undefined, appOnly: data.appOnly || undefined }
      const out = clone(items)
      const parent = data.parentId ? locate(out, data.parentId)?.node : null
      if (parent) { parent.children = [...(parent.children || []), node]; setCollapsed((c) => ({ ...c, [parent.id]: false })) }
      else out.push(node)
      if (node.href) setRemoved((prev) => prev.filter((h) => hrefKey(h) !== hrefKey(node.href!)))
      change(out)
    }
    setEditing(null)
  }

  const preview = useMemo(() => buildNav(defaults, { version: 1, items, removed }, role), [defaults, items, removed, role])
  const inMenu = useMemo(() => treeHrefs(items), [items])

  // ---- rendering
  const row = (n: MenuNode, parent: MenuNode | null, index: number, siblings: MenuNode[]) => {
    const isOver = over?.id === n.id
    const locked = isLocked(n)
    const kids = n.children || []
    const btn = 'rounded p-1.5 text-gray-500 hover:bg-gray-100 hover:text-gray-800 disabled:cursor-not-allowed disabled:opacity-30'
    return (
      <div key={n.id}>
        <div
          draggable
          onDragStart={(e) => { setDrag(n.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', n.id) }}
          onDragEnd={() => { setDrag(null); setOver(null) }}
          onDragOver={(e) => onDragOver(e, n.id)}
          onDragLeave={() => { if (over?.id === n.id) setOver(null) }}
          onDrop={(e) => onDrop(e, n.id)}
          className={[
            'group relative flex items-center gap-2 rounded-lg border bg-white px-2 py-2 transition-colors',
            parent ? 'ml-8' : '',
            drag === n.id ? 'opacity-40' : '',
            n.hidden ? 'border-dashed border-gray-300 bg-gray-50' : 'border-gray-200',
            isOver && over?.pos === 'inside' ? 'ring-2 ring-blue-500 bg-blue-50' : '',
          ].join(' ')}
        >
          {isOver && over?.pos === 'before' && <span className="pointer-events-none absolute -top-[3px] left-0 right-0 h-[3px] rounded bg-blue-600" />}
          {isOver && over?.pos === 'after' && <span className="pointer-events-none absolute -bottom-[3px] left-0 right-0 h-[3px] rounded bg-blue-600" />}
          <GripVertical className="h-4 w-4 shrink-0 cursor-grab text-gray-400 active:cursor-grabbing" aria-hidden />
          {!parent && kids.length > 0 ? (
            <button type="button" onClick={() => setCollapsed((c) => ({ ...c, [n.id]: !c[n.id] }))} aria-label={collapsed[n.id] ? 'Expand' : 'Collapse'} className="rounded p-0.5 text-gray-500 hover:bg-gray-100">
              <ChevronDown className={`h-4 w-4 transition-transform ${collapsed[n.id] ? '-rotate-90' : ''}`} />
            </button>
          ) : <span className="w-5 shrink-0" />}
          {!parent && <span className="shrink-0 text-gray-600">{iconEl(n.icon) ?? <span className="block h-4 w-4 rounded bg-gray-200" />}</span>}
          <div className="min-w-0 flex-1">
            <p className={`truncate text-sm font-medium ${n.hidden ? 'text-gray-400 line-through' : 'text-gray-900'}`}>
              {n.label}
              {!n.href && <span className="ml-2 rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-gray-500">Group</span>}
              {n.appOnly && <span className="ml-2 rounded bg-purple-50 px-1.5 py-0.5 text-[10px] font-semibold text-purple-700">App only</span>}
              {n.href && !builtIn.has(hrefKey(n.href)) && <span className="ml-2 rounded bg-green-50 px-1.5 py-0.5 text-[10px] font-semibold text-green-700">Added</span>}
              {locked && <span className="ml-2 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700">Always shown</span>}
            </p>
            {n.href && <p className="flex items-center gap-1 truncate text-[11px] text-gray-400">{isExternal(n.href) && <ExternalLink className="h-3 w-3" />}{n.href}</p>}
          </div>
          <div className="flex shrink-0 items-center">
            <button type="button" className={btn} title="Move up" onClick={() => moveBy(n.id, -1)} disabled={index === 0}><ArrowUp className="h-4 w-4" /></button>
            <button type="button" className={btn} title="Move down" onClick={() => moveBy(n.id, 1)} disabled={index === siblings.length - 1}><ArrowDown className="h-4 w-4" /></button>
            {parent
              ? <button type="button" className={btn} title="Move out of this sub-menu" onClick={() => outdent(n.id)}><IndentDecrease className="h-4 w-4" /></button>
              : <button type="button" className={btn} title="Put under the item above" onClick={() => indent(n.id)} disabled={index === 0 || kids.length > 0 || !n.href}><IndentIncrease className="h-4 w-4" /></button>}
            <button type="button" className={btn} title="Edit" onClick={() => setEditing({ mode: 'edit', id: n.id })}><Pencil className="h-4 w-4" /></button>
            <button type="button" className={btn} title={n.hidden ? 'Show' : 'Hide'} onClick={() => toggleHidden(n.id)} disabled={locked}>{n.hidden ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button>
            <button type="button" className={`${btn} hover:!text-red-600`} title="Delete" onClick={() => remove(n.id)} disabled={locked}><Trash2 className="h-4 w-4" /></button>
          </div>
        </div>
        {!parent && kids.length > 0 && !collapsed[n.id] && (
          <div className="mt-1.5 space-y-1.5">{kids.map((c, j) => row(c, n, j, kids))}</div>
        )}
      </div>
    )
  }

  const editNode = editing?.mode === 'edit' ? locate(items, editing.id) : null

  return (
    <PanelLayout role="admin" title="Menu Builder">
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2">
          {ROLES.map((r) => (
            <button key={r} type="button" onClick={() => switchPanel(r)}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium ${role === r ? 'bg-blue-600 text-white' : 'bg-white text-gray-700 ring-1 ring-gray-200 hover:bg-gray-50'}`}>
              {ROLE_LABELS[r]}
            </button>
          ))}
        </div>

        <p className="rounded-lg bg-blue-50 px-4 py-3 text-sm text-blue-900">
          Drag an item by its handle: drop on the <b>top or bottom edge</b> of another item to place it before/after,
          or on its <b>middle</b> to put it <b>under</b> that item as a sub-menu. On a phone use the arrow and indent buttons.
          Adding a page from another panel does not give access by itself — it shows only for users allowed to open that page
          (their role, or <b>Users › User Permissions</b>).
        </p>
        {msg && <p role="status" className={`rounded-lg px-3 py-2 text-sm ${msg.ok ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-700'}`}>{msg.text}</p>}

        <div className="grid gap-4 lg:grid-cols-[1fr_280px]">
          <Card>
            <CardContent className="space-y-3 pt-6">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="mr-auto font-semibold text-gray-900">
                  {ROLE_LABELS[role]} panel menu
                  <span className={`ml-2 rounded px-2 py-0.5 text-xs font-medium ${custom ? 'bg-green-50 text-green-700' : 'bg-gray-100 text-gray-600'}`}>
                    {custom ? 'Custom layout' : 'Default layout'}
                  </span>
                  {dirty && <span className="ml-2 rounded bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">Unsaved changes</span>}
                </h3>
                <Button variant="outline" size="sm" onClick={() => setEditing({ mode: 'add' })}><Plus className="mr-1 h-4 w-4" /> Add menu</Button>
                <Button variant="outline" size="sm" onClick={() => void reset()} disabled={saving || (!custom && !dirty)}><RotateCcw className="mr-1 h-4 w-4" /> Reset to default</Button>
                <Button size="sm" onClick={() => void save()} disabled={saving || !dirty}><Save className="mr-1 h-4 w-4" /> {saving ? 'Saving…' : 'Save'}</Button>
              </div>
              {loading ? <p className="py-8 text-center text-sm text-gray-500">Loading…</p> : (
                <div className="space-y-1.5" onDragOver={(e) => { if (drag) e.preventDefault() }}>
                  {items.map((n, i) => row(n, null, i, items))}
                  {items.length === 0 && <p className="py-8 text-center text-sm text-gray-500">This menu is empty. Use “Add menu”.</p>}
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="h-fit lg:sticky lg:top-20">
            <CardContent className="pt-6">
              <h3 className="mb-2 text-sm font-semibold text-gray-900">Preview</h3>
              <p className="mb-3 text-xs text-gray-500">How the {ROLE_LABELS[role]} sidebar will look (before access rules hide pages a user can&apos;t open).</p>
              <nav className="space-y-0.5">
                {preview.map((it, i) => (
                  <div key={i}>
                    <p className="flex items-center gap-2 rounded px-2 py-1.5 text-sm font-medium text-gray-700">
                      {it.icon}<span className="truncate">{it.label}</span>
                      {it.children && <ChevronDown className="ml-auto h-3.5 w-3.5 text-gray-400" />}
                    </p>
                    {it.children && (
                      <div className="ml-5 border-l border-gray-200 pl-2">
                        {it.children.map((c, j) => <p key={j} className="truncate px-2 py-1 text-xs text-gray-600">{c.label}</p>)}
                      </div>
                    )}
                  </div>
                ))}
              </nav>
            </CardContent>
          </Card>
        </div>
      </div>

      {editing && (
        <NodeDialog
          mode={editing.mode}
          initial={editNode ? { label: editNode.node.label, href: editNode.node.href || '', icon: editNode.node.icon || '', appOnly: !!editNode.node.appOnly, parentId: editNode.parent?.id || '' } : null}
          isChild={!!editNode?.parent}
          groups={items.filter((n) => !n.hidden).map((n) => ({ id: n.id, label: n.label }))}
          pages={allPages}
          inMenu={inMenu}
          onCancel={() => setEditing(null)}
          onSave={saveNode}
        />
      )}
    </PanelLayout>
  )
}

// ------------------------------------------------------------------ add / edit dialog

interface NodeForm { label: string; href: string; icon: string; appOnly: boolean; parentId: string }

function NodeDialog({ mode, initial, isChild, groups, pages, inMenu, onCancel, onSave }: {
  mode: 'add' | 'edit'
  initial: NodeForm | null
  isChild: boolean
  groups: { id: string; label: string }[]
  pages: PageOption[]
  inMenu: Set<string>
  onCancel: () => void
  onSave: (f: NodeForm) => void
}) {
  const [kind, setKind] = useState<'page' | 'link' | 'group'>(initial ? (initial.href ? (isExternal(initial.href) ? 'link' : 'page') : 'group') : 'page')
  const [f, setF] = useState<NodeForm>(initial || { label: '', href: '', icon: 'Link2', appOnly: false, parentId: '' })
  const [q, setQ] = useState('')
  const [err, setErr] = useState('')
  const underParent = mode === 'add' ? !!f.parentId : isChild

  const shown = pages.filter((p) => {
    const s = q.trim().toLowerCase()
    return !s || p.label.toLowerCase().includes(s) || p.href.toLowerCase().includes(s) || ROLE_LABELS[p.panel].toLowerCase().includes(s)
  })

  const submit = () => {
    const label = f.label.trim()
    const href = f.href.trim()
    if (!label) { setErr('Enter a menu name.'); return }
    if (kind !== 'group') {
      if (!href) { setErr(kind === 'page' ? 'Choose a page.' : 'Enter the link address.'); return }
      if (kind === 'link' && !/^(https?:\/\/|\/)/i.test(href)) { setErr('A link must start with https:// (or / for a page on this site).'); return }
    }
    if (kind === 'group' && underParent) { setErr('A group heading can only be a top-level menu.'); return }
    onSave({ ...f, label, href: kind === 'group' ? '' : href })
  }

  const input = 'h-10 w-full rounded-lg border border-gray-300 px-3 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500'
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4" onClick={onCancel}>
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={mode === 'add' ? 'Add menu' : 'Edit menu'}>
        <h3 className="mb-4 text-lg font-semibold text-gray-900">{mode === 'add' ? 'Add menu' : 'Edit menu'}</h3>

        <div className="mb-4 grid grid-cols-3 gap-1 rounded-lg bg-gray-100 p-1">
          {([['page', 'Page'], ['link', 'Custom link'], ['group', 'Group heading']] as const).map(([k, l]) => (
            <button key={k} type="button" onClick={() => { setKind(k); setErr('') }}
              className={`rounded-md px-2 py-1.5 text-sm font-medium ${kind === k ? 'bg-white text-blue-700 shadow-sm' : 'text-gray-600'}`}>{l}</button>
          ))}
        </div>

        <div className="space-y-3">
          {kind === 'page' && (
            <div>
              <label className="mb-1 block text-sm font-medium text-gray-700">Page</label>
              <div className="relative mb-2">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search pages of every panel…" className={`${input} pl-9`} />
              </div>
              <ul className="max-h-56 divide-y divide-gray-100 overflow-y-auto rounded-lg border border-gray-200">
                {shown.map((p) => {
                  const sel = hrefKey(f.href) === hrefKey(p.href)
                  return (
                    <li key={p.href}>
                      <button type="button" onClick={() => setF((x) => ({ ...x, href: p.href, label: x.label && x.href ? x.label : p.label }))}
                        className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm ${sel ? 'bg-blue-50' : 'hover:bg-gray-50'}`}>
                        <span className="min-w-0">
                          <span className="block truncate font-medium text-gray-900">{p.label}</span>
                          <span className="block truncate text-[11px] text-gray-400">{ROLE_LABELS[p.panel]} · {p.href}</span>
                        </span>
                        {inMenu.has(hrefKey(p.href)) && <span className="shrink-0 rounded bg-gray-100 px-1.5 py-0.5 text-[10px] text-gray-500">in menu</span>}
                      </button>
                    </li>
                  )
                })}
                {shown.length === 0 && <li className="px-3 py-4 text-center text-sm text-gray-500">No page matches.</li>}
              </ul>
            </div>
          )}
          {kind === 'link' && (
            <div>
              <label className="mb-1 block text-sm font-medium text-gray-700">Link address</label>
              <input value={f.href} onChange={(e) => setF({ ...f, href: e.target.value })} placeholder="https://example.com  or  /notices" className={input} />
              <p className="mt-1 text-xs text-gray-500">Outside links (https://…) open in a new tab.</p>
            </div>
          )}

          <div>
            <label className="mb-1 block text-sm font-medium text-gray-700">Menu name</label>
            <input value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} maxLength={60} placeholder="Shown in the sidebar" className={input} />
          </div>

          {mode === 'add' && kind !== 'group' && (
            <div>
              <label className="mb-1 block text-sm font-medium text-gray-700">Place</label>
              <select value={f.parentId} onChange={(e) => setF({ ...f, parentId: e.target.value })} className={input}>
                <option value="">Top level (end of the menu)</option>
                {groups.map((g) => <option key={g.id} value={g.id}>Under: {g.label}</option>)}
              </select>
            </div>
          )}

          {!underParent && (
            <div>
              <label className="mb-1 block text-sm font-medium text-gray-700">Icon</label>
              <div className="grid grid-cols-8 gap-1 rounded-lg border border-gray-200 p-2">
                {Object.keys(MENU_ICONS).map((name) => (
                  <button key={name} type="button" title={name} onClick={() => setF({ ...f, icon: name })}
                    className={`flex h-9 items-center justify-center rounded-md ${f.icon === name ? 'bg-blue-600 text-white' : 'text-gray-600 hover:bg-gray-100'}`}>
                    {iconEl(name)}
                  </button>
                ))}
              </div>
            </div>
          )}

          {kind !== 'group' && (
            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input type="checkbox" checked={f.appOnly} onChange={(e) => setF({ ...f, appOnly: e.target.checked })} className="h-4 w-4" />
              Show only in the mobile app
            </label>
          )}
          {err && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={onCancel}>Cancel</Button>
          <Button onClick={submit}>{mode === 'add' ? 'Add' : 'Apply'}</Button>
        </div>
        <p className="mt-2 text-right text-[11px] text-gray-400">Changes apply to the menu after you press <b>Save</b>.</p>
      </div>
    </div>
  )
}
