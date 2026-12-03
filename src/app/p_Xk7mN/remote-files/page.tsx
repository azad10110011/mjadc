'use client'

// Admin › Remote File Manager — browse (Session 149) + download (Session 150, Phase 2).
//   Reuses the Session 148 command queue: this page creates a browse/download command for the selected
//   device, polls its status, and renders the result. Downloads: request → the device uploads the file
//   to the server in chunks → the panel shows progress → the finished file streams via a signed link.
//   The device answers only when its user has turned on File access; otherwise commands come back "declined".

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Loader2, HardDrive, Folder, FileText, Image as ImageIcon, RefreshCw, Search, ChevronRight,
  Home, Grid, List as ListIcon, Smartphone, AlertTriangle, Wifi, WifiOff, Download, X, CheckCircle2, Camera, Mic, Music,
} from 'lucide-react'
import { PanelLayout } from '@/components/layout'
import { Button, Card, CardContent, Badge } from '@/components/ui'
import { api, API_BASE } from '@/lib/api'

interface Device { id: number; username: string | null; full_name: string | null; model: string | null; device_name: string | null; online: boolean; status: string; file_opt_in: boolean; camera_opt_in?: boolean }
interface Volume { type: string; name: string; total_bytes?: number; available_bytes?: number; used_bytes?: number; path?: string; access_status: string }
interface Location { id: string; name: string; type: string; access_status: string }
interface Entry { name: string; is_dir: boolean; size?: number; modified?: number; mime?: string | null; identifier: string; bucket?: string }
interface GalleryItem { name: string; size?: number; modified?: number; width?: number; height?: number; identifier: string; thumb?: string }
interface Transfer { transfer_uuid: string; file_name: string; status: string; uploaded_bytes: number; file_size: number; download_url?: string; error?: string | null }
type RunResult = { ok: true; data: Record<string, unknown> } | { ok: false; code: string; error: string }

// The file streams from the API origin, not the Next app origin (matters in dev; same-origin on live).
const API_ORIGIN = (() => {
  try { return new URL(API_BASE, typeof window !== 'undefined' ? window.location.origin : 'http://localhost').origin } catch { return '' }
})()
const DOWNLOADABLE_STATUS = ['completed', 'failed', 'cancelled', 'expired']

const fmtBytes = (b?: number) => {
  if (!b || b <= 0) return b === 0 ? '0 B' : '—'
  const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; let n = b
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++ }
  return `${n.toFixed(n < 10 && i > 0 ? 1 : 0)} ${u[i]}`
}
const fmtDate = (sec?: number) => (sec ? new Date(sec * 1000).toLocaleDateString() : '—')
const extOf = (name: string) => { const d = name.lastIndexOf('.'); return d > 0 ? name.slice(d + 1).toLowerCase() : '' }

export default function RemoteFilesPage() {
  const [devices, setDevices] = useState<Device[] | null>(null)
  const [deviceId, setDeviceId] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [tab, setTab] = useState<'storage' | 'files' | 'gallery' | 'camera' | 'audio'>('storage')
  const [captures, setCaptures] = useState<{ transfer_uuid: string; name: string; url?: string; mime?: string }[]>([])
  const [capturing, setCapturing] = useState<string | null>(null)
  const [videoSeconds, setVideoSeconds] = useState(10)
  const [videoAudio, setVideoAudio] = useState(true)
  const [audioSeconds, setAudioSeconds] = useState(15)

  const [volumes, setVolumes] = useState<Volume[] | null>(null)
  const [locations, setLocations] = useState<Location[] | null>(null)

  const [crumbs, setCrumbs] = useState<{ label: string; location: string }[]>([])
  const [entries, setEntries] = useState<Entry[] | null>(null)
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState('name')
  const [view, setView] = useState<'list' | 'grid'>('list')

  const [gallery, setGallery] = useState<GalleryItem[] | null>(null)
  const [galleryPage, setGalleryPage] = useState(0)
  const [galleryPageSize, setGalleryPageSize] = useState(24)
  const [gallerySort, setGallerySort] = useState('newest')
  const [preview, setPreview] = useState<GalleryItem | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())

  // active/finished downloads (keyed by transfer_uuid)
  const [transfers, setTransfers] = useState<Transfer[]>([])
  const polled = useRef<Set<string>>(new Set())
  const autoDownloaded = useRef<Set<string>>(new Set())

  const device = useMemo(() => devices?.find((d) => d.id === deviceId) || null, [devices, deviceId])

  const loadDevices = useCallback(() => api.get<{ data: { devices: Device[] } }>('/remote/devices')
    .then((r) => {
      const active = r.data.devices.filter((d) => d.status === 'active')
      setDevices(active)
      setDeviceId((prev) => prev ?? active.find((d) => d.online)?.id ?? active[0]?.id ?? null)
    })
    .catch((e: unknown) => setMsg({ ok: false, text: e instanceof Error ? e.message : 'Could not load devices' })), [])
  useEffect(() => { loadDevices() }, [loadDevices])

  /** Create a browse/capture command, wait for the device to answer, return the parsed result. */
  const run = useCallback(async (command: string, payload?: Record<string, unknown>, timeoutMs = 100000): Promise<RunResult> => {
    if (!deviceId) return { ok: false, code: 'no_device', error: 'Select a device first.' }
    const created = await api.post<{ data: { created: { command_uuid: string }[]; skipped: { reason: string }[] } }>(
      '/remote/commands', { device_ids: [deviceId], command, payload: payload || null, ttl: 120 })
    const uuid = created.data.created[0]?.command_uuid
    if (!uuid) return { ok: false, code: 'not_sent', error: created.data.skipped[0]?.reason || 'Device not available.' }
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 1300))
      const s = await api.get<{ data: { command: { status: string; result: { success: boolean; result_code: string | null; result: string | null; error: string | null } | null } } }>(`/remote/commands/status?uuid=${uuid}`)
      const c = s.data.command
      if (c.status === 'completed' && c.result) {
        let data: Record<string, unknown> = {}
        try { data = c.result.result ? JSON.parse(c.result.result) : {} } catch { data = {} }
        return { ok: true, data }
      }
      if (c.status === 'failed' && c.result) return { ok: false, code: c.result.result_code || 'error', error: c.result.error || 'The command failed on the device.' }
      if (c.status === 'expired') return { ok: false, code: 'expired', error: 'The device did not respond (it may be offline or the app is closed).' }
      if (c.status === 'cancelled') return { ok: false, code: 'cancelled', error: 'The command was cancelled.' }
    }
    return { ok: false, code: 'timeout', error: 'Timed out waiting for the device.' }
  }, [deviceId])

  const handle = useCallback(async (command: string, payload: Record<string, unknown> | undefined, onOk: (data: Record<string, unknown>) => void) => {
    setBusy(true); setMsg(null)
    try {
      const r = await run(command, payload)
      if (r.ok) onOk(r.data)
      else if (r.code === 'declined') setMsg({ ok: false, text: 'This device declined the command — its app may not have the needed permission granted.' })
      else setMsg({ ok: false, text: r.error })
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : 'Failed' }) }
    finally { setBusy(false) }
  }, [run])

  // reset views when the device changes
  useEffect(() => {
    Promise.resolve().then(() => {
      setVolumes(null); setLocations(null); setEntries(null); setCrumbs([]); setGallery(null); setGalleryPage(0)
      setMsg(null); setSelected(new Set()); setTransfers([]); setCaptures([]); polled.current.clear(); autoDownloaded.current.clear()
    })
  }, [deviceId])

  const loadStorage = () => handle('GET_STORAGE_INFO', undefined, (d) => {
    setVolumes((d.volumes as Volume[]) || [])
    handle('LIST_STORAGE_LOCATIONS', undefined, (d2) => setLocations((d2.locations as Location[]) || []))
  })
  const openLocation = (loc: Location) => {
    setTab('files'); setSearch('')
    setCrumbs([{ label: loc.name, location: loc.id }])
    handle('LIST_FILES', { location: loc.id, sort }, (d) => setEntries((d.entries as Entry[]) || []))
  }
  const openDir = (e: Entry) => {
    const next = [...crumbs, { label: e.name, location: e.identifier }]
    setCrumbs(next); setSearch('')
    handle('LIST_FILES', { location: e.identifier, sort }, (d) => setEntries((d.entries as Entry[]) || []))
  }
  const goCrumb = (i: number) => {
    const target = crumbs[i]; setCrumbs(crumbs.slice(0, i + 1)); setSearch('')
    handle('LIST_FILES', { location: target.location, sort }, (d) => setEntries((d.entries as Entry[]) || []))
  }
  const refreshFiles = (nextSort = sort, nextSearch = search) => {
    const cur = crumbs[crumbs.length - 1]; if (!cur) return
    handle('LIST_FILES', { location: cur.location, sort: nextSort, search: nextSearch }, (d) => setEntries((d.entries as Entry[]) || []))
  }
  const loadGallery = (page = 0, size = galleryPageSize, sort = gallerySort) =>
    handle('GET_GALLERY_THUMBNAILS', { page, page_size: size, sort }, (d) => { setGallery((d.items as GalleryItem[]) || []); setGalleryPage(page) })

  // ---- downloads (Phase 2) ----
  const triggerBrowserDownload = (url: string, name: string) => {
    const a = document.createElement('a')
    a.href = url; a.download = name; a.rel = 'noopener'
    document.body.appendChild(a); a.click(); a.remove()
  }

  const pollTransfer = useCallback((uuid: string) => {
    if (polled.current.has(uuid)) return
    polled.current.add(uuid)
    const tick = async () => {
      try {
        const r = await api.get<{ data: { transfers: Transfer[] } }>(`/remote/files/download-status?transfer_uuid=${uuid}`)
        const t = r.data.transfers[0]
        if (t) {
          setTransfers((prev) => prev.map((x) => (x.transfer_uuid === uuid ? { ...x, ...t } : x)))
          if (t.status === 'completed' && t.download_url && !autoDownloaded.current.has(uuid)) {
            autoDownloaded.current.add(uuid)
            triggerBrowserDownload(API_ORIGIN + t.download_url, t.file_name)
          }
          if (DOWNLOADABLE_STATUS.includes(t.status)) { polled.current.delete(uuid); return }
        }
      } catch { /* keep trying */ }
      setTimeout(tick, 1500)
    }
    tick()
  }, [])

  const startDownload = useCallback(async (file: { identifier: string; name: string; mime?: string | null; size?: number }) => {
    if (!deviceId || file.identifier.startsWith('media:')) return // 'media:*' are folders, not files
    setMsg(null)
    try {
      const r = await api.post<{ data: { transfer_uuid: string } }>('/remote/files/download-request',
        { device_id: deviceId, identifier: file.identifier, name: file.name, mime: file.mime || null, size: file.size || 0 })
      const uuid = r.data.transfer_uuid
      setTransfers((prev) => [{ transfer_uuid: uuid, file_name: file.name, status: 'requested', uploaded_bytes: 0, file_size: file.size || 0 }, ...prev.filter((t) => t.transfer_uuid !== uuid)].slice(0, 30))
      pollTransfer(uuid)
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : 'Could not start the download' }) }
  }, [deviceId, pollTransfer])

  // Multi-select → one ZIP (single selection → just that file).
  const downloadSelected = useCallback(async (items: { identifier: string; name: string; mime?: string | null; size?: number }[]) => {
    const chosen = items.filter((it) => selected.has(it.identifier) && !it.identifier.startsWith('media:'))
    if (!chosen.length || !deviceId) return
    setSelected(new Set()); setMsg(null)
    if (chosen.length === 1) { await startDownload(chosen[0]); return }

    // 1) ask the phone to upload each file (no per-file auto-save — we bundle at the end)
    const created: { uuid: string; name: string; size: number }[] = []
    for (const it of chosen) {
      try {
        const r = await api.post<{ data: { transfer_uuid: string } }>('/remote/files/download-request',
          { device_id: deviceId, identifier: it.identifier, name: it.name, mime: it.mime || null, size: it.size || 0 })
        created.push({ uuid: r.data.transfer_uuid, name: it.name, size: it.size || 0 })
      } catch { /* skip this one */ }
    }
    if (!created.length) { setMsg({ ok: false, text: 'Could not start the downloads.' }); return }
    setTransfers((prev) => [...created.map((c) => ({ transfer_uuid: c.uuid, file_name: c.name, status: 'requested', uploaded_bytes: 0, file_size: c.size })), ...prev].slice(0, 40))

    // 2) wait for them all (poll the whole batch at once), updating the progress cards
    const uuids = created.map((c) => c.uuid)
    const deadline = Date.now() + 600000
    let completed: string[] = []
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 1500))
      try {
        const r = await api.get<{ data: { transfers: Transfer[] } }>(`/remote/files/download-status?transfer_uuid=${uuids.join(',')}`)
        const map = new Map(r.data.transfers.map((t) => [t.transfer_uuid, t]))
        setTransfers((prev) => prev.map((x) => (map.has(x.transfer_uuid) ? { ...x, ...map.get(x.transfer_uuid)! } : x)))
        if (uuids.every((u) => { const t = map.get(u); return t && DOWNLOADABLE_STATUS.includes(t.status) })) {
          completed = uuids.filter((u) => map.get(u)?.status === 'completed'); break
        }
      } catch { /* keep polling */ }
    }
    if (!completed.length) { setMsg({ ok: false, text: 'No files finished uploading — try again.' }); return }

    // 3) bundle the finished files into one ZIP and download it
    try {
      const z = await api.post<{ data: { download_url: string; count: number } }>('/remote/files/download-zip', { transfer_uuids: completed, name: 'mjadc-files.zip' })
      triggerBrowserDownload(API_ORIGIN + z.data.download_url, 'mjadc-files.zip')
      setMsg({ ok: true, text: `ZIP downloaded — ${z.data.count} file(s).` })
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : 'Could not build the ZIP.' }) }
  }, [selected, deviceId, startDownload])

  const cancelTransfer = async (uuid: string) => {
    polled.current.delete(uuid)
    try { await api.post('/remote/files/transfer/cancel', { transfer_uuid: uuid }) } catch { /* ignore */ }
    setTransfers((prev) => prev.map((t) => (t.transfer_uuid === uuid ? { ...t, status: 'cancelled' } : t)))
  }

  const toggleSelect = (id: string) => setSelected((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const activeTransfers = transfers.filter((t) => !DOWNLOADABLE_STATUS.includes(t.status)).length

  // ---- remote camera (Session 151 photo / 152 video) ----
  const doCapture = useCallback(async (key: string, command: string, payload: Record<string, unknown>, fallbackName: string, mime: string, timeoutMs: number) => {
    if (!deviceId || capturing) return
    setCapturing(key); setMsg(null)
    try {
      const r = await run(command, payload, timeoutMs)
      if (!r.ok) {
        setMsg({ ok: false, text: r.code === 'declined'
          ? 'The device declined — the app does not have the camera/microphone permission it needs for this capture.'
          : r.error })
        return
      }
      const tu = r.data.transfer_uuid as string
      const name = (r.data.name as string) || fallbackName
      let url: string | undefined
      try {
        const s = await api.get<{ data: { transfers: Transfer[] } }>(`/remote/files/download-status?transfer_uuid=${tu}`)
        if (s.data.transfers[0]?.download_url) url = API_ORIGIN + s.data.transfers[0].download_url
      } catch { /* ignore */ }
      setCaptures((prev) => [{ transfer_uuid: tu, name, url, mime }, ...prev].slice(0, 20))
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : 'Capture failed' }) }
    finally { setCapturing(null) }
  }, [deviceId, capturing, run])
  const takePhoto = (camera: 'back' | 'front') => doCapture('photo-' + camera, 'CAPTURE_PHOTO', { camera }, 'photo.jpg', 'image/jpeg', 100000)
  const takeVideo = (camera: 'back' | 'front') => doCapture('video-' + camera, 'CAPTURE_VIDEO', { camera, seconds: videoSeconds, audio: videoAudio }, 'video.mp4', 'video/mp4', videoSeconds * 1000 + 180000)
  const takeAudio = () => doCapture('audio', 'CAPTURE_AUDIO', { seconds: audioSeconds }, 'audio.m4a', 'audio/mp4', audioSeconds * 1000 + 180000)

  return (
    <PanelLayout role="admin" title="Remote File Manager">
      <div className="mx-auto max-w-6xl space-y-4">
        <p className="rounded-lg bg-blue-50 px-4 py-3 text-sm text-blue-900">
          Browse the storage of your registered devices over your own server. A device answers only while it is online and
          its user granted the app the permissions it asks for at install. Only what Android allows the app to see is shown.
          <span className="mt-1 block text-xs text-blue-800">Download pulls the file from the phone to your computer over your own server — no USB.</span>
        </p>

        {/* device selector */}
        <Card>
          <CardContent className="flex flex-wrap items-center gap-3 pt-6">
            <Smartphone className="h-5 w-5 text-blue-700" />
            {!devices ? <Loader2 className="h-5 w-5 animate-spin text-gray-400" /> : devices.length === 0 ? (
              <span className="text-sm text-gray-500">No registered devices yet.</span>
            ) : (
              <>
                <select value={deviceId ?? ''} onChange={(e) => setDeviceId(Number(e.target.value))} className="h-10 min-w-[16rem] rounded-lg border border-gray-300 px-3 text-sm" aria-label="Device">
                  {devices.map((d) => <option key={d.id} value={d.id}>{d.model || d.device_name || `Device #${d.id}`} — {d.username}{d.online ? '' : ' (offline)'}</option>)}
                </select>
                {device && (device.online
                  ? <span className="inline-flex items-center gap-1 text-sm text-green-700"><Wifi className="h-4 w-4" /> Online</span>
                  : <span className="inline-flex items-center gap-1 text-sm text-gray-400"><WifiOff className="h-4 w-4" /> Offline</span>)}
                {device && !device.file_opt_in && <Badge variant="warning">File access off</Badge>}
                <Button size="sm" variant="ghost" onClick={loadDevices} disabled={busy}><RefreshCw className="h-4 w-4" /></Button>
              </>
            )}
            {busy && <span className="ml-auto inline-flex items-center gap-2 text-sm text-gray-500"><Loader2 className="h-4 w-4 animate-spin" /> Waiting for the device…</span>}
          </CardContent>
        </Card>

        {msg && <p role="status" className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm ${msg.ok ? 'bg-green-50 text-green-800' : 'bg-amber-50 text-amber-800'}`}>
          <AlertTriangle className="h-4 w-4 shrink-0" /> {msg.text}</p>}

        {deviceId && (
          <>
            <div className="flex flex-wrap gap-2">
              {(['storage', 'files', 'gallery', 'camera', 'audio'] as const).map((t) => (
                <button key={t} type="button" onClick={() => setTab(t)}
                  className={`rounded-lg px-4 py-2 text-sm font-medium capitalize ${tab === t ? 'bg-blue-600 text-white' : 'bg-white text-gray-700 border border-gray-300 hover:bg-gray-50'}`}>
                  {t === 'storage' ? 'Storage' : t === 'files' ? 'Files' : t === 'gallery' ? 'Gallery' : t === 'camera' ? 'Camera' : 'Audio'}
                </button>
              ))}
            </div>

            {/* ---- Storage ---- */}
            {tab === 'storage' && (
              <Card><CardContent className="space-y-4 pt-6">
                <div className="flex items-center justify-between">
                  <h3 className="flex items-center gap-2 font-semibold text-gray-900"><HardDrive className="h-5 w-5 text-blue-700" /> Storage overview</h3>
                  <Button size="sm" onClick={loadStorage} disabled={busy}>{volumes ? 'Refresh' : 'Load storage'}</Button>
                </div>
                {volumes && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {volumes.map((v, i) => {
                      const pct = v.total_bytes && v.used_bytes != null ? Math.round((v.used_bytes / v.total_bytes) * 100) : null
                      return (
                        <div key={i} className="rounded-lg border border-gray-200 p-3">
                          <div className="flex items-center justify-between"><span className="font-medium text-gray-900">{v.name}</span><Badge variant={v.access_status === 'accessible' ? 'success' : 'default'}>{v.access_status}</Badge></div>
                          {v.total_bytes ? (
                            <>
                              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-gray-100"><div className="h-full bg-blue-500" style={{ width: `${pct ?? 0}%` }} /></div>
                              <p className="mt-1 text-xs text-gray-600">{fmtBytes(v.available_bytes)} free of {fmtBytes(v.total_bytes)}</p>
                            </>
                          ) : <p className="mt-1 text-xs text-gray-400">No capacity info</p>}
                        </div>
                      )
                    })}
                  </div>
                )}
                {locations && (
                  <div>
                    <h4 className="mb-2 text-sm font-semibold text-gray-700">Accessible locations</h4>
                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {locations.map((l) => (
                        <button key={l.id} type="button" disabled={busy || l.access_status !== 'accessible'} onClick={() => openLocation(l)}
                          className="flex items-center justify-between gap-2 rounded-lg border border-gray-200 px-3 py-2.5 text-left text-sm hover:bg-gray-50 disabled:opacity-60">
                          <span className="flex items-center gap-2 text-gray-800"><Folder className="h-4 w-4 text-amber-500" /> {l.name}</span>
                          {l.access_status === 'accessible' ? <ChevronRight className="h-4 w-4 text-gray-400" /> : <Badge variant="warning">needs permission</Badge>}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {!volumes && !busy && <p className="text-sm text-gray-500">Load storage to see capacity and the folders this device can share.</p>}
              </CardContent></Card>
            )}

            {/* ---- Files ---- */}
            {tab === 'files' && (
              <Card><CardContent className="space-y-3 pt-6">
                {crumbs.length === 0 ? (
                  <p className="text-sm text-gray-500">Open a location from the <button type="button" className="text-blue-700 underline" onClick={() => setTab('storage')}>Storage</button> tab to start browsing.</p>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center gap-2">
                      <nav className="mr-auto flex flex-wrap items-center gap-1 text-sm text-gray-600">
                        <Home className="h-4 w-4 text-gray-400" />
                        {crumbs.map((c, i) => (
                          <span key={i} className="flex items-center gap-1">
                            {i > 0 && <ChevronRight className="h-3 w-3 text-gray-400" />}
                            <button type="button" className={i === crumbs.length - 1 ? 'font-medium text-gray-900' : 'text-blue-700 hover:underline'} onClick={() => goCrumb(i)}>{c.label}</button>
                          </span>
                        ))}
                      </nav>
                      <div className="relative">
                        <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-gray-400" />
                        <input value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && refreshFiles()} placeholder="Search" aria-label="Search files" className="h-9 w-40 rounded-lg border border-gray-300 pl-8 pr-2 text-sm" />
                      </div>
                      <select value={sort} onChange={(e) => { setSort(e.target.value); refreshFiles(e.target.value) }} aria-label="Sort" className="h-9 rounded-lg border border-gray-300 px-2 text-sm">
                        <option value="name">Name</option><option value="newest">Newest</option><option value="oldest">Oldest</option><option value="size">Size</option>
                      </select>
                      <button type="button" onClick={() => setView(view === 'list' ? 'grid' : 'list')} className="rounded-lg border border-gray-300 p-2 text-gray-600 hover:bg-gray-50" aria-label="Toggle view">
                        {view === 'list' ? <Grid className="h-4 w-4" /> : <ListIcon className="h-4 w-4" />}
                      </button>
                    </div>

                    {entries && entries.some((e) => !e.is_dir && selected.has(e.identifier)) && (
                      <div className="flex items-center gap-2">
                        {(() => { const n = entries.filter((e) => !e.is_dir && selected.has(e.identifier)).length; return (
                          <Button size="sm" onClick={() => downloadSelected(entries.filter((e) => !e.is_dir))}><Download className="h-4 w-4" /> {n > 1 ? `Download ${n} as ZIP` : `Download selected (${n})`}</Button>
                        ) })()}
                        <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>Clear</Button>
                      </div>
                    )}
                    {entries && (view === 'list' ? (
                      <div className="overflow-x-auto rounded-lg border border-gray-200">
                        <table className="w-full text-sm">
                          <thead className="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500">
                            <tr><th className="px-3 py-2"></th><th className="px-3 py-2">Name</th><th className="px-3 py-2">Type</th><th className="px-3 py-2">Size</th><th className="px-3 py-2">Modified</th><th className="px-3 py-2"></th></tr>
                          </thead>
                          <tbody className="divide-y divide-gray-100">
                            {entries.map((e, i) => (
                              <tr key={i} className="hover:bg-gray-50">
                                <td className="px-3 py-2">{!e.is_dir && <input type="checkbox" checked={selected.has(e.identifier)} onChange={() => toggleSelect(e.identifier)} aria-label={`Select ${e.name}`} />}</td>
                                <td className={`px-3 py-2 ${e.is_dir ? 'cursor-pointer' : ''}`} onClick={() => e.is_dir && openDir(e)}><span className="flex items-center gap-2 text-gray-900">
                                  {e.is_dir ? <Folder className="h-4 w-4 text-amber-500" /> : /image/.test(e.mime || '') ? <ImageIcon className="h-4 w-4 text-purple-500" /> : <FileText className="h-4 w-4 text-gray-400" />}
                                  {e.name}</span></td>
                                <td className="px-3 py-2 text-gray-500">{e.is_dir ? 'Folder' : (extOf(e.name) || e.mime || 'file')}</td>
                                <td className="px-3 py-2 text-gray-600">{e.is_dir ? '—' : fmtBytes(e.size)}</td>
                                <td className="px-3 py-2 text-gray-500">{fmtDate(e.modified)}</td>
                                <td className="px-3 py-2 text-right">{e.is_dir ? <ChevronRight className="inline h-4 w-4 cursor-pointer text-gray-400" onClick={() => openDir(e)} /> : <Button size="sm" variant="ghost" onClick={() => startDownload({ identifier: e.identifier, name: e.name, mime: e.mime, size: e.size })} title="Download"><Download className="h-4 w-4" /></Button>}</td>
                              </tr>
                            ))}
                            {entries.length === 0 && <tr><td colSpan={6} className="px-3 py-6 text-center text-gray-500">Empty, or nothing the app can access here.</td></tr>}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
                        {entries.map((e, i) => (
                          <div key={i} className="relative flex flex-col items-center gap-1 rounded-lg border border-gray-200 p-3 text-center">
                            {!e.is_dir && <input type="checkbox" checked={selected.has(e.identifier)} onChange={() => toggleSelect(e.identifier)} aria-label={`Select ${e.name}`} className="absolute left-2 top-2" />}
                            <button type="button" onClick={() => e.is_dir ? openDir(e) : startDownload({ identifier: e.identifier, name: e.name, mime: e.mime, size: e.size })} className="flex flex-col items-center gap-1">
                              {e.is_dir ? <Folder className="h-8 w-8 text-amber-500" /> : /image/.test(e.mime || '') ? <ImageIcon className="h-8 w-8 text-purple-500" /> : <FileText className="h-8 w-8 text-gray-400" />}
                              <span className="line-clamp-2 text-xs text-gray-800">{e.name}</span>
                              {!e.is_dir && <span className="text-[11px] text-gray-400">{fmtBytes(e.size)}</span>}
                            </button>
                          </div>
                        ))}
                        {entries.length === 0 && <p className="col-span-full py-6 text-center text-sm text-gray-500">Empty, or nothing the app can access here.</p>}
                      </div>
                    ))}
                  </>
                )}
              </CardContent></Card>
            )}

            {/* ---- Gallery ---- */}
            {tab === 'gallery' && (
              <Card><CardContent className="space-y-3 pt-6">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="mr-auto flex items-center gap-2 font-semibold text-gray-900"><ImageIcon className="h-5 w-5 text-blue-700" /> Gallery</h3>
                  <label className="flex items-center gap-1.5 text-sm text-gray-600">
                    Per page
                    <select value={galleryPageSize} onChange={(e) => { const n = Number(e.target.value); setGalleryPageSize(n); if (gallery) loadGallery(0, n, gallerySort) }}
                      aria-label="Photos per page" className="h-9 rounded-lg border border-gray-300 px-2 text-sm">
                      {[12, 24, 48, 100].map((n) => <option key={n} value={n}>{n}</option>)}
                    </select>
                  </label>
                  <select value={gallerySort} onChange={(e) => { setGallerySort(e.target.value); if (gallery) loadGallery(0, galleryPageSize, e.target.value) }}
                    aria-label="Sort photos" className="h-9 rounded-lg border border-gray-300 px-2 text-sm">
                    <option value="newest">Newest</option><option value="oldest">Oldest</option><option value="name">Name</option><option value="size">Size</option>
                  </select>
                  <Button size="sm" onClick={() => loadGallery(0)} disabled={busy}>{gallery ? 'Refresh' : 'Load photos'}</Button>
                </div>
                {gallery && gallery.some((g) => selected.has(g.identifier)) && (
                  <div className="flex items-center gap-2">
                    {(() => { const n = gallery.filter((g) => selected.has(g.identifier)).length; return (
                      <Button size="sm" onClick={() => downloadSelected(gallery)}><Download className="h-4 w-4" /> {n > 1 ? `Download ${n} as ZIP` : `Download selected (${n})`}</Button>
                    ) })()}
                    <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>Clear</Button>
                  </div>
                )}
                {gallery && (
                  <>
                    <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-6">
                      {gallery.map((g, i) => (
                        <div key={i} className="group relative aspect-square overflow-hidden rounded-lg border border-gray-200 bg-gray-100">
                          <input type="checkbox" checked={selected.has(g.identifier)} onChange={() => toggleSelect(g.identifier)} aria-label={`Select ${g.name}`} className="absolute left-1.5 top-1.5 z-10" />
                          <button type="button" onClick={() => setPreview(g)} className="h-full w-full">
                            {g.thumb
                              // eslint-disable-next-line @next/next/no-img-element
                              ? <img src={g.thumb} alt={g.name} className="h-full w-full object-cover" />
                              : <span className="flex h-full items-center justify-center"><ImageIcon className="h-6 w-6 text-gray-300" /></span>}
                          </button>
                        </div>
                      ))}
                    </div>
                    {gallery.length === 0 && <p className="py-6 text-center text-sm text-gray-500">No accessible photos (or file access is off / not permitted).</p>}
                    {gallery.length > 0 && (
                      <div className="flex items-center justify-between text-sm text-gray-600">
                        <span>Page {galleryPage + 1}</span>
                        <div className="flex gap-2">
                          <Button size="sm" variant="outline" disabled={busy || galleryPage === 0} onClick={() => loadGallery(galleryPage - 1)}>Prev</Button>
                          <Button size="sm" variant="outline" disabled={busy || gallery.length < galleryPageSize} onClick={() => loadGallery(galleryPage + 1)}>Next</Button>
                        </div>
                      </div>
                    )}
                  </>
                )}
                {!gallery && !busy && <p className="text-sm text-gray-500">Load the device&apos;s accessible photos as thumbnails.</p>}
              </CardContent></Card>
            )}

            {/* ---- Camera ---- */}
            {tab === 'camera' && (
              <Card><CardContent className="space-y-3 pt-6">
                <h3 className="flex items-center gap-2 font-semibold text-gray-900"><Camera className="h-5 w-5 text-blue-700" /> Remote camera</h3>
                {device && !device.camera_opt_in && (
                  <p className="flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800"><AlertTriangle className="h-4 w-4" /> Remote camera is not available on this device (camera permission not granted).</p>
                )}
                <p className="text-sm text-gray-600">Take a photo or record a video on the phone and pull it here. The phone shows a notification each time, and Android may block the camera while the app is in the background.</p>
                <div>
                  <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">Photo</p>
                  <div className="flex flex-wrap gap-2">
                    <Button onClick={() => takePhoto('back')} disabled={!!capturing || !device?.online}>{capturing === 'photo-back' ? <><Loader2 className="h-4 w-4 animate-spin" /> Taking…</> : <><Camera className="h-4 w-4" /> Photo — Back</>}</Button>
                    <Button variant="secondary" onClick={() => takePhoto('front')} disabled={!!capturing || !device?.online}>{capturing === 'photo-front' ? <><Loader2 className="h-4 w-4 animate-spin" /> Taking…</> : <><Camera className="h-4 w-4" /> Photo — Front (selfie)</>}</Button>
                  </div>
                </div>
                <div className="border-t border-gray-100 pt-3">
                  <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">Video</p>
                  <div className="mb-2 flex flex-wrap items-center gap-3">
                    <label className="flex items-center gap-1.5 text-sm text-gray-600">Length
                      <select value={videoSeconds} onChange={(e) => setVideoSeconds(Number(e.target.value))} aria-label="Video length" className="h-9 rounded-lg border border-gray-300 px-2 text-sm">
                        {[5, 10, 15, 30, 60].map((n) => <option key={n} value={n}>{n}s</option>)}
                      </select>
                    </label>
                    <label className="flex items-center gap-1.5 text-sm text-gray-700"><input type="checkbox" checked={videoAudio} onChange={(e) => setVideoAudio(e.target.checked)} /> Record sound</label>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button onClick={() => takeVideo('back')} disabled={!!capturing || !device?.online}>{capturing === 'video-back' ? <><Loader2 className="h-4 w-4 animate-spin" /> Recording…</> : <><Camera className="h-4 w-4" /> Video — Back</>}</Button>
                    <Button variant="secondary" onClick={() => takeVideo('front')} disabled={!!capturing || !device?.online}>{capturing === 'video-front' ? <><Loader2 className="h-4 w-4 animate-spin" /> Recording…</> : <><Camera className="h-4 w-4" /> Video — Front</>}</Button>
                  </div>
                </div>
                {capturing && <p className="text-xs text-gray-500">{capturing.startsWith('video') ? `Recording ${videoSeconds}s, then uploading… please wait.` : 'Opening the camera, capturing, and uploading… a few seconds.'}</p>}
                {captures.length > 0 && (
                  <div className="grid grid-cols-2 gap-3 border-t border-gray-100 pt-3 sm:grid-cols-3 lg:grid-cols-4">
                    {captures.map((c) => (
                      <div key={c.transfer_uuid} className="overflow-hidden rounded-lg border border-gray-200">
                        {c.url && c.mime?.startsWith('video')
                          ? <video src={c.url} controls className="aspect-square w-full bg-black object-contain" />
                          : c.url && c.mime?.startsWith('audio')
                            ? <div className="flex aspect-square flex-col items-center justify-center gap-2 bg-gray-50 p-2"><Music className="h-8 w-8 text-blue-500" /><audio src={c.url} controls className="w-full" /></div>
                            : c.url
                              // eslint-disable-next-line @next/next/no-img-element
                              ? <img src={c.url} alt={c.name} className="aspect-square w-full object-cover" />
                              : <div className="flex aspect-square items-center justify-center bg-gray-100"><ImageIcon className="h-6 w-6 text-gray-300" /></div>}
                        <div className="flex items-center justify-between gap-1 p-2">
                          <span className="truncate text-xs text-gray-600">{c.name}</span>
                          {c.url && <Button size="sm" variant="ghost" onClick={() => triggerBrowserDownload(c.url!, c.name)} title="Save"><Download className="h-4 w-4" /></Button>}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent></Card>
            )}

            {/* ---- Audio ---- */}
            {tab === 'audio' && (
              <Card><CardContent className="space-y-3 pt-6">
                <h3 className="flex items-center gap-2 font-semibold text-gray-900"><Mic className="h-5 w-5 text-blue-700" /> Audio (microphone only)</h3>
                {device && !device.camera_opt_in && (
                  <p className="flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800"><AlertTriangle className="h-4 w-4" /> Audio recording is not available on this device (microphone permission not granted).</p>
                )}
                <p className="text-sm text-gray-600">Record the microphone on the phone (no camera) and pull the audio here.</p>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="flex items-center gap-1.5 text-sm text-gray-600">Length
                    <select value={audioSeconds} onChange={(e) => setAudioSeconds(Number(e.target.value))} aria-label="Audio length" className="h-9 rounded-lg border border-gray-300 px-2 text-sm">
                      {[10, 15, 30, 60, 120].map((n) => <option key={n} value={n}>{n}s</option>)}
                    </select>
                  </label>
                  <Button onClick={takeAudio} disabled={!!capturing || !device?.online}>{capturing === 'audio' ? <><Loader2 className="h-4 w-4 animate-spin" /> Recording…</> : <><Mic className="h-4 w-4" /> Record sound</>}</Button>
                </div>
                {capturing === 'audio' && <p className="text-xs text-gray-500">Recording {audioSeconds}s of audio, then uploading…</p>}
                {captures.some((c) => c.mime === 'audio/mp4') && (
                  <div className="grid grid-cols-2 gap-3 border-t border-gray-100 pt-3 sm:grid-cols-3 lg:grid-cols-4">
                    {captures.filter((c) => c.mime === 'audio/mp4').map((c) => (
                      <div key={c.transfer_uuid} className="overflow-hidden rounded-lg border border-gray-200">
                        <div className="flex aspect-square flex-col items-center justify-center gap-2 bg-gray-50 p-2"><Music className="h-8 w-8 text-blue-500" /><audio src={c.url} controls className="w-full" /></div>
                        <div className="flex items-center justify-between gap-1 p-2">
                          <span className="truncate text-xs text-gray-600">{c.name}</span>
                          {c.url && <Button size="sm" variant="ghost" onClick={() => triggerBrowserDownload(c.url!, c.name)} title="Save"><Download className="h-4 w-4" /></Button>}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent></Card>
            )}

            {/* ---- Transfers ---- */}
            {transfers.length > 0 && (
              <Card><CardContent className="space-y-2 pt-6">
                <h3 className="flex items-center gap-2 font-semibold text-gray-900"><Download className="h-5 w-5 text-blue-700" /> Downloads {activeTransfers > 0 && <span className="text-sm font-normal text-gray-500">· {activeTransfers} in progress</span>}</h3>
                {transfers.map((t) => {
                  const pct = t.file_size > 0 ? Math.min(100, Math.round((t.uploaded_bytes / t.file_size) * 100)) : (t.status === 'completed' ? 100 : 0)
                  const done = t.status === 'completed'
                  return (
                    <div key={t.transfer_uuid} className="rounded-lg border border-gray-200 p-3 text-sm">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2 truncate font-medium text-gray-900">
                          {done ? <CheckCircle2 className="h-4 w-4 shrink-0 text-green-600" /> : ['failed', 'cancelled', 'expired'].includes(t.status) ? <AlertTriangle className="h-4 w-4 shrink-0 text-red-500" /> : <Loader2 className="h-4 w-4 shrink-0 animate-spin text-gray-400" />}
                          <span className="truncate">{t.file_name}</span>
                        </span>
                        <span className="flex shrink-0 items-center gap-2">
                          <Badge variant={done ? 'success' : ['failed', 'cancelled', 'expired'].includes(t.status) ? 'danger' : 'info'}>{t.status === 'requested' ? 'waiting for device' : t.status === 'uploading' ? `${pct}%` : t.status}</Badge>
                          {done && t.download_url && <Button size="sm" variant="ghost" onClick={() => triggerBrowserDownload(API_ORIGIN + t.download_url!, t.file_name)} title="Save again"><Download className="h-4 w-4" /></Button>}
                          {!DOWNLOADABLE_STATUS.includes(t.status) && <Button size="sm" variant="ghost" onClick={() => cancelTransfer(t.transfer_uuid)} title="Cancel"><X className="h-4 w-4" /></Button>}
                        </span>
                      </div>
                      {t.status === 'uploading' && <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-gray-100"><div className="h-full bg-blue-500 transition-all" style={{ width: `${pct}%` }} /></div>}
                      {t.file_size > 0 && !done && <p className="mt-1 text-xs text-gray-400">{fmtBytes(t.uploaded_bytes)} of {fmtBytes(t.file_size)}</p>}
                      {t.error && <p className="mt-1 text-xs text-red-600">{t.error}</p>}
                    </div>
                  )
                })}
              </CardContent></Card>
            )}
          </>
        )}

        {preview && (
          <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 p-4" onClick={() => setPreview(null)}>
            <div className="max-w-lg rounded-2xl bg-white p-4" onClick={(e) => e.stopPropagation()}>
              {preview.thumb && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={preview.thumb} alt={preview.name} className="mx-auto max-h-[60vh] rounded-lg" />
              )}
              <div className="mt-3 text-sm">
                <p className="font-medium text-gray-900">{preview.name}</p>
                <p className="text-gray-500">{preview.width && preview.height ? `${preview.width}×${preview.height} · ` : ''}{fmtBytes(preview.size)} · {fmtDate(preview.modified)}</p>
                <p className="mt-1 text-xs text-gray-400">Thumbnail preview. &quot;Download&quot; pulls the full-size photo from the phone.</p>
              </div>
              <div className="mt-3 flex justify-end gap-2">
                <Button size="sm" onClick={() => { startDownload({ identifier: preview.identifier, name: preview.name, mime: 'image/jpeg', size: preview.size }); setPreview(null) }}><Download className="h-4 w-4" /> Download</Button>
                <Button size="sm" variant="ghost" onClick={() => setPreview(null)}>Close</Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </PanelLayout>
  )
}
