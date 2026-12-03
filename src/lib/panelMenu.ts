// Admin-customised sidebar menus (Session 28).
//
// The built-in menus (panelNav in PanelLayout) are the DEFAULT layout of each panel. Admin › Menu Builder can
// save a custom layout per panel in site_settings "panel_menu_<role>":
//     { version: 1, items: MenuNode[], removed: string[] }
//  - items   : the menu tree, max 2 levels (top items, and children under a top item)
//  - removed : hrefs of built-in items admin deleted (so they are not added back automatically)
// Built-in items that are neither in `items` nor `removed` (e.g. pages added in a later update) are appended
// at the end, so a saved layout never hides new features. An empty / missing setting = the default menu.
// The menu only decides what is SHOWN: who may open a page is still decided by roles + User Permissions.

import { createElement, type ReactNode } from 'react'
import {
  Award, Bell, BookMarked, BookOpen, Calendar, Camera, CheckSquare, ClipboardList, CreditCard, DollarSign, Download,
  FileText, Folder, FolderOpen, Globe, GraduationCap, Heart, History, Home, Image, Info, KeyRound, Landmark, LayoutDashboard,
  Link2, ListPlus, MapPin, Megaphone, MessageCircle, MessagesSquare, Phone, Receipt, Settings, ShieldCheck, Smartphone,
  Star, Type, Upload, UserCheck, UserCog, UserPlus, Users, Video, type LucideIcon,
} from 'lucide-react'
import type { NavItem, PanelRole, SubNavItem } from '@/components/layout/PanelLayout'
import { api } from '@/lib/api'

export interface MenuNode {
  id: string
  label: string
  /** page path ("/p_…/x") or full URL; a top item without href is a plain group heading */
  href?: string
  /** icon name from MENU_ICONS (top-level items only) */
  icon?: string
  appOnly?: boolean
  hidden?: boolean
  children?: MenuNode[]
}

export interface MenuConfig {
  version: 1
  items: MenuNode[]
  removed: string[]
}

export const MENU_ICONS: Record<string, LucideIcon> = {
  LayoutDashboard, Bell, FileText, GraduationCap, Landmark, ListPlus, BookOpen, ClipboardList, History, Calendar, Users,
  UserCheck, Award, Download, Image, UserCog, DollarSign, Receipt, MapPin, Type, Settings, ShieldCheck, Smartphone,
  FolderOpen, CreditCard, Upload, Camera, UserPlus, CheckSquare, MessageCircle, MessagesSquare, KeyRound,
  Link2, Globe, Star, Folder, Heart, Info, BookMarked, Home, Megaphone, Phone, Video,
}

export const menuKey = (role: PanelRole) => `panel_menu_${role}`

/** Pages that must always stay reachable from a panel's menu (so admin can't lock himself out). */
export const PINNED: Partial<Record<PanelRole, string[]>> = { admin: ['/p_Xk7mN/menu-builder'] }

/** Comparable form of an href (trailing slash dropped, query kept: "/students?class=Old" ≠ "/students"). */
export const hrefKey = (h: string) => h.trim().replace(/\/+(?=\?|#|$)/, '') || '/'
export const isExternal = (h?: string) => !!h && /^https?:\/\//i.test(h)

let seq = 0
export const newId = () => `m${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 6)}`

/** Name of a lucide icon element from the defaults (reverse lookup in MENU_ICONS). */
function iconNameOf(icon: ReactNode): string | undefined {
  const t = (icon as { type?: unknown } | null)?.type
  if (!t) return undefined
  return Object.keys(MENU_ICONS).find((k) => MENU_ICONS[k] === t)
}

export function iconEl(name?: string): ReactNode | null {
  const C = name ? MENU_ICONS[name] : undefined
  return C ? createElement(C, { className: 'h-4 w-4' }) : null
}

/** The built-in menu as an editable tree. */
export function defaultsToNodes(defaults: NavItem[]): MenuNode[] {
  return defaults.map((d) => ({
    id: newId(),
    label: d.label,
    href: d.href,
    icon: iconNameOf(d.icon),
    appOnly: d.appOnly || undefined,
    children: d.children?.map((c) => ({ id: newId(), label: c.label, href: c.href, appOnly: c.appOnly || undefined })),
  }))
}

/** Every href that appears in the tree (hidden ones included). */
export function treeHrefs(items: MenuNode[]): Set<string> {
  const s = new Set<string>()
  const walk = (ns: MenuNode[]) => { for (const n of ns) { if (n.href) s.add(hrefKey(n.href)); if (n.children) walk(n.children) } }
  walk(items)
  return s
}

/** Built-in hrefs of a panel. */
export function defaultHrefs(defaults: NavItem[]): Set<string> {
  const s = new Set<string>()
  for (const d of defaults) { if (d.href) s.add(hrefKey(d.href)); for (const c of d.children || []) s.add(hrefKey(c.href)) }
  return s
}

export function parseConfig(raw: unknown): MenuConfig | null {
  let v = raw
  if (typeof v === 'string') {
    if (!v.trim()) return null
    try { v = JSON.parse(v) } catch { return null }
  }
  const o = v as Partial<MenuConfig> | null
  if (!o || !Array.isArray(o.items) || !o.items.length) return null
  return { version: 1, items: o.items as MenuNode[], removed: Array.isArray(o.removed) ? o.removed.filter((x) => typeof x === 'string') : [] }
}

/**
 * The menu to render for a panel: the saved layout (hidden items dropped, a parent with its own page gets that
 * page as its first child) + built-in items it doesn't mention + pinned pages. No saved layout → defaults.
 */
export function buildNav(defaults: NavItem[], cfg: MenuConfig | null, role: PanelRole): NavItem[] {
  if (!cfg) return defaults
  // icons of built-in items, so saved nodes without an icon name keep theirs
  const defIcon = new Map<string, ReactNode>()
  for (const d of defaults) {
    if (d.href) defIcon.set(hrefKey(d.href), d.icon)
    else defIcon.set('g:' + d.label, d.icon)
    for (const c of d.children || []) if (!defIcon.has(hrefKey(c.href))) defIcon.set(hrefKey(c.href), d.icon)
  }
  const fallback = createElement(Link2, { className: 'h-4 w-4' })
  const iconFor = (n: MenuNode) => iconEl(n.icon) ?? (n.href ? defIcon.get(hrefKey(n.href)) : defIcon.get('g:' + n.label)) ?? fallback

  const out: NavItem[] = []
  for (const n of cfg.items) {
    if (n.hidden) continue
    const kids: SubNavItem[] = (n.children || [])
      .filter((c) => !c.hidden && c.href)
      .map((c) => ({ label: c.label, href: c.href!, appOnly: c.appOnly }))
    if (kids.length) {
      out.push({ label: n.label, icon: iconFor(n), appOnly: n.appOnly, children: n.href ? [{ label: n.label, href: n.href, appOnly: n.appOnly }, ...kids] : kids })
    } else if (n.href) {
      out.push({ label: n.label, href: n.href, icon: iconFor(n), appOnly: n.appOnly })
    }
  }

  // built-in items the saved layout doesn't mention (new features) are appended
  const present = treeHrefs(cfg.items)
  const removed = new Set(cfg.removed.map(hrefKey))
  const fresh = (h: string) => !present.has(hrefKey(h)) && !removed.has(hrefKey(h))
  for (const d of defaults) {
    if (d.href) { if (fresh(d.href)) out.push(d); continue }
    const missing = (d.children || []).filter((c) => fresh(c.href))
    if (!missing.length) continue
    const same = out.find((o) => o.children && o.label === d.label)
    if (same) same.children = [...same.children!, ...missing]
    else out.push({ ...d, children: missing })
  }

  // pinned pages always reachable
  const shown = new Set<string>()
  for (const o of out) { if (o.href) shown.add(hrefKey(o.href)); for (const c of o.children || []) shown.add(hrefKey(c.href)) }
  for (const h of PINNED[role] || []) {
    if (shown.has(hrefKey(h))) continue
    const d = defaults.find((x) => x.href && hrefKey(x.href) === hrefKey(h))
    if (d) out.push(d)
  }
  return out
}

// ---- tree editing (used by Admin › Menu Builder; pure — every function returns a new tree) ----

export type DropPos = 'before' | 'after' | 'inside'
export interface NodeLoc { node: MenuNode; parent: MenuNode | null; index: number }

export function locateNode(items: MenuNode[], id: string): NodeLoc | null {
  for (let i = 0; i < items.length; i++) {
    if (items[i].id === id) return { node: items[i], parent: null, index: i }
    const kids = items[i].children || []
    for (let j = 0; j < kids.length; j++) if (kids[j].id === id) return { node: kids[j], parent: items[i], index: j }
  }
  return null
}

export const cloneTree = (items: MenuNode[]): MenuNode[] => items.map((n) => ({ ...n, children: n.children?.map((c) => ({ ...c })) }))

/** Copy of the tree without node `id`, plus the removed node. */
export function detachNode(items: MenuNode[], id: string): [MenuNode[], MenuNode | null] {
  const out = cloneTree(items)
  const l = locateNode(out, id)
  if (!l) return [out, null]
  if (l.parent) l.parent.children!.splice(l.index, 1)
  else out.splice(l.index, 1)
  return [out, l.node]
}

/** Can `dragId` be dropped at `pos` of `targetId`? Two levels max; a sub-item must link to a page. */
export function canDrop(items: MenuNode[], dragId: string, targetId: string, pos: DropPos): boolean {
  if (dragId === targetId) return false
  const d = locateNode(items, dragId)
  const t = locateNode(items, targetId)
  if (!d || !t) return false
  if (t.parent && t.parent.id === dragId) return false // into its own sub-item
  const dragHasKids = !!d.node.children?.length
  if (pos === 'inside') return !t.parent && !dragHasKids && !!d.node.href
  if (t.parent) return !dragHasKids && !!d.node.href // becomes a sibling of a sub-item
  return true
}

/** Move `dragId` before / after / inside `targetId` (unchanged tree when not allowed). */
export function moveNode(items: MenuNode[], dragId: string, targetId: string, pos: DropPos): MenuNode[] {
  if (!canDrop(items, dragId, targetId, pos)) return items
  const [rest, node] = detachNode(items, dragId)
  if (!node) return items
  const t = locateNode(rest, targetId)
  if (!t) return items
  if (pos === 'inside') {
    t.node.children = [...(t.node.children || []), node]
    return rest
  }
  const list = t.parent ? t.parent.children! : rest
  list.splice(pos === 'before' ? t.index : t.index + 1, 0, node)
  return rest
}

// ---- loading (cached for the session so client-side navigation doesn't flash the default menu) ----
const cache = new Map<PanelRole, MenuConfig | null>()
const inflight = new Map<PanelRole, Promise<MenuConfig | null>>()

export function cachedMenuConfig(role: PanelRole): MenuConfig | null | undefined {
  return cache.has(role) ? cache.get(role)! : undefined
}

export function loadMenuConfig(role: PanelRole): Promise<MenuConfig | null> {
  const running = inflight.get(role)
  if (running) return running
  const p = api.get<{ data: { setting_value: string } }>(`/settings/${menuKey(role)}`)
    .then((r) => parseConfig(r.data?.setting_value))
    .catch(() => null) // 404 = never customised
    .then((cfg) => { cache.set(role, cfg); inflight.delete(role); return cfg })
  inflight.set(role, p)
  return p
}

export const MENU_CHANGED_EVENT = 'mjadc:panel-menu-changed'

/** After admin saves, make the new layout show immediately in this browser (the open sidebar listens). */
export function setCachedMenuConfig(role: PanelRole, cfg: MenuConfig | null) {
  cache.set(role, cfg)
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(MENU_CHANGED_EVENT, { detail: { role } }))
}
