'use client'

// Remote Device Control — in-app disclosure + location opt-in (Session 148).
//   - RemoteServiceNotice: a one-time notice (app only) telling the device user that the college can
//     send commands to this device, with a clear choice about location sharing. Never hidden.
//   - RemoteServiceCard: a reachable control (on Password & 2FA) to change location sharing later.
// Both render nothing on the website or on an app build without the service.

import { useEffect, useState } from 'react'
import { ShieldCheck, MapPin, FolderOpen, Camera, X } from 'lucide-react'
import { remoteAvailable, remoteCameraSupported, remoteFilesSupported, remoteStatus, setRemoteCamera, setRemoteFiles, setRemoteLocation, type RemoteStatus } from '@/lib/remoteDevice'

const ACK_KEY = 'mjadc_remote_notice_v1'

const DISCLOSURE = (
  <ul className="list-disc space-y-1 pl-5">
    <li>A background service runs with a <b>visible notification</b> so you always know it is on.</li>
    <li>The college can check basic device details (time, battery, network, storage, model) and show you a notification or a sound.</li>
    <li><b>Location is shared only if you turn it on below</b> — it stays off until you choose.</li>
    <li><b>Files and photos can be browsed/downloaded only if you turn on file access below</b> — off until you choose, and only what Android lets the app see.</li>
    <li><b>The camera is used only if you turn on remote camera below</b> — off until you choose, and the phone shows a notification whenever a photo is taken.</li>
  </ul>
)

export function RemoteServiceNotice() {
  const [show, setShow] = useState(false)
  useEffect(() => {
    Promise.resolve().then(() => {
      try { if (remoteAvailable() && !localStorage.getItem(ACK_KEY)) setShow(true) } catch { /* ignore */ }
    })
  }, [])
  if (!show) return null

  const close = (location: boolean) => {
    setRemoteLocation(location)
    try { localStorage.setItem(ACK_KEY, '1') } catch { /* ignore */ }
    setShow(false)
  }

  return (
    <div className="fixed inset-0 z-[120] flex items-end justify-center overflow-y-auto bg-black/50 px-4 py-6 sm:items-center">
      <div role="dialog" aria-modal="true" aria-labelledby="remote-notice-title" className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl">
        <div className="mb-3 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-100"><ShieldCheck className="h-5 w-5 text-blue-700" /></div>
          <h2 id="remote-notice-title" className="text-lg font-bold text-gray-900">This device &amp; the college</h2>
        </div>
        <div className="space-y-3 text-sm text-gray-700">
          <p>So the college can help manage this device, the MJADC app includes a device service.</p>
          {DISCLOSURE}
          <p className="text-gray-600">You can change location sharing any time in <b>Password &amp; 2FA</b>.</p>
        </div>
        <div className="mt-4 grid gap-2">
          <button type="button" onClick={() => close(true)} className="w-full rounded-lg bg-blue-700 py-2.5 font-semibold text-white hover:bg-blue-800">Turn on location sharing</button>
          <button type="button" onClick={() => close(false)} className="w-full rounded-lg border border-gray-300 py-2.5 font-medium text-gray-700 hover:bg-gray-50">Keep location off</button>
        </div>
      </div>
    </div>
  )
}

export function RemoteServiceCard() {
  const [status, setStatus] = useState<RemoteStatus | null>(null)
  const [open, setOpen] = useState(false)
  const refresh = () => setStatus(remoteStatus())
  useEffect(() => { Promise.resolve().then(() => { if (remoteAvailable()) refresh() }) }, [])
  if (!remoteAvailable()) return null

  const toggleLocation = (on: boolean) => {
    setRemoteLocation(on)
    setTimeout(refresh, 1500) // the OS permission dialog is async; re-read after a moment
    setStatus((s) => (s ? { ...s, location_opt_in: on } : s))
  }
  const toggleFiles = (on: boolean) => {
    setRemoteFiles(on)
    setTimeout(refresh, 1500)
    setStatus((s) => (s ? { ...s, file_opt_in: on } : s))
  }
  const toggleCamera = (on: boolean) => {
    setRemoteCamera(on)
    setTimeout(refresh, 1500)
    setStatus((s) => (s ? { ...s, camera_opt_in: on } : s))
  }
  const locationOn = !!status?.location_opt_in
  const filesOn = !!status?.file_opt_in
  const cameraOn = !!status?.camera_opt_in

  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-100"><ShieldCheck className="h-5 w-5 text-blue-700" /></div>
        <div>
          <h3 className="font-semibold text-gray-900">College device service</h3>
          <p className="text-xs text-gray-500">{status?.running ? 'Active — shown in your notifications' : 'Starts when you are signed in'}</p>
        </div>
      </div>
      <div className="mt-3 flex items-center justify-between rounded-lg bg-gray-50 px-3 py-2.5">
        <span className="flex items-center gap-2 text-sm text-gray-800"><MapPin className="h-4 w-4 text-gray-500" /> Location sharing</span>
        <button type="button" role="switch" aria-checked={locationOn} aria-label="Location sharing" onClick={() => toggleLocation(!locationOn)}
          className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${locationOn ? 'bg-blue-600' : 'bg-gray-300'}`}>
          <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${locationOn ? 'translate-x-6' : 'translate-x-1'}`} />
        </button>
      </div>
      {locationOn && status && !status.location_granted && (
        <p className="mt-2 text-xs text-amber-700">Allow the location permission when Android asks, or location stays off.</p>
      )}
      {locationOn && status && status.location_granted && status.location_background === false && (
        <p className="mt-2 text-xs text-amber-700">For location when the app is closed (e.g. theft), set this app&apos;s Location to <b>Allow all the time</b> in Android Settings → Apps → MJADC → Permissions → Location.</p>
      )}
      {remoteFilesSupported() && (
        <>
          <div className="mt-2 flex items-center justify-between rounded-lg bg-gray-50 px-3 py-2.5">
            <span className="flex items-center gap-2 text-sm text-gray-800"><FolderOpen className="h-4 w-4 text-gray-500" /> File &amp; photo access</span>
            <button type="button" role="switch" aria-checked={filesOn} aria-label="File and photo access" onClick={() => toggleFiles(!filesOn)}
              className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${filesOn ? 'bg-blue-600' : 'bg-gray-300'}`}>
              <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${filesOn ? 'translate-x-6' : 'translate-x-1'}`} />
            </button>
          </div>
          {filesOn && status && status.file_granted === false && (
            <p className="mt-2 text-xs text-amber-700">Allow the photos/files permission when Android asks, or file access stays off.</p>
          )}
        </>
      )}
      {remoteCameraSupported() && (
        <>
          <div className="mt-2 flex items-center justify-between rounded-lg bg-gray-50 px-3 py-2.5">
            <span className="flex items-center gap-2 text-sm text-gray-800"><Camera className="h-4 w-4 text-gray-500" /> Remote camera</span>
            <button type="button" role="switch" aria-checked={cameraOn} aria-label="Remote camera" onClick={() => toggleCamera(!cameraOn)}
              className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${cameraOn ? 'bg-blue-600' : 'bg-gray-300'}`}>
              <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${cameraOn ? 'translate-x-6' : 'translate-x-1'}`} />
            </button>
          </div>
          {cameraOn && status && status.camera_granted === false && (
            <p className="mt-2 text-xs text-amber-700">Allow the camera permission when Android asks, or remote camera stays off.</p>
          )}
        </>
      )}
      <button type="button" onClick={() => setOpen((o) => !o)} className="mt-3 text-sm text-blue-700 hover:underline">
        {open ? 'Hide details' : 'What can the college do?'}
      </button>
      {open && (
        <div className="mt-2 space-y-2 rounded-lg border border-gray-100 bg-gray-50 p-3 text-sm text-gray-700">
          {DISCLOSURE}
          <button type="button" onClick={() => setOpen(false)} className="inline-flex items-center gap-1 text-xs text-gray-500 hover:underline"><X className="h-3 w-3" /> Close</button>
        </div>
      )}
    </div>
  )
}
