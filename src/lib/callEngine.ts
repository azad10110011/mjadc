// Audio / video call engine (Session 40). Media flows phone ↔ phone over WebRTC; the setup messages
// (offer / answer / ICE candidates) go through our PHP API by short polling (backend routes/calls.php).
// The caller sends its offer right away; the callee reads it after answering. A TURN relay from the
// admin's settings comes in `iceServers`, so calls also connect on mobile data.

import { api, ApiError } from './api'

export type CallMedia = 'audio' | 'video'
export type CallPhase = 'calling' | 'connecting' | 'active' | 'ended'

export interface CallInfo {
  id: number
  thread_id: number
  type: 'st' | 'staff'
  media: CallMedia
  status: 'ringing' | 'active' | 'ended' | 'missed' | 'rejected' | 'cancelled'
  end_reason: string | null
  me: 'caller' | 'callee' | null
  other_name: string | null
  answered_at: string | null
}

interface Signal { id: number; type: 'offer' | 'answer' | 'ice'; payload: unknown }

export interface CallHandlers {
  onPhase: (phase: CallPhase, message?: string) => void
  onLocalStream: (s: MediaStream) => void
  onRemoteStream: (s: MediaStream) => void
}

export function endMessage(c: Pick<CallInfo, 'status' | 'end_reason' | 'me'>): string {
  if (c.status === 'rejected') return c.me === 'caller' ? 'Call declined' : 'Call ended'
  if (c.status === 'missed') return 'No answer'
  if (c.status === 'cancelled') return c.end_reason === 'caller_left' ? 'The caller left' : 'Call cancelled'
  if (c.end_reason === 'lost') return 'Connection lost'
  return 'Call ended'
}

function mediaError(e: unknown, media: CallMedia): string {
  const name = e instanceof DOMException ? e.name : ''
  const what = media === 'video' ? 'camera and microphone' : 'microphone'
  if (name === 'NotAllowedError' || name === 'SecurityError') return `Please allow the ${what} for this app, then call again.`
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return `No ${what} found on this device.`
  if (name === 'NotReadableError') return `The ${what} is being used by another app.`
  return `Could not start the ${what}.`
}

export class CallEngine {
  private pc: RTCPeerConnection | null = null
  private local: MediaStream | null = null
  private lastSig = 0
  private timer: number | null = null
  private closed = false
  private remoteSet = false
  private pendingIce: RTCIceCandidateInit[] = []
  private facing: 'user' | 'environment' = 'user'
  phase: CallPhase

  constructor(public call: CallInfo, private iceServers: RTCIceServer[], private h: CallHandlers) {
    this.phase = call.me === 'caller' ? 'calling' : 'connecting'
  }

  private setPhase(p: CallPhase, message?: string) {
    if (this.phase === 'ended') return
    this.phase = p
    this.h.onPhase(p, message)
  }

  async start(): Promise<void> {
    try {
      this.local = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: this.call.media === 'video' ? { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24 } } : false,
      })
    } catch (e) {
      await this.hangup('no_media', mediaError(e, this.call.media))
      return
    }
    if (this.closed) { this.stopLocal(); return }
    this.h.onLocalStream(this.local)

    const pc = new RTCPeerConnection({ iceServers: this.iceServers })
    this.pc = pc
    for (const t of this.local.getTracks()) pc.addTrack(t, this.local)
    pc.onicecandidate = (e) => { if (e.candidate) void this.send('ice', e.candidate.toJSON()) }
    pc.ontrack = (e) => this.h.onRemoteStream(e.streams[0] || new MediaStream([e.track]))
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') this.setPhase('active')
      else if (pc.connectionState === 'failed') void this.hangup('failed', 'Could not connect the call. The network may be blocking it — try again, or use Wi-Fi.')
    }
    if (this.call.me === 'caller') {
      try {
        const offer = await pc.createOffer()
        await pc.setLocalDescription(offer)
        await this.send('offer', { type: offer.type, sdp: offer.sdp })
      } catch {
        await this.hangup('failed', 'Could not start the call.')
        return
      }
    }
    void this.loop()
  }

  private async send(type: Signal['type'], payload: unknown) {
    if (this.closed) return
    try { await api.post(`/calls/${this.call.id}/signal`, { type, payload }) } catch { /* the loop notices an ended call */ }
  }

  private async handle(s: Signal) {
    const pc = this.pc
    if (!pc) return
    if (s.type === 'offer' && this.call.me === 'callee') {
      await pc.setRemoteDescription(s.payload as RTCSessionDescriptionInit)
      await this.flushIce()
      const answer = await pc.createAnswer()
      await pc.setLocalDescription(answer)
      await this.send('answer', { type: answer.type, sdp: answer.sdp })
    } else if (s.type === 'answer' && this.call.me === 'caller' && !this.remoteSet) {
      await pc.setRemoteDescription(s.payload as RTCSessionDescriptionInit)
      await this.flushIce()
    } else if (s.type === 'ice') {
      const c = s.payload as RTCIceCandidateInit
      if (this.remoteSet) await pc.addIceCandidate(c).catch(() => {})
      else this.pendingIce.push(c)
    }
  }

  private async flushIce() {
    this.remoteSet = true
    const list = this.pendingIce
    this.pendingIce = []
    for (const c of list) await this.pc?.addIceCandidate(c).catch(() => {})
  }

  private loop = async () => {
    if (this.closed) return
    try {
      const r = await api.get<{ data: { call: CallInfo; signals: Signal[] } }>(`/calls/${this.call.id}/signals?after=${this.lastSig}`)
      for (const s of r.data.signals) {
        this.lastSig = Math.max(this.lastSig, s.id)
        try { await this.handle(s) } catch { /* a bad signal must not stop the call */ }
      }
      const c = r.data.call
      if (c.status !== 'ringing' && c.status !== 'active') { this.finish(endMessage({ ...c, me: this.call.me })); return }
      if (c.status === 'active' && this.phase === 'calling') this.setPhase('connecting')
    } catch (e) {
      if (e instanceof ApiError && (e.status === 404 || e.status === 403 || e.status === 410)) { this.finish('Call ended'); return }
    }
    if (!this.closed) this.timer = window.setTimeout(this.loop, this.phase === 'active' ? 2500 : 1000)
  }

  /** Hang up from this side (tells the server). */
  async hangup(reason = 'hangup', message?: string) {
    if (this.closed) return
    this.closed = true
    this.cleanup()
    try { await api.post(`/calls/${this.call.id}/end`, { reason }) } catch { /* already ended */ }
    this.setPhase('ended', message || (this.call.me === 'caller' && this.phase === 'calling' ? 'Call cancelled' : 'Call ended'))
  }

  /** The other side / server ended the call. */
  private finish(message: string) {
    if (this.closed) return
    this.closed = true
    this.cleanup()
    this.setPhase('ended', message)
  }

  private cleanup() {
    if (this.timer) window.clearTimeout(this.timer)
    this.timer = null
    try { this.pc?.close() } catch { /* closed */ }
    this.pc = null
    this.stopLocal()
  }

  private stopLocal() {
    this.local?.getTracks().forEach((t) => t.stop())
  }

  setMuted(muted: boolean) { this.local?.getAudioTracks().forEach((t) => { t.enabled = !muted }) }
  setCameraOff(off: boolean) { this.local?.getVideoTracks().forEach((t) => { t.enabled = !off }) }

  /** Front ↔ back camera (video calls). */
  async switchCamera(): Promise<void> {
    if (!this.local || !this.pc || this.call.media !== 'video') return
    const next = this.facing === 'user' ? 'environment' : 'user'
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: next, width: { ideal: 640 }, height: { ideal: 480 } } })
      const track = s.getVideoTracks()[0]
      const sender = this.pc.getSenders().find((x) => x.track?.kind === 'video')
      if (sender) await sender.replaceTrack(track)
      const old = this.local.getVideoTracks()[0]
      if (old) { this.local.removeTrack(old); old.stop() }
      this.local.addTrack(track)
      this.facing = next
      this.h.onLocalStream(this.local)
    } catch { /* keep the current camera */ }
  }
}
