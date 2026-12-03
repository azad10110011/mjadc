'use client'

// Admin › Remote Device Control (Session 148) — self-hosted command queue for the MJADC Android apps.
//   Registered Devices → select → Command Center (built-in or custom) → live Results → History.
//   Device polling/execution is native (foreground service); this page only talks to /api/remote/*.

import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { Loader2, Search, RefreshCw, Smartphone, Send, Wifi, WifiOff, ShieldOff, ShieldCheck, ChevronDown, ChevronRight, MapPin } from 'lucide-react'
import { PanelLayout } from '@/components/layout'
import { Button, Card, CardContent, Badge } from '@/components/ui'
import { api } from '@/lib/api'

interface Device {
  id: number; user_id: number; username: string | null; full_name: string | null; roles: string[]
  device_uid: string; device_name: string | null; model: string | null; manufacturer: string | null
  android_version: string | null; app_version: string | null; app_kind: string | null
  status: 'active' | 'revoked'; location_opt_in: boolean; last_seen: string | null; online: boolean; created_at: string | null
}
interface CmdResult { success: boolean; result_code: string | null; result: string | null; error: string | null; received_at: string | null }
interface Command {
  command_uuid: string; command: string; payload: Record<string, unknown> | null; is_custom: boolean
  status: 'pending' | 'processing' | 'completed' | 'failed' | 'expired' | 'cancelled'
  username: string | null; full_name: string | null; device_id: number; model: string | null; device_name: string | null
  created_at: string | null; claimed_at: string | null; completed_at: string | null; expires_at: string | null; result: CmdResult | null
}

const BUILTINS: { cmd: string; label: string; note?: string }[] = [
  { cmd: 'GET_DEVICE_TIME', label: 'Device time' },
  { cmd: 'GET_DEVICE_DATE', label: 'Device date' },
  { cmd: 'GET_BATTERY', label: 'Battery & charging' },
  { cmd: 'GET_DEVICE_INFO', label: 'Model & Android version' },
  { cmd: 'GET_NETWORK_STATUS', label: 'Wi-Fi / mobile network' },
  { cmd: 'GET_STORAGE', label: 'Storage free / total' },
  { cmd: 'GET_LOCATION', label: 'GPS location', note: 'Works when the device granted the location permission. Otherwise it returns "declined".' },
  { cmd: 'SHOW_NOTIFICATION', label: 'Show a notification', note: 'Shows your title & message on the device.' },
  { cmd: 'PLAY_SOUND', label: 'Play a sound', note: 'Plays the default alert tone on the device.' },
]
const STATUS_VARIANT: Record<Command['status'], 'success' | 'warning' | 'danger' | 'info' | 'default'> = {
  pending: 'warning', processing: 'info', completed: 'success', failed: 'danger', expired: 'default', cancelled: 'default',
}
const inputCls = 'h-10 w-full rounded-lg border border-gray-300 px-3 text-sm focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-200'
const fmt = (s: string | null) => (s ? new Date(s.replace(' ', 'T')).toLocaleString() : '—')
const prettyResult = (r: CmdResult | null) => {
  if (!r) return ''
  if (r.result) { try { return JSON.stringify(JSON.parse(r.result), null, 1) } catch { return r.result } }
  return r.error || ''
}
/** If a result holds a location, return a Google Maps link (for a "Map" button). */
const mapsLink = (r: CmdResult | null): string | null => {
  if (!r?.result) return null
  try {
    const d = JSON.parse(r.result)
    if (d.maps_url) return String(d.maps_url)
    if (typeof d.latitude === 'number' && typeof d.longitude === 'number') return `https://maps.google.com/?q=${d.latitude},${d.longitude}`
  } catch { /* not json */ }
  return null
}

export default function RemoteDevicesPage() {
  const [devices, setDevices] = useState<Device[] | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [q, setQ] = useState('')
  const [onlineOnly, setOnlineOnly] = useState(false)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  // command center
  const [command, setCommand] = useState('GET_DEVICE_TIME')
  const [custom, setCustom] = useState(false)
  const [customName, setCustomName] = useState('')
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  // live results of the latest send
  const [tracking, setTracking] = useState<Command[]>([])
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null)
  // history
  const [history, setHistory] = useState<Command[]>([])
  const [hTotal, setHTotal] = useState(0)
  const [hFilter, setHFilter] = useState({ q: '', command: '', status: '', from: '', to: '' })
  const [hOffset, setHOffset] = useState(0)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())

  const fail = (e: unknown) => setMsg({ ok: false, text: e instanceof Error ? e.message : 'Failed' })

  const loadDevices = useCallback(() => api.get<{ data: { devices: Device[] } }>('/remote/devices')
    .then((r) => setDevices(r.data.devices)).catch(fail), [])
  const loadHistory = useCallback(() => {
    const p = new URLSearchParams()
    if (hFilter.q) p.set('q', hFilter.q); if (hFilter.command) p.set('command', hFilter.command)
    if (hFilter.status) p.set('status', hFilter.status); if (hFilter.from) p.set('from', hFilter.from); if (hFilter.to) p.set('to', hFilter.to)
    p.set('limit', '25'); p.set('offset', String(hOffset))
    return api.get<{ data: { commands: Command[]; total: number } }>(`/remote/commands/history?${p.toString()}`)
      .then((r) => { setHistory(r.data.commands); setHTotal(r.data.total) }).catch(fail)
  }, [hFilter, hOffset])

  useEffect(() => { loadDevices() }, [loadDevices])
  useEffect(() => { loadHistory() }, [loadHistory])
  // refresh device online status every 15s
  useEffect(() => { const t = setInterval(loadDevices, 15000); return () => clearInterval(t) }, [loadDevices])
  useEffect(() => () => { if (pollRef.current) clearInterval(pollRef.current) }, [])

  const shown = (devices || []).filter((d) => {
    if (onlineOnly && !d.online) return false
    const s = q.trim().toLowerCase()
    return !s || [d.username, d.full_name, d.model, d.device_name].some((v) => (v || '').toLowerCase().includes(s))
  })
  const toggle = (id: number) => setSelected((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const allShownSelected = shown.length > 0 && shown.every((d) => selected.has(d.id))
  const toggleAll = () => setSelected((prev) => {
    const n = new Set(prev)
    if (allShownSelected) shown.forEach((d) => n.delete(d.id)); else shown.forEach((d) => d.status === 'active' && n.add(d.id))
    return n
  })

  const selectedActive = [...selected].filter((id) => (devices || []).find((d) => d.id === id && d.status === 'active'))
  const effectiveCmd = custom ? customName.trim().toUpperCase() : command
  const needsText = effectiveCmd === 'SHOW_NOTIFICATION'

  const send = async () => {
    setMsg(null)
    if (!selectedActive.length) { setMsg({ ok: false, text: 'Select at least one active device.' }); return }
    if (custom && !/^[A-Z][A-Z0-9_]{1,63}$/.test(effectiveCmd)) { setMsg({ ok: false, text: 'Custom command must be A–Z, 0–9 and _ (e.g. SYNC_PROFILE).' }); return }
    const payload: Record<string, unknown> | undefined = needsText ? { title: title || 'MJADC', body } : (custom && body ? { text: body } : undefined)
    setBusy(true)
    try {
      const r = await api.post<{ data: { created: { command_uuid: string }[]; skipped: unknown[] }; message: string }>('/remote/commands',
        { device_ids: selectedActive, command: effectiveCmd, is_custom: custom, payload })
      setMsg({ ok: true, text: r.message })
      // start tracking the created commands live
      const uuids = r.data.created.map((c) => c.command_uuid)
      const initial = await Promise.all(uuids.map((u) => api.get<{ data: { command: Command } }>(`/remote/commands/status?uuid=${u}`).then((x) => x.data.command)))
      setTracking(initial)
      if (pollRef.current) clearInterval(pollRef.current)
      pollRef.current = setInterval(async () => {
        const next = await Promise.all(uuids.map((u) => api.get<{ data: { command: Command } }>(`/remote/commands/status?uuid=${u}`).then((x) => x.data.command).catch(() => null)))
        const got = next.filter(Boolean) as Command[]
        setTracking(got)
        if (got.every((c) => ['completed', 'failed', 'expired', 'cancelled'].includes(c.status))) {
          if (pollRef.current) clearInterval(pollRef.current); pollRef.current = null; loadHistory()
        }
      }, 2000)
    } catch (e) { fail(e) } finally { setBusy(false) }
  }

  const revoke = async (d: Device) => {
    const action = d.status === 'active' ? 'revoke' : 'activate'
    if (action === 'revoke' && !confirm(`Revoke remote access for ${d.model || d.device_name || 'this device'} (${d.username})?\n\nIts app will no longer receive commands until it registers again.`)) return
    setBusy(true); setMsg(null)
    try { const r = await api.post<{ message: string }>('/remote/devices/revoke', { device_id: d.id, action }); setMsg({ ok: true, text: r.message }); loadDevices() }
    catch (e) { fail(e) } finally { setBusy(false) }
  }

  return (
    <PanelLayout role="admin" title="Remote Device Control">
      <div className="mx-auto max-w-6xl space-y-4">
        <p className="rounded-lg bg-blue-50 px-4 py-3 text-sm text-blue-900">
          Send commands from here to your registered MJADC Android devices over your own server — no Firebase. Each device
          runs a visible background service and only carries out the approved commands below. <b>GET_LOCATION</b> works only
          when the device granted the app the location permission at install.
        </p>
        {msg && <p role="status" className={`rounded-lg px-3 py-2 text-sm ${msg.ok ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-700'}`}>{msg.text}</p>}

        {/* ---- Registered devices ---- */}
        <Card>
          <CardContent className="space-y-3 pt-6">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="mr-auto flex items-center gap-2 font-semibold text-gray-900"><Smartphone className="h-5 w-5 text-blue-700" /> Registered devices{devices ? <span className="text-sm font-normal text-gray-500"> · {devices.filter((d) => d.online).length} online</span> : null}</h3>
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-gray-400" />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search username, name, model" aria-label="Search" className="h-9 w-full rounded-lg border border-gray-300 pl-8 pr-3 text-sm focus:border-blue-600 focus:outline-none" />
              </div>
              <label className="flex items-center gap-1.5 text-sm text-gray-600"><input type="checkbox" checked={onlineOnly} onChange={(e) => setOnlineOnly(e.target.checked)} /> Online only</label>
              <Button size="sm" variant="ghost" onClick={loadDevices} disabled={busy}><RefreshCw className="h-4 w-4" /></Button>
            </div>

            {!devices ? (
              <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-gray-400" /></div>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-gray-200">
                <table className="w-full text-sm">
                  <thead className="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500">
                    <tr>
                      <th className="px-3 py-2"><input type="checkbox" checked={allShownSelected} onChange={toggleAll} aria-label="Select all" /></th>
                      <th className="px-3 py-2">Username</th><th className="px-3 py-2">Device</th><th className="px-3 py-2">Android</th>
                      <th className="px-3 py-2">Status</th><th className="px-3 py-2">Last seen</th><th className="px-3 py-2"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {shown.map((d) => (
                      <tr key={d.id} className={selected.has(d.id) ? 'bg-blue-50/50' : ''}>
                        <td className="px-3 py-2"><input type="checkbox" checked={selected.has(d.id)} onChange={() => toggle(d.id)} disabled={d.status !== 'active'} aria-label={`Select ${d.username}`} /></td>
                        <td className="px-3 py-2"><span className="font-medium text-gray-900">{d.username}</span><span className="block text-xs text-gray-500">{d.full_name}{d.app_kind ? ` · ${d.app_kind} app` : ''}</span></td>
                        <td className="px-3 py-2 text-gray-700">{d.model || d.device_name || '—'}<span className="block text-xs text-gray-400">{d.manufacturer}</span></td>
                        <td className="px-3 py-2 text-gray-600">{d.android_version ? `Android ${d.android_version}` : '—'}</td>
                        <td className="px-3 py-2">
                          {d.status === 'revoked'
                            ? <Badge variant="default">Revoked</Badge>
                            : d.online ? <span className="inline-flex items-center gap-1 text-green-700"><Wifi className="h-3.5 w-3.5" /> Online</span>
                              : <span className="inline-flex items-center gap-1 text-gray-400"><WifiOff className="h-3.5 w-3.5" /> Offline</span>}
                        </td>
                        <td className="px-3 py-2 text-gray-500">{fmt(d.last_seen)}</td>
                        <td className="px-3 py-2 text-right">
                          <Button size="sm" variant="ghost" onClick={() => revoke(d)} disabled={busy} title={d.status === 'active' ? 'Revoke remote access' : 'Re-activate'}>
                            {d.status === 'active' ? <><ShieldOff className="h-4 w-4" /> Revoke</> : <><ShieldCheck className="h-4 w-4" /> Activate</>}
                          </Button>
                        </td>
                      </tr>
                    ))}
                    {shown.length === 0 && <tr><td colSpan={7} className="px-3 py-8 text-center text-gray-500">No devices{devices.length ? ' match.' : ' registered yet. Devices appear here after signing in to the app.'}</td></tr>}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>

        {/* ---- Command center ---- */}
        <Card>
          <CardContent className="space-y-3 pt-6">
            <h3 className="font-semibold text-gray-900">Command center</h3>
            <p className="text-sm text-gray-600">{selectedActive.length ? `${selectedActive.length} active device(s) selected.` : 'Select one or more active devices above.'}</p>
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-1.5 text-sm text-gray-700"><input type="radio" checked={!custom} onChange={() => setCustom(false)} /> Built-in</label>
              <label className="flex items-center gap-1.5 text-sm text-gray-700"><input type="radio" checked={custom} onChange={() => setCustom(true)} /> Custom</label>
            </div>
            {!custom ? (
              <div className="space-y-1">
                <select value={command} onChange={(e) => setCommand(e.target.value)} className={inputCls} aria-label="Built-in command">
                  {BUILTINS.map((b) => <option key={b.cmd} value={b.cmd}>{b.label} — {b.cmd}</option>)}
                </select>
                {BUILTINS.find((b) => b.cmd === command)?.note && <p className="text-xs text-gray-500">{BUILTINS.find((b) => b.cmd === command)?.note}</p>}
              </div>
            ) : (
              <div className="space-y-1">
                <input value={customName} onChange={(e) => setCustomName(e.target.value.toUpperCase())} placeholder="COMMAND_NAME (e.g. SYNC_PROFILE)" aria-label="Custom command name" className={`${inputCls} font-mono`} />
                <p className="text-xs text-gray-500">The app runs a custom command only if it has a handler for that name; otherwise it replies &quot;unsupported&quot;. Shell/OS commands are never run.</p>
              </div>
            )}
            {(needsText || custom) && (
              <div className="grid gap-2 sm:grid-cols-2">
                {needsText && <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Notification title" aria-label="Title" className={inputCls} />}
                <input value={body} onChange={(e) => setBody(e.target.value)} placeholder={needsText ? 'Notification message' : 'Optional payload text'} aria-label="Message" className={`${inputCls} ${needsText ? '' : 'sm:col-span-2'}`} />
              </div>
            )}
            <Button onClick={send} disabled={busy || !selectedActive.length}><Send className="h-4 w-4" /> {busy ? 'Sending…' : `Send to ${selectedActive.length || ''} device(s)`}</Button>

            {tracking.length > 0 && (
              <div className="space-y-2 border-t border-gray-100 pt-3">
                <p className="text-sm font-medium text-gray-900">Live results</p>
                {tracking.map((c) => (
                  <div key={c.command_uuid} className="rounded-lg border border-gray-200 p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-gray-900">{c.command} <span className="font-normal text-gray-500">→ {c.username} ({c.model || c.device_name || `#${c.device_id}`})</span></span>
                      <span className="flex items-center gap-2"><Badge variant={STATUS_VARIANT[c.status]}>{c.status}</Badge>{['pending', 'processing'].includes(c.status) && <Loader2 className="h-4 w-4 animate-spin text-gray-400" />}</span>
                    </div>
                    {mapsLink(c.result) && (
                      <a href={mapsLink(c.result)!} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700">
                        <MapPin className="h-4 w-4" /> Open in Google Maps
                      </a>
                    )}
                    {c.result && (c.result.result || c.result.error) && (
                      <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap rounded bg-gray-50 p-2 text-xs text-gray-700">{prettyResult(c.result)}</pre>
                    )}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* ---- History ---- */}
        <Card>
          <CardContent className="space-y-3 pt-6">
            <h3 className="font-semibold text-gray-900">Command history</h3>
            <div className="grid gap-2 sm:grid-cols-5">
              <input value={hFilter.q} onChange={(e) => { setHOffset(0); setHFilter((f) => ({ ...f, q: e.target.value })) }} placeholder="Username" aria-label="Username" className={inputCls} />
              <input value={hFilter.command} onChange={(e) => { setHOffset(0); setHFilter((f) => ({ ...f, command: e.target.value.toUpperCase() })) }} placeholder="Command" aria-label="Command" className={`${inputCls} font-mono`} />
              <select value={hFilter.status} onChange={(e) => { setHOffset(0); setHFilter((f) => ({ ...f, status: e.target.value })) }} aria-label="Status" className={inputCls}>
                <option value="">Any status</option>{['pending', 'processing', 'completed', 'failed', 'expired', 'cancelled'].map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              <input type="date" value={hFilter.from} onChange={(e) => { setHOffset(0); setHFilter((f) => ({ ...f, from: e.target.value })) }} aria-label="From" className={inputCls} />
              <input type="date" value={hFilter.to} onChange={(e) => { setHOffset(0); setHFilter((f) => ({ ...f, to: e.target.value })) }} aria-label="To" className={inputCls} />
            </div>
            <div className="overflow-x-auto rounded-lg border border-gray-200">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500">
                  <tr><th className="px-3 py-2"></th><th className="px-3 py-2">Command</th><th className="px-3 py-2">Username</th><th className="px-3 py-2">Device</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">Created</th><th className="px-3 py-2">Completed</th></tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {history.map((c) => {
                    const open = expanded.has(c.command_uuid)
                    return (
                      <Fragment key={c.command_uuid}>
                        <tr className="cursor-pointer hover:bg-gray-50" onClick={() => setExpanded((p) => { const n = new Set(p); if (n.has(c.command_uuid)) n.delete(c.command_uuid); else n.add(c.command_uuid); return n })}>
                          <td className="px-3 py-2 text-gray-400">{open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}</td>
                          <td className="px-3 py-2 font-mono text-xs text-gray-900">{c.command}{c.is_custom ? <span className="ml-1 text-amber-600">(custom)</span> : ''}</td>
                          <td className="px-3 py-2 text-gray-700">{c.username}</td>
                          <td className="px-3 py-2 text-gray-600">{c.model || c.device_name || `#${c.device_id}`}</td>
                          <td className="px-3 py-2"><Badge variant={STATUS_VARIANT[c.status]}>{c.status}</Badge></td>
                          <td className="px-3 py-2 text-xs text-gray-500">{fmt(c.created_at)}</td>
                          <td className="px-3 py-2 text-xs text-gray-500">{fmt(c.completed_at)}</td>
                        </tr>
                        {open && (
                          <tr className="bg-gray-50/60">
                            <td></td>
                            <td colSpan={6} className="px-3 py-2 text-xs text-gray-700">
                              <div className="space-y-1">
                                <div>UUID: <span className="font-mono">{c.command_uuid}</span></div>
                                {c.payload && <div>Payload: <span className="font-mono">{JSON.stringify(c.payload)}</span></div>}
                                <div>Result code: <b>{c.result?.result_code || '—'}</b>{c.result?.received_at ? ` · ${fmt(c.result.received_at)}` : ''}</div>
                                {mapsLink(c.result) && <a href={mapsLink(c.result)!} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-blue-700 hover:underline"><MapPin className="h-3.5 w-3.5" /> Open in Google Maps</a>}
                                {(c.result?.result || c.result?.error) && <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded bg-white p-2">{prettyResult(c.result)}</pre>}
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    )
                  })}
                  {history.length === 0 && <tr><td colSpan={7} className="px-3 py-8 text-center text-gray-500">No commands yet.</td></tr>}
                </tbody>
              </table>
            </div>
            {hTotal > 25 && (
              <div className="flex items-center justify-between text-sm text-gray-600">
                <span>{hOffset + 1}–{Math.min(hOffset + 25, hTotal)} of {hTotal}</span>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" disabled={hOffset === 0} onClick={() => setHOffset((o) => Math.max(0, o - 25))}>Prev</Button>
                  <Button size="sm" variant="outline" disabled={hOffset + 25 >= hTotal} onClick={() => setHOffset((o) => o + 25)}>Next</Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </PanelLayout>
  )
}
