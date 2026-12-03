// Remote Device Control — web side (Session 148).
// On the Android app, after login the web layer registers this device with the server (it holds the
// user session) and hands the server-issued DEVICE token to the native side, which stores it in the
// Android Keystore and runs the polling foreground service. On the website (no bridge) this is a no-op.

import { api, API_BASE } from '@/lib/api'
import { APP_MODE, remoteCapableBridge } from '@/lib/appMode'

function bridgeStatus(): { configured?: boolean } | null {
  const b = remoteCapableBridge()
  if (!b || typeof b.remoteStatus !== 'function') return null
  try { return JSON.parse(b.remoteStatus() || '{}') } catch { return null }
}

export interface RemoteStatus {
  configured: boolean; running: boolean
  location_opt_in: boolean; location_granted: boolean; location_background?: boolean
  file_opt_in?: boolean; file_granted?: boolean
  camera_opt_in?: boolean; camera_granted?: boolean
}

let registering = false

/** Register this device and start the native service. Safe to call repeatedly; never throws. */
export async function registerAndStartRemote(): Promise<void> {
  if (!APP_MODE || registering) return
  const b = remoteCapableBridge()
  if (!b || typeof window === 'undefined' || !localStorage.getItem('token')) return
  // Already registered on this device? Then DON'T re-register — re-registering rotates the device
  // token and can briefly knock the running service offline. Native auto-starts the service on launch.
  if (bridgeStatus()?.configured) return
  registering = true
  try {
    const info = JSON.parse(b.getDeviceInfo!() || '{}')
    if (!info.device_uid) return
    const r = await api.post<{ data: { device_token: string; device_id: number } }>('/remote/register-device', info)
    if (r.data?.device_token) b.remoteStart!(r.data.device_token, API_BASE, r.data.device_id)
  } catch {
    // offline or server busy — the next login / app launch tries again
  } finally {
    registering = false
  }
}

/** Stop the native service and clear the stored device token (on logout). */
export function stopRemote(): void {
  try { remoteCapableBridge()?.remoteStop?.() } catch { /* ignore */ }
}

/** Turn location sharing on/off for GET_LOCATION (asks the OS permission when turning on). */
export function setRemoteLocation(on: boolean): void {
  try { remoteCapableBridge()?.setLocationOptIn?.(on) } catch { /* ignore */ }
}

/** Turn file/photo browsing on/off (Session 149) — asks the media permission when turning on. */
export function setRemoteFiles(on: boolean): void {
  try { remoteCapableBridge()?.setFileOptIn?.(on) } catch { /* ignore */ }
}

/** Whether the app build exposes the file opt-in (so older app installs degrade gracefully). */
export function remoteFilesSupported(): boolean {
  const b = remoteCapableBridge()
  return !!b && typeof b.setFileOptIn === 'function'
}

/** Turn remote camera on/off (Session 151) — asks the CAMERA permission when turning on. */
export function setRemoteCamera(on: boolean): void {
  try { remoteCapableBridge()?.setCameraOptIn?.(on) } catch { /* ignore */ }
}

export function remoteCameraSupported(): boolean {
  const b = remoteCapableBridge()
  return !!b && typeof b.setCameraOptIn === 'function'
}

export function remoteStatus(): RemoteStatus | null {
  const b = remoteCapableBridge()
  if (!b || typeof b.remoteStatus !== 'function') return null
  try { return JSON.parse(b.remoteStatus() || '{}') as RemoteStatus } catch { return null }
}

/** True on an app build that actually has the remote-control service. */
export function remoteAvailable(): boolean {
  return !!remoteCapableBridge()
}
