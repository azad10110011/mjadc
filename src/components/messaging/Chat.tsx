'use client'

// Student ↔ Teacher messaging building blocks (Session 27).
//  ChatView  — one conversation: messages + (for participants) the composer; polls for new messages.
//              mode="admin" shows removed messages too and lets admin remove any message (no composer).
//  Composer  — text, photo (camera / gallery), video (record / gallery) and voice messages.
// Message files are private: they are fetched with the login token and shown from a blob URL.

import { useCallback, useEffect, useRef, useState } from 'react'
import { Ban, Camera, ImageIcon, Loader2, Mic, Paperclip, Phone, Play, Send, Trash2, Video, X } from 'lucide-react'
import { useCalls } from '@/components/calls/CallProvider'
import { API_BASE, api } from '@/lib/api'
import { compressImage } from '@/lib/imageCompress'
import { AuthImage, ImageViewer } from '@/components/media/PrivateImages'

export interface ChatMessage {
  id: number
  thread_id: number
  sender_user_id: number
  sender_role: 'student' | 'teacher' | 'staff'
  kind: 'text' | 'image' | 'video' | 'audio'
  body: string | null
  has_file: boolean
  mime: string | null
  size: number | null
  duration: number | null
  created_at: string
  deleted: boolean
  deleted_at?: string
}

export const MSG_LIMIT_MB = { image: 8, video: 25, audio: 10 }
type Limits = { image: number; video: number }

// Photo / video limits are set by the admin (Messages › Settings) per side (teacher / student).
// Fetched once per page load from /messages/status; the server enforces them again on upload.
let limitsReq: Promise<Limits> | null = null
function loadLimits(): Promise<Limits> {
  limitsReq ??= api.get<{ data: { limits?: Partial<Limits>; server_max_mb?: number } }>('/messages/status')
    .then((r) => {
      const cap = Number(r.data.server_max_mb) || 0
      const eff = (v: unknown, d: number) => {
        const n = Number(v) > 0 ? Number(v) : d
        return cap > 0 ? Math.min(n, cap) : n
      }
      return { image: eff(r.data.limits?.image, MSG_LIMIT_MB.image), video: eff(r.data.limits?.video, MSG_LIMIT_MB.video) }
    })
    .catch(() => { limitsReq = null; return { image: MSG_LIMIT_MB.image, video: MSG_LIMIT_MB.video } })
  return limitsReq
}
function useMsgLimits(): Limits {
  const [l, setL] = useState<Limits>({ image: MSG_LIMIT_MB.image, video: MSG_LIMIT_MB.video })
  useEffect(() => { let live = true; void loadLimits().then((v) => { if (live) setL(v) }); return () => { live = false } }, [])
  return l
}
const fmtLimit = (mb: number) => `${Number(mb.toFixed(1))} MB`
const MAX_VOICE_SECONDS = 180
const POLL_MS = 8000
const MAX_TEXT = 2000

const parseDate = (s: string) => new Date(s.replace(' ', 'T'))
export const fmtTime = (s: string) => {
  const d = parseDate(s)
  return isNaN(d.getTime()) ? s : d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
}
export const fmtWhen = (s: string | null) => {
  if (!s) return ''
  const d = parseDate(s)
  if (isNaN(d.getTime())) return s
  const today = new Date()
  return d.toDateString() === today.toDateString()
    ? d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}
const fmtDay = (s: string) => {
  const d = parseDate(s)
  return isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
}
const fmtDur = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`
const fmtMb = (b: number) => `${(b / 1024 / 1024).toFixed(1)} MB`

/** Upload with progress (fetch can't report upload progress). Resolves with the parsed JSON body. */
export function uploadWithProgress<T>(endpoint: string, fd: FormData, onProgress: (pct: number) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', `${API_BASE}${endpoint}`)
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`)
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(Math.round((e.loaded * 100) / e.total)) }
    xhr.onload = () => {
      let j: { message?: string; errors?: unknown } | null = null
      try { j = JSON.parse(xhr.responseText) } catch { j = null }
      if (xhr.status >= 200 && xhr.status < 300) { resolve(j as T); return }
      if (xhr.status === 413) { reject(new Error('This file is too large for the server.')); return }
      const errs = j?.errors
      const detail = errs && typeof errs === 'object' ? Object.values(errs as Record<string, unknown>).filter((x) => typeof x === 'string').join('; ') : ''
      reject(new Error(detail || j?.message || `HTTP ${xhr.status}`))
    }
    xhr.onerror = () => reject(new Error('Network error — check your connection and try again.'))
    xhr.send(fd)
  })
}

/** Fetch a private message file and expose it as an object URL (only when `load` is true). */
function useAuthBlobUrl(path: string, load: boolean) {
  const [url, setUrl] = useState<string | null>(null)
  const [err, setErr] = useState(false)
  useEffect(() => {
    if (!load) return
    let alive = true
    let made: string | null = null
    const token = localStorage.getItem('token')
    fetch(`${API_BASE}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
      .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.blob() })
      .then((b) => { if (!alive) return; made = URL.createObjectURL(b); setUrl(made) })
      .catch(() => { if (alive) setErr(true) })
    return () => { alive = false; if (made) URL.revokeObjectURL(made) }
  }, [path, load])
  return { url, err }
}

/** Video / voice: nothing is downloaded until the user taps play (saves mobile data). */
function MediaBlock({ m, mine }: { m: ChatMessage; mine: boolean }) {
  const [load, setLoad] = useState(false)
  const { url, err } = useAuthBlobUrl(`/messages/file/${m.id}`, load)
  const isVideo = m.kind === 'video'
  if (err) return <p className="text-xs opacity-80">Could not load the {isVideo ? 'video' : 'voice message'}.</p>
  if (url) {
    return isVideo
      ? <video src={url} controls autoPlay playsInline className="max-h-80 w-full max-w-xs rounded-lg bg-black" />
      : <audio src={url} controls autoPlay className="w-64 max-w-full" />
  }
  return (
    <button type="button" onClick={() => setLoad(true)}
      className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium ${mine ? 'bg-white/20 text-white' : 'bg-gray-100 text-gray-800'}`}>
      {load ? <Loader2 className="h-5 w-5 animate-spin" /> : <Play className="h-5 w-5" />}
      {isVideo ? <><Video className="h-4 w-4" /> Video</> : <><Mic className="h-4 w-4" /> Voice message</>}
      <span className="text-xs opacity-75">
        {m.duration ? fmtDur(m.duration) : ''}{m.duration && m.size ? ' · ' : ''}{m.size ? fmtMb(m.size) : ''}
      </span>
    </button>
  )
}

function Bubble({ m, mine, label, admin, onRemove, onOpenImage }: {
  m: ChatMessage; mine: boolean; label?: string; admin?: boolean
  onRemove?: (m: ChatMessage) => void; onOpenImage: (m: ChatMessage) => void
}) {
  const removed = m.deleted
  return (
    <div className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
      <div className={`group relative max-w-[85%] rounded-2xl px-3 py-2 shadow-sm sm:max-w-[70%] ${
        removed ? 'border border-dashed border-gray-300 bg-gray-50 text-gray-500'
          : mine ? 'rounded-br-sm bg-blue-600 text-white' : 'rounded-bl-sm bg-white text-gray-900'}`}>
        {label && <p className={`mb-0.5 text-[11px] font-semibold ${mine && !removed ? 'text-blue-100' : 'text-gray-500'}`}>{label}</p>}
        {removed ? (
          <div className="text-sm">
            <p className="flex items-center gap-1 italic"><Ban className="h-3.5 w-3.5" /> Message removed by admin</p>
            {admin && (m.body || m.kind !== 'text') && (
              <p className="mt-1 text-xs text-gray-400">Was: [{m.kind}] {m.body || ''}</p>
            )}
          </div>
        ) : (
          <div className="space-y-1.5">
            {m.kind === 'image' && m.has_file && (
              <AuthImage path={`/messages/file/${m.id}`} alt="Photo" className="max-h-72 w-full max-w-xs rounded-lg" onClick={() => onOpenImage(m)} />
            )}
            {(m.kind === 'video' || m.kind === 'audio') && m.has_file && <MediaBlock m={m} mine={mine} />}
            {m.body && <p className="chat-text whitespace-pre-wrap break-words text-[15px] leading-6">{m.body}</p>}
          </div>
        )}
        <div className={`mt-0.5 flex items-center justify-end gap-2 text-[10px] ${mine && !removed ? 'text-blue-100' : 'text-gray-400'}`}>
          {fmtTime(m.created_at)}
          {admin && !removed && onRemove && (
            <button type="button" onClick={() => onRemove(m)} title="Remove this message"
              className={`rounded p-0.5 ${mine ? 'hover:bg-white/20' : 'hover:bg-red-50'} text-red-500`}>
              <Trash2 className={`h-3.5 w-3.5 ${mine ? 'text-red-100' : ''}`} />
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

// ------------------------------------------------------------------ composer

export type SendFn = (fd: FormData, label: string) => Promise<void>

function pickVoiceMime(): string {
  if (typeof MediaRecorder === 'undefined') return ''
  const list = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/aac']
  return list.find((t) => MediaRecorder.isTypeSupported?.(t)) || ''
}
const voiceExt = (mime: string) => (mime.includes('mp4') ? 'm4a' : mime.includes('ogg') ? 'ogg' : mime.includes('aac') ? 'aac' : 'webm')

export function Composer({ onSend, busy, progress }: { onSend: SendFn; busy: boolean; progress: string }) {
  // The message box is UNCONTROLLED (Session 31): React never rewrites its value while someone types, so
  // Android keyboards (Bangla: Gboard, Ridmik, Avro…) keep their composition intact and typing stays smooth.
  // React only learns whether the box is empty (to swap the Mic / Send button).
  const input = useRef<HTMLTextAreaElement>(null)
  const [hasText, setHasText] = useState(false)
  const readText = () => (input.current?.value || '').trim()
  const clearText = () => {
    const el = input.current
    if (el) { el.value = ''; el.style.height = '' }
    setHasText(false)
  }
  // Session 38b: while the keyboard is still composing a word (Bangla phonetic: Gboard, Ridmik, Avro…)
  // the page must not change at all — no Mic→Send swap, no growing box. Some Android keyboards answer any
  // change near the box by holding the whole word until Space. Catch up when the word is finished.
  const composing = useRef(false)
  const onInput = (el: HTMLTextAreaElement) => {
    if (composing.current) return
    const has = el.value.trim() !== ''
    setHasText((v) => (v === has ? v : has)) // re-render only when empty ↔ not empty changes
    // grow with the text up to the max height (no React state involved)
    // only GROW while typing (never collapse to 'auto' mid-word: that relayout can disturb the keyboard);
    // the box shrinks back when the message is sent/cleared
    if (el.scrollHeight > el.clientHeight && el.clientHeight < 128) el.style.height = `${Math.min(el.scrollHeight + 2, 128)}px`
  }
  const limits = useMsgLimits()
  const [menu, setMenu] = useState(false)
  const [err, setErr] = useState('')
  const [rec, setRec] = useState<{ seconds: number } | null>(null)
  const recRef = useRef<{ mr: MediaRecorder; stream: MediaStream; chunks: Blob[]; start: number; cancel: boolean; timer: number } | null>(null)
  const photoCam = useRef<HTMLInputElement>(null)
  const photoGal = useRef<HTMLInputElement>(null)
  const videoCam = useRef<HTMLInputElement>(null)
  const videoGal = useRef<HTMLInputElement>(null)

  const sendText = async () => {
    const body = readText()
    if (!body || busy) return
    if (body.length > MAX_TEXT) { setErr(`Message is too long (${body.length} characters, max ${MAX_TEXT}). Please split it.`); return }
    const fd = new FormData()
    fd.append('kind', 'text'); fd.append('body', body)
    setErr('')
    try { await onSend(fd, 'Sending…'); clearText() } catch (e) { setErr(e instanceof Error ? e.message : 'Could not send') }
  }

  const sendFile = async (kind: 'image' | 'video', files: FileList | null, input: HTMLInputElement | null) => {
    setMenu(false)
    const list = files ? Array.from(files) : []
    if (input) input.value = ''
    if (!list.length) return
    setErr('')
    let caption = readText().slice(0, MAX_TEXT)
    for (const raw of list) {
      let file = raw
      if (kind === 'image') {
        try { file = await compressImage(raw, 1800, 0.85) } catch { /* send as is */ }
        // admin may set a small photo limit: try once more, smaller and stronger
        if (file.size > limits.image * 1024 * 1024) {
          try { file = await compressImage(raw, 1280, 0.7) } catch { /* keep the first result */ }
        }
      }
      if (file.size > limits[kind] * 1024 * 1024) {
        setErr(`${kind === 'video' ? 'Video' : 'Photo'} is ${fmtMb(file.size)} — the limit is ${fmtLimit(limits[kind])}.${kind === 'video' ? ' Record a shorter video.' : ''}`)
        return
      }
      const fd = new FormData()
      fd.append('kind', kind); fd.append('file', file)
      if (caption) fd.append('body', caption)
      if (kind === 'video') {
        const dur = await videoDuration(file)
        if (dur) fd.append('duration', String(Math.round(dur)))
      }
      try {
        await onSend(fd, kind === 'video' ? 'Sending video' : 'Sending photo')
        if (caption) { clearText(); caption = '' }
      } catch (e) { setErr(e instanceof Error ? e.message : 'Could not send'); return }
    }
  }

  const startVoice = async () => {
    setErr('')
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setErr('Voice recording is not supported on this device or browser.')
      return
    }
    let stream: MediaStream
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }) }
    catch { setErr('Microphone permission is needed to record a voice message.'); return }
    const mime = pickVoiceMime()
    const mr = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream)
    const state = { mr, stream, chunks: [] as Blob[], start: Date.now(), cancel: false, timer: 0 }
    mr.ondataavailable = (e) => { if (e.data.size) state.chunks.push(e.data) }
    mr.onstop = async () => {
      window.clearInterval(state.timer)
      stream.getTracks().forEach((t) => t.stop())
      recRef.current = null
      setRec(null)
      if (state.cancel) return
      const seconds = Math.max(1, Math.round((Date.now() - state.start) / 1000))
      const type = (mr.mimeType || mime || 'audio/webm').split(';')[0]
      const blob = new Blob(state.chunks, { type })
      if (blob.size < 500) { setErr('The recording was empty — hold on a moment longer.'); return }
      const fd = new FormData()
      fd.append('kind', 'audio')
      fd.append('file', new File([blob], `voice.${voiceExt(type)}`, { type }))
      fd.append('duration', String(seconds))
      try { await onSend(fd, 'Sending voice message') } catch (e) { setErr(e instanceof Error ? e.message : 'Could not send') }
    }
    state.timer = window.setInterval(() => {
      const s = Math.round((Date.now() - state.start) / 1000)
      setRec({ seconds: s })
      if (s >= MAX_VOICE_SECONDS && mr.state === 'recording') mr.stop()
    }, 250)
    recRef.current = state
    mr.start()
    setRec({ seconds: 0 })
  }
  const stopVoice = (cancel: boolean) => {
    const r = recRef.current
    if (!r) return
    r.cancel = cancel
    if (r.mr.state === 'recording') r.mr.stop()
  }
  // stop the microphone if the page is left while recording
  useEffect(() => () => {
    const r = recRef.current
    if (r) { r.cancel = true; try { r.mr.stop() } catch { /* already stopped */ } r.stream.getTracks().forEach((t) => t.stop()) }
  }, [])

  const item = 'flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-gray-800 hover:bg-gray-50'
  return (
    <div className="border-t border-gray-200 bg-white p-2">
      {err && <p role="alert" className="mb-2 rounded-lg bg-red-50 px-3 py-1.5 text-xs text-red-700">{err}</p>}
      {progress && <p className="mb-2 flex items-center gap-2 px-1 text-xs text-blue-700"><Loader2 className="h-3.5 w-3.5 animate-spin" /> {progress}</p>}
      {rec ? (
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => stopVoice(true)} aria-label="Cancel recording" className="rounded-full p-2.5 text-red-600 hover:bg-red-50"><Trash2 className="h-5 w-5" /></button>
          <div className="flex flex-1 items-center gap-2 rounded-full bg-red-50 px-4 py-2.5 text-sm text-red-700">
            <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-red-600" />
            Recording {fmtDur(rec.seconds)} <span className="text-xs text-red-400">/ {fmtDur(MAX_VOICE_SECONDS)}</span>
          </div>
          <button type="button" onClick={() => stopVoice(false)} aria-label="Send voice message" className="rounded-full bg-blue-600 p-3 text-white hover:bg-blue-700"><Send className="h-5 w-5" /></button>
        </div>
      ) : (
        <div className="relative flex items-end gap-1.5">
          <button type="button" onClick={() => setMenu((v) => !v)} disabled={busy} aria-label="Attach photo or video"
            className="rounded-full p-2.5 text-gray-600 hover:bg-gray-100 disabled:opacity-50"><Paperclip className="h-5 w-5" /></button>
          {menu && (
            <div className="absolute bottom-12 left-0 z-20 w-56 overflow-hidden rounded-xl border border-gray-200 bg-white py-1 shadow-lg">
              <button type="button" className={item} onClick={() => photoCam.current?.click()}><Camera className="h-4 w-4 text-blue-600" /> Take photo</button>
              <button type="button" className={item} onClick={() => photoGal.current?.click()}><ImageIcon className="h-4 w-4 text-blue-600" /> Photo from gallery</button>
              <button type="button" className={item} onClick={() => videoCam.current?.click()}><Video className="h-4 w-4 text-purple-600" /> Record video</button>
              <button type="button" className={item} onClick={() => videoGal.current?.click()}><Video className="h-4 w-4 text-purple-600" /> Video from gallery</button>
              <p className="border-t border-gray-100 px-4 py-1.5 text-[11px] text-gray-400">Photo up to {fmtLimit(limits.image)} · video up to {fmtLimit(limits.video)}. Text in the box is sent as the caption.</p>
            </div>
          )}
          {/* no maxLength (it breaks Bangla composition on Android). Do NOT add spellCheck={false} /
              autoComplete="off": Android then tells the keyboard "no suggestions" and Gboard/Ridmik/Avro
              hold each Bangla word in the keyboard until Space (Session 31b). */}
          <textarea ref={input} defaultValue="" onInput={(e) => onInput(e.currentTarget)} rows={1} placeholder="Write a message…"
            onCompositionStart={() => { composing.current = true }}
            onCompositionEnd={(e) => { composing.current = false; onInput(e.currentTarget) }}
            onBlur={(e) => { composing.current = false; onInput(e.currentTarget) }}
            aria-label="Message"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !('ontouchstart' in window)) { e.preventDefault(); void sendText() }
            }}
            className="chat-text max-h-32 min-h-[44px] flex-1 resize-none overflow-y-auto rounded-2xl border border-gray-300 px-4 py-2.5 text-[15px] leading-6 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500" />
          {hasText ? (
            <button type="button" onClick={() => void sendText()} disabled={busy} aria-label="Send"
              className="rounded-full bg-blue-600 p-3 text-white hover:bg-blue-700 disabled:opacity-50"><Send className="h-5 w-5" /></button>
          ) : (
            <button type="button" onClick={() => void (readText() ? sendText() : startVoice())} disabled={busy} aria-label="Record voice message"
              className="rounded-full bg-blue-600 p-3 text-white hover:bg-blue-700 disabled:opacity-50"><Mic className="h-5 w-5" /></button>
          )}
          <input ref={photoCam} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void sendFile('image', e.target.files, e.target)} />
          <input ref={photoGal} type="file" accept="image/*" multiple className="hidden" onChange={(e) => void sendFile('image', e.target.files, e.target)} />
          <input ref={videoCam} type="file" accept="video/*" capture="environment" className="hidden" onChange={(e) => void sendFile('video', e.target.files, e.target)} />
          <input ref={videoGal} type="file" accept="video/*" className="hidden" onChange={(e) => void sendFile('video', e.target.files, e.target)} />
        </div>
      )}
    </div>
  )
}

function videoDuration(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    try {
      const v = document.createElement('video')
      const url = URL.createObjectURL(file)
      const done = (d: number | null) => { URL.revokeObjectURL(url); resolve(d) }
      v.preload = 'metadata'
      v.onloadedmetadata = () => done(Number.isFinite(v.duration) ? v.duration : null)
      v.onerror = () => done(null)
      setTimeout(() => done(null), 4000)
      v.src = url
    } catch { resolve(null) }
  })
}

// ------------------------------------------------------------------ conversation view

interface ParticipantPayload {
  thread: { id: number; subject: string | null; my_side: 'student' | 'teacher'; other_name: string; type?: 'st' | 'staff' }
  messages: ChatMessage[]
  can_send: boolean
  frozen_reason: string | null
}
interface AdminPayload {
  thread: { id: number; subject: string | null; type?: 'st' | 'staff'; student: { user_id: number; name: string }; teacher: { user_id: number; name: string } }
  messages: ChatMessage[]
}

export function ChatView({ threadId, myUserId, mode = 'participant', header, onActivity }: {
  threadId: number
  myUserId: number
  mode?: 'participant' | 'admin'
  /** extra content for the header row (e.g. a back button or admin actions) */
  header?: (info: { title: string; subtitle: string }) => React.ReactNode
  /** called after messages were read or sent, so the inbox can refresh unread counts */
  onActivity?: () => void
}) {
  const [msgs, setMsgs] = useState<ChatMessage[]>([])
  const [title, setTitle] = useState('')
  const [subtitle, setSubtitle] = useState('')
  const [canSend, setCanSend] = useState(true)
  const [frozen, setFrozen] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState('')
  const [viewing, setViewing] = useState<ChatMessage | null>(null)
  // Session 40: audio / video call buttons (participants only, when admin allows that call type)
  const calls = useCalls()
  const [threadType, setThreadType] = useState<'st' | 'staff' | null>(null)
  // admin view of a staff ↔ staff conversation: right side = the second person, labels = names
  const [staffPair, setStaffPair] = useState<AdminPayload['thread'] | null>(null)
  const lastId = useRef(0)
  const box = useRef<HTMLDivElement>(null)
  const stick = useRef(true)

  const scrollDown = () => requestAnimationFrame(() => { if (box.current) box.current.scrollTop = box.current.scrollHeight })

  const merge = useCallback((incoming: ChatMessage[], replace: boolean) => {
    setMsgs((prev) => {
      const map = new Map<number, ChatMessage>(replace ? [] : prev.map((m) => [m.id, m]))
      for (const m of incoming) map.set(m.id, m)
      const out = Array.from(map.values()).sort((a, b) => a.id - b.id)
      lastId.current = out.length ? out[out.length - 1].id : 0
      return out
    })
  }, [])

  // first load of the conversation (state is only set inside the promise callbacks)
  useEffect(() => {
    let alive = true
    lastId.current = 0
    const req = mode === 'admin'
      ? api.get<{ data: AdminPayload }>(`/admin/messages/threads/${threadId}`).then((r) => {
        if (!alive) return
        setTitle(`${r.data.thread.student.name} ↔ ${r.data.thread.teacher.name}`)
        setSubtitle(r.data.thread.type === 'staff' ? 'Teacher / staff conversation' : r.data.thread.subject || '')
        setStaffPair(r.data.thread.type === 'staff' ? r.data.thread : null)
        merge(r.data.messages, true)
      })
      : api.get<{ data: ParticipantPayload }>(`/messages/threads/${threadId}`).then((r) => {
        if (!alive) return
        setTitle(r.data.thread.other_name)
        setSubtitle(r.data.thread.subject || '')
        setThreadType(r.data.thread.type || 'st')
        setCanSend(r.data.can_send)
        setFrozen(r.data.frozen_reason)
        merge(r.data.messages, true)
        onActivity?.()
      })
    req
      .then(() => { if (!alive) return; setError(''); stick.current = true; scrollDown() })
      .catch((e: unknown) => { if (alive) setError(e instanceof Error ? e.message : 'Could not load the conversation') })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [mode, threadId, merge, onActivity])

  // poll for new messages while the tab is visible (participants only)
  useEffect(() => {
    if (mode === 'admin') return
    const t = window.setInterval(async () => {
      if (document.hidden) return
      try {
        const r = await api.get<{ data: ParticipantPayload }>(`/messages/threads/${threadId}?after=${lastId.current}`)
        setCanSend(r.data.can_send)
        setFrozen(r.data.frozen_reason)
        if (r.data.messages.length) {
          merge(r.data.messages, false)
          if (stick.current) scrollDown()
          onActivity?.()
        }
      } catch { /* try again on the next tick */ }
    }, POLL_MS)
    return () => window.clearInterval(t)
  }, [mode, threadId, merge, onActivity])

  const onSend: SendFn = async (fd, label) => {
    setBusy(true)
    setProgress(label)
    try {
      const r = await uploadWithProgress<{ data: ChatMessage }>(`/messages/threads/${threadId}`, fd,
        (pct) => setProgress(pct < 100 ? `${label}… ${pct}%` : `${label}…`))
      merge([r.data], false)
      stick.current = true
      scrollDown()
      onActivity?.()
    } catch (e) {
      // a freeze applied meanwhile → reflect it
      if (e instanceof Error && /frozen|turned off/i.test(e.message)) { setCanSend(false); setFrozen(e.message) }
      throw e
    } finally {
      setBusy(false)
      setProgress('')
    }
  }

  const remove = async (m: ChatMessage) => {
    if (!confirm('Remove this message? Both people will see "Message removed by admin".')) return
    try {
      await api.delete(`/admin/messages/${m.id}`)
      setMsgs((prev) => prev.map((x) => (x.id === m.id ? { ...x, deleted: true, has_file: false } : x)))
      onActivity?.()
    } catch (e) { alert(e instanceof Error ? e.message : 'Could not remove') }
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-gray-50">
      <div className="flex shrink-0 items-center gap-2 border-b border-gray-200 bg-white px-3 py-2">
        {header ? header({ title, subtitle }) : (
          <div className="min-w-0">
            <p className="truncate font-semibold text-gray-900">{title}</p>
            {subtitle && <p className="truncate text-xs text-gray-500">{subtitle}</p>}
          </div>
        )}
        {mode === 'participant' && calls?.config && threadType && calls.config[threadType].enabled && (
          <div className="ml-auto flex shrink-0 items-center gap-1">
            <button type="button" aria-label="Audio call" title="Audio call" disabled={calls.busy || !canSend}
              onClick={() => void calls.startCall(threadId, 'audio', title)}
              className="rounded-full p-2.5 text-blue-700 hover:bg-blue-50 disabled:opacity-40"><Phone className="h-5 w-5" /></button>
            {calls.config[threadType].video && (
              <button type="button" aria-label="Video call" title="Video call" disabled={calls.busy || !canSend}
                onClick={() => void calls.startCall(threadId, 'video', title)}
                className="rounded-full p-2.5 text-blue-700 hover:bg-blue-50 disabled:opacity-40"><Video className="h-5 w-5" /></button>
            )}
          </div>
        )}
      </div>
      <div ref={box} className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 py-3"
        onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80 }}>
        {loading && <p className="py-8 text-center text-sm text-gray-500"><Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin" />Loading…</p>}
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        {!loading && !error && msgs.length === 0 && (
          <p className="py-10 text-center text-sm text-gray-500">
            {mode === 'admin' ? 'No messages in this conversation.' : 'No messages yet. Say hello and describe your problem — you can also send a photo, a video or a voice message.'}
          </p>
        )}
        {msgs.map((m, i) => {
          const day = fmtDay(m.created_at)
          const sep = i === 0 || fmtDay(msgs[i - 1].created_at) !== day // day separator
          const mine = mode === 'admin'
            ? (staffPair ? m.sender_user_id === staffPair.teacher.user_id : m.sender_role === 'teacher')
            : m.sender_user_id === myUserId
          const label = mode !== 'admin' ? undefined
            : staffPair ? (m.sender_user_id === staffPair.teacher.user_id ? staffPair.teacher.name : staffPair.student.name)
            : (m.sender_role === 'teacher' ? 'Teacher' : 'Student')
          return (
            <div key={m.id}>
              {sep && <p className="my-3 text-center"><span className="rounded-full bg-gray-200 px-3 py-0.5 text-[11px] text-gray-600">{day}</span></p>}
              <Bubble m={m} mine={mine} label={label} admin={mode === 'admin'} onRemove={remove} onOpenImage={setViewing} />
            </div>
          )
        })}
      </div>
      {mode === 'participant' && (canSend ? (
        <Composer onSend={onSend} busy={busy} progress={progress} />
      ) : (
        <div className="flex items-center gap-2 border-t border-gray-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <Ban className="h-4 w-4 shrink-0" /> {frozen || 'You cannot send messages right now.'}
        </div>
      ))}
      {viewing && (
        <ImageViewer
          path={`/messages/file/${viewing.id}`}
          title={title}
          subtitle={fmtDay(viewing.created_at) + ' ' + fmtTime(viewing.created_at)}
          filename={`message-${viewing.id}.jpg`}
          onClose={() => setViewing(null)}
        />
      )}
    </div>
  )
}

/** Small round "x" used by headers. */
export function CloseButton({ onClick, label = 'Close' }: { onClick: () => void; label?: string }) {
  return <button type="button" onClick={onClick} aria-label={label} className="rounded-full p-2 text-gray-500 hover:bg-gray-100"><X className="h-5 w-5" /></button>
}
