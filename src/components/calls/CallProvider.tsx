'use client'

// Audio / video calls (Session 40): student ↔ teacher and teacher/staff ↔ teacher/staff.
// Mounted once in the root Providers so a call keeps going while the user moves between pages.
// While the site/app is open it asks the server every few seconds for a ringing call; when the app is
// closed the server's push (background service) shows an "Incoming call" notification instead.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { Mic, MicOff, Phone, PhoneOff, RefreshCw, Video, VideoOff } from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { api } from '@/lib/api'
import { CallEngine, type CallInfo, type CallMedia, type CallPhase } from '@/lib/callEngine'

type TypeConfig = { enabled: boolean; video: boolean }
export interface CallConfig { st: TypeConfig; staff: TypeConfig }

interface CallsApi {
  config: CallConfig | null
  busy: boolean
  startCall: (threadId: number, media: CallMedia, otherName: string) => Promise<void>
}

const CallsContext = createContext<CallsApi | null>(null)
/** null outside the provider or for users who cannot call (admin-only accounts). */
export const useCalls = () => useContext(CallsContext)

const CALL_ROLES = ['student', 'teacher', 'staff', 'principal', 'administration', 'exam_controller']
const POLL_MS = 4000

interface Session {
  call: CallInfo
  phase: CallPhase
  message: string
  local: MediaStream | null
  remote: MediaStream | null
  startedAt: number | null
  muted: boolean
  camOff: boolean
}

/** Simple ring / ring-back tones with Web Audio (no sound files to download). */
class Tone {
  private ctx: AudioContext | null = null
  private timer: number | null = null
  start(kind: 'ring' | 'back') {
    this.stop()
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      this.ctx = new AC()
    } catch { this.ctx = null }
    const beep = () => {
      const ctx = this.ctx
      if (ctx) {
        void ctx.resume().catch(() => {})
        const pattern = kind === 'ring' ? [0, 0.35] : [0]
        for (const at of pattern) {
          const o = ctx.createOscillator(); const g = ctx.createGain()
          o.frequency.value = kind === 'ring' ? 880 : 440
          g.gain.setValueAtTime(0.0001, ctx.currentTime + at)
          g.gain.exponentialRampToValueAtTime(kind === 'ring' ? 0.25 : 0.08, ctx.currentTime + at + 0.02)
          g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + (kind === 'ring' ? 0.3 : 0.9))
          o.connect(g).connect(ctx.destination)
          o.start(ctx.currentTime + at); o.stop(ctx.currentTime + at + 1)
        }
      }
      if (kind === 'ring') try { navigator.vibrate?.([400, 200, 400]) } catch { /* no vibration */ }
    }
    beep()
    this.timer = window.setInterval(beep, kind === 'ring' ? 2000 : 3000)
  }
  stop() {
    if (this.timer) window.clearInterval(this.timer)
    this.timer = null
    try { navigator.vibrate?.(0) } catch { /* no vibration */ }
    void this.ctx?.close().catch(() => {})
    this.ctx = null
  }
}

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

export function CallProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth()
  const eligible = !!user?.roles?.some((r) => CALL_ROLES.includes(String(r)))
  const [config, setConfig] = useState<CallConfig | null>(null)
  const [incoming, setIncoming] = useState<CallInfo | null>(null)
  const [session, setSession] = useState<Session | null>(null)
  const [notice, setNotice] = useState('')
  const engine = useRef<CallEngine | null>(null)
  const tone = useRef<Tone | null>(null)
  const dismissed = useRef<Set<number>>(new Set())
  const sessionRef = useRef<Session | null>(null)
  useEffect(() => { sessionRef.current = session }, [session])

  // which call types are allowed (refreshed when the user changes)
  useEffect(() => {
    if (!eligible) return
    let alive = true
    api.get<{ data: CallConfig }>('/calls/config').then((r) => { if (alive) setConfig(r.data) }).catch(() => {})
    return () => { alive = false }
  }, [eligible, user?.id])

  // ask for a ringing call while the page is visible and we are not already in a call
  useEffect(() => {
    if (!eligible) return
    let alive = true
    const tick = async () => {
      if (document.hidden || sessionRef.current) return
      try {
        const r = await api.get<{ data: { incoming: CallInfo[] } }>('/calls/poll')
        if (!alive) return
        const c = r.data.incoming.find((x) => !dismissed.current.has(x.id)) || null
        setIncoming((cur) => (cur?.id === c?.id ? cur : c))
      } catch { /* offline — try again */ }
    }
    void tick()
    const t = window.setInterval(() => void tick(), POLL_MS)
    const onVis = () => { if (!document.hidden) void tick() }
    document.addEventListener('visibilitychange', onVis)
    return () => { alive = false; window.clearInterval(t); document.removeEventListener('visibilitychange', onVis) }
  }, [eligible])

  // ring for an incoming call, ring-back while calling out
  const ringKind = incoming && !session ? 'ring' : session?.phase === 'calling' ? 'back' : null
  useEffect(() => {
    if (!ringKind) return
    const t = new Tone()
    tone.current = t
    t.start(ringKind)
    return () => { t.stop(); if (tone.current === t) tone.current = null }
  }, [ringKind])

  const patch = useCallback((p: Partial<Session>) => setSession((s) => (s ? { ...s, ...p } : s)), [])

  const run = useCallback(async (call: CallInfo, ice: RTCIceServer[]) => {
    const eng = new CallEngine(call, ice, {
      onPhase: (phase, message) => {
        if (phase === 'active') patch({ phase, startedAt: Date.now() })
        else if (phase === 'ended') {
          patch({ phase, message: message || 'Call ended', local: null, remote: null })
          window.setTimeout(() => setSession((s) => (s && s.call.id === call.id && s.phase === 'ended' ? null : s)), 2500)
          if (engine.current === eng) engine.current = null
        } else patch({ phase })
      },
      onLocalStream: (s) => patch({ local: s }),
      onRemoteStream: (s) => patch({ remote: s }),
    })
    engine.current = eng
    setSession({ call, phase: eng.phase, message: '', local: null, remote: null, startedAt: null, muted: false, camOff: false })
    await eng.start()
  }, [patch])

  const startCall = useCallback(async (threadId: number, media: CallMedia, otherName: string) => {
    if (sessionRef.current || engine.current) return
    setNotice('')
    try {
      const r = await api.post<{ data: { call: CallInfo; ice_servers: RTCIceServer[] } }>('/calls', { thread_id: threadId, media })
      await run({ ...r.data.call, other_name: r.data.call.other_name || otherName }, r.data.ice_servers)
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Could not start the call')
      window.setTimeout(() => setNotice(''), 5000)
    }
  }, [run])

  const accept = async () => {
    const c = incoming
    if (!c) return
    setIncoming(null)
    dismissed.current.add(c.id)
    try {
      const r = await api.post<{ data: { call: CallInfo; ice_servers: RTCIceServer[] } }>(`/calls/${c.id}/answer`, {})
      await run({ ...r.data.call, other_name: r.data.call.other_name || c.other_name }, r.data.ice_servers)
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'This call has ended')
      window.setTimeout(() => setNotice(''), 4000)
    }
  }

  const decline = async () => {
    const c = incoming
    if (!c) return
    setIncoming(null)
    dismissed.current.add(c.id)
    try { await api.post(`/calls/${c.id}/reject`, {}) } catch { /* already ended */ }
  }

  // leaving the site mid-call: tell the server so the other side stops waiting
  useEffect(() => {
    const onUnload = () => {
      const s = sessionRef.current
      if (s && s.phase !== 'ended') engine.current?.hangup('left')
    }
    window.addEventListener('pagehide', onUnload)
    return () => window.removeEventListener('pagehide', onUnload)
  }, [])

  const ctx = useMemo<CallsApi | null>(() => (eligible ? { config, busy: !!session, startCall } : null), [eligible, config, session, startCall])

  return (
    <CallsContext.Provider value={ctx}>
      {children}
      {incoming && !session && <IncomingCall call={incoming} onAccept={() => void accept()} onDecline={() => void decline()} />}
      {session && (
        <CallScreen
          s={session}
          onEnd={() => void engine.current?.hangup()}
          onMute={() => { const m = !session.muted; engine.current?.setMuted(m); patch({ muted: m }) }}
          onCamera={() => { const o = !session.camOff; engine.current?.setCameraOff(o); patch({ camOff: o }) }}
          onSwitch={() => void engine.current?.switchCamera()}
        />
      )}
      {notice && (
        <div role="alert" className="fixed inset-x-0 bottom-6 z-[120] mx-auto w-fit max-w-[90vw] rounded-full bg-gray-900 px-4 py-2 text-sm text-white shadow-lg">{notice}</div>
      )}
    </CallsContext.Provider>
  )
}

function Avatar({ name, big }: { name: string; big?: boolean }) {
  return (
    <div className={`flex items-center justify-center rounded-full bg-blue-600 font-bold text-white ${big ? 'h-28 w-28 text-4xl' : 'h-12 w-12 text-lg'}`}>
      {(name || '?').trim().charAt(0).toUpperCase()}
    </div>
  )
}

function IncomingCall({ call, onAccept, onDecline }: { call: CallInfo; onAccept: () => void; onDecline: () => void }) {
  const video = call.media === 'video'
  return (
    <div className="fixed inset-0 z-[110] flex flex-col items-center justify-between bg-gradient-to-b from-slate-900 to-blue-950 px-6 py-16 text-white" role="dialog" aria-modal="true" aria-label="Incoming call">
      <div className="flex flex-col items-center gap-4 text-center">
        <p className="text-sm uppercase tracking-widest text-blue-200">Incoming {video ? 'video' : 'audio'} call</p>
        <Avatar name={call.other_name || ''} big />
        <p className="text-2xl font-semibold">{call.other_name || 'Unknown'}</p>
        <p className="text-sm text-blue-200">{call.type === 'staff' ? 'Teacher / staff' : 'MJADC Messages'}</p>
      </div>
      <div className="flex w-full max-w-xs items-center justify-between">
        <button type="button" onClick={onDecline} aria-label="Decline" className="flex flex-col items-center gap-2">
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-red-600 shadow-lg hover:bg-red-700"><PhoneOff className="h-7 w-7" /></span>
          <span className="text-sm">Decline</span>
        </button>
        <button type="button" onClick={onAccept} aria-label="Answer" className="flex flex-col items-center gap-2">
          <span className="flex h-16 w-16 animate-pulse items-center justify-center rounded-full bg-green-600 shadow-lg hover:bg-green-700">
            {video ? <Video className="h-7 w-7" /> : <Phone className="h-7 w-7" />}
          </span>
          <span className="text-sm">Answer</span>
        </button>
      </div>
    </div>
  )
}

function CallScreen({ s, onEnd, onMute, onCamera, onSwitch }: {
  s: Session; onEnd: () => void; onMute: () => void; onCamera: () => void; onSwitch: () => void
}) {
  const video = s.call.media === 'video'
  const remoteV = useRef<HTMLVideoElement>(null)
  const localV = useRef<HTMLVideoElement>(null)
  const remoteA = useRef<HTMLAudioElement>(null)
  const [elapsed, setElapsed] = useState(0)

  useEffect(() => {
    const el = video ? remoteV.current : remoteA.current
    if (el && el.srcObject !== s.remote) { el.srcObject = s.remote; if (s.remote) void el.play().catch(() => {}) }
  }, [s.remote, video])
  useEffect(() => {
    const el = localV.current
    if (el && el.srcObject !== s.local) { el.srcObject = s.local; if (s.local) void el.play().catch(() => {}) }
  }, [s.local])
  useEffect(() => {
    if (s.phase !== 'active' || !s.startedAt) return
    const from = s.startedAt
    const t = window.setInterval(() => setElapsed(Math.floor((Date.now() - from) / 1000)), 1000)
    return () => window.clearInterval(t)
  }, [s.phase, s.startedAt])

  const name = s.call.other_name || ''
  const status = s.phase === 'calling' ? 'Ringing…'
    : s.phase === 'connecting' ? 'Connecting…'
      : s.phase === 'active' ? fmt(elapsed)
        : s.message
  const btn = 'flex h-14 w-14 items-center justify-center rounded-full shadow-lg'

  return (
    <div className="fixed inset-0 z-[110] flex flex-col bg-slate-900 text-white" role="dialog" aria-modal="true" aria-label={`Call with ${name}`}>
      {video && <video ref={remoteV} autoPlay playsInline className={`absolute inset-0 h-full w-full object-cover ${s.remote && s.phase === 'active' ? '' : 'hidden'}`} />}
      {!video && <audio ref={remoteA} autoPlay />}

      <div className={`relative z-10 flex flex-col items-center gap-3 px-6 pt-16 text-center ${video && s.remote && s.phase === 'active' ? 'drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]' : ''}`}>
        {!(video && s.remote && s.phase === 'active') && <Avatar name={name} big />}
        <p className="text-2xl font-semibold">{name}</p>
        <p className={`text-sm ${s.phase === 'ended' ? 'text-red-300' : 'text-blue-200'}`}>{status}</p>
      </div>

      {video && s.local && (
        <video ref={localV} autoPlay playsInline muted
          className={`absolute right-4 top-4 z-20 h-40 w-28 rounded-xl border border-white/30 object-cover shadow-lg [transform:scaleX(-1)] ${s.camOff ? 'opacity-30' : ''}`} />
      )}

      <div className="relative z-10 mt-auto flex items-center justify-center gap-5 pb-12">
        {s.phase !== 'ended' && (
          <>
            <button type="button" onClick={onMute} aria-label={s.muted ? 'Unmute' : 'Mute'} aria-pressed={s.muted}
              className={`${btn} ${s.muted ? 'bg-white text-slate-900' : 'bg-white/20 hover:bg-white/30'}`}>
              {s.muted ? <MicOff className="h-6 w-6" /> : <Mic className="h-6 w-6" />}
            </button>
            {video && (
              <>
                <button type="button" onClick={onCamera} aria-label={s.camOff ? 'Turn camera on' : 'Turn camera off'} aria-pressed={s.camOff}
                  className={`${btn} ${s.camOff ? 'bg-white text-slate-900' : 'bg-white/20 hover:bg-white/30'}`}>
                  {s.camOff ? <VideoOff className="h-6 w-6" /> : <Video className="h-6 w-6" />}
                </button>
                <button type="button" onClick={onSwitch} aria-label="Switch camera" className={`${btn} bg-white/20 hover:bg-white/30`}>
                  <RefreshCw className="h-6 w-6" />
                </button>
              </>
            )}
            <button type="button" onClick={onEnd} aria-label="End call" className={`${btn} h-16 w-16 bg-red-600 hover:bg-red-700`}>
              <PhoneOff className="h-7 w-7" />
            </button>
          </>
        )}
      </div>
    </div>
  )
}
