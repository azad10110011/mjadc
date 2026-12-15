'use client'

// Mobile app download box for a login page (Session 35).
// audience "student" → Student Login page, audience "staff" → Teacher / Staff Login page.
// The admin uploads the .apk files in Admin › Mobile App Downloads.

import { useEffect, useState } from 'react'
import { Download, Smartphone } from 'lucide-react'
import { api, UPLOAD_BASE } from '@/lib/api'

export interface AppFile {
  id: number
  audience: 'student' | 'staff'
  title: string
  file_name: string
  file_size: number
  url: string
  created_at: string
  updated_at: string
}

export const fmtAppSize = (b: number) => `${(b / 1048576).toFixed(1)} MB`

export default function AppDownloads({ audience, heading }: { audience: 'student' | 'staff'; heading: string }) {
  const [files, setFiles] = useState<AppFile[] | null>(null)

  useEffect(() => {
    let live = true
    api.get<{ data: AppFile[] }>(`/app-downloads?audience=${audience}`)
      .then((r) => { if (live) setFiles(r.data || []) })
      .catch(() => { if (live) setFiles([]) })
    return () => { live = false }
  }, [audience])

  if (!files || files.length === 0) return null

  return (
    <div className="mt-6 rounded-xl border border-blue-100 bg-blue-50/60 p-4">
      <p className="mb-3 flex items-center gap-2 text-sm font-semibold text-blue-900">
        <Smartphone className="h-4 w-4" /> {heading}
      </p>
      <ul className="space-y-2">
        {files.map((f) => (
          <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-3 py-2">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-gray-900">{f.title}</p>
              <p className="text-xs text-gray-500">Android · {fmtAppSize(f.file_size)} · updated {f.updated_at.slice(0, 10)}</p>
            </div>
            <a
              href={`${UPLOAD_BASE}/${f.url}`}
              download={f.file_name}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700"
            >
              <Download className="h-4 w-4" /> Download
            </a>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-gray-500">
        If the browser warns &quot;This type of file can harm your device&quot;, tap <span className="font-semibold text-gray-700">Download anyway</span> — this is a normal Android warning for every app file.
      </p>
      <p className="mt-1 text-xs text-gray-500">
        Then, on the phone, allow &quot;Install unknown apps&quot; for your browser when Android asks.
      </p>
    </div>
  )
}
