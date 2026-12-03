'use client'

// Admin › Mobile App Downloads (Session 35). Upload the Student app and the Staff app (.apk) with a title.
// The Student app shows on the Student Login page; the Staff app shows on the Teacher / Staff Login page.
// Each file can be renamed, replaced with a new .apk, or deleted.

import { useCallback, useEffect, useState } from 'react'
import { Download, Pencil, Trash2, Upload } from 'lucide-react'
import { PanelLayout } from '@/components/layout'
import { Button, Card, CardContent, Input, Select } from '@/components/ui'
import { api, UPLOAD_BASE } from '@/lib/api'
import { fmtAppSize, type AppFile } from '@/components/AppDownloads'

const AUDIENCE_LABEL: Record<AppFile['audience'], string> = {
  student: 'Student app (Student Login page)',
  staff: 'Staff / Teacher app (Teacher / Staff Login page)',
}

export default function AppDownloadsAdminPage() {
  const [files, setFiles] = useState<AppFile[] | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [audience, setAudience] = useState<'student' | 'staff' | ''>('')
  const [title, setTitle] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [editId, setEditId] = useState<number | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const [replaceId, setReplaceId] = useState<number | null>(null)

  const load = useCallback(() => {
    api.get<{ data: AppFile[] }>('/admin/app-downloads')
      .then((r) => setFiles(r.data || []))
      .catch((e: unknown) => setMsg({ ok: false, text: e instanceof Error ? e.message : 'Could not load' }))
  }, [])
  useEffect(() => { load() }, [load])

  const fail = (e: unknown, fb: string) => setMsg({ ok: false, text: e instanceof Error ? e.message : fb })

  const upload = async () => {
    if (!audience || !file) return setMsg({ ok: false, text: 'Choose the app and the .apk file' })
    if (!title.trim()) return setMsg({ ok: false, text: 'Write a title' })
    setBusy(true); setMsg(null)
    try {
      const fd = new FormData()
      fd.append('audience', audience); fd.append('title', title.trim()); fd.append('file', file)
      await api.upload('/admin/app-downloads', fd)
      setMsg({ ok: true, text: 'Uploaded' })
      setTitle(''); setFile(null); setAudience('')
      load()
    } catch (e) { fail(e, 'Upload failed') } finally { setBusy(false) }
  }

  const saveTitle = async (id: number) => {
    if (!editTitle.trim()) return setMsg({ ok: false, text: 'Write a title' })
    try {
      const fd = new FormData(); fd.append('title', editTitle.trim())
      await api.upload(`/admin/app-downloads/${id}/replace`, fd)
      setEditId(null); setMsg({ ok: true, text: 'Title updated' }); load()
    } catch (e) { fail(e, 'Could not update') }
  }

  const replaceFile = async (id: number, f: File | undefined) => {
    if (!f) return
    setBusy(true); setMsg(null)
    try {
      const fd = new FormData(); fd.append('file', f)
      await api.upload(`/admin/app-downloads/${id}/replace`, fd)
      setMsg({ ok: true, text: 'New file saved' }); load()
    } catch (e) { fail(e, 'Could not replace the file') } finally { setBusy(false); setReplaceId(null) }
  }

  const remove = async (f: AppFile) => {
    if (!window.confirm(`Delete "${f.title}"? Students and staff will no longer see the download.`)) return
    try {
      await api.delete(`/admin/app-downloads/${f.id}`)
      setMsg({ ok: true, text: 'Deleted' }); load()
    } catch (e) { fail(e, 'Could not delete') }
  }

  return (
    <PanelLayout role="admin" title="Mobile App Downloads">
      <div className="space-y-6">
        <Card>
          <CardContent className="space-y-4 pt-6">
            <h3 className="font-semibold text-gray-900">Upload an app</h3>
            <div className="grid gap-4 md:grid-cols-3">
              <Select label="Which app" value={audience} placeholder="Choose app"
                options={[{ value: 'student', label: 'Student app' }, { value: 'staff', label: 'Staff / Teacher app' }]}
                onChange={(e) => setAudience(e.target.value as 'student' | 'staff' | '')} />
              <Input label="Title (shown to users)" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. MJADC Student v1.1" />
              <label className="block">
                <span className="mb-1 block text-sm font-medium text-gray-700">APK file (.apk, up to 60 MB)</span>
                <input type="file" accept=".apk,application/vnd.android.package-archive"
                  onChange={(e) => setFile(e.target.files?.[0] || null)}
                  className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-gray-100 file:px-3 file:py-2 file:text-sm" />
              </label>
            </div>
            <Button onClick={() => void upload()} disabled={busy}><Upload className="mr-2 h-4 w-4" /> {busy ? 'Uploading…' : 'Upload'}</Button>
            {msg && <p role="status" className={`rounded-lg px-3 py-2 text-sm ${msg.ok ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-700'}`}>{msg.text}</p>}
          </CardContent>
        </Card>

        {(['student', 'staff'] as const).map((aud) => {
          const list = (files || []).filter((f) => f.audience === aud)
          return (
            <Card key={aud}>
              <CardContent className="space-y-3 pt-6">
                <h3 className="font-semibold text-gray-900">{AUDIENCE_LABEL[aud]}</h3>
                {files === null ? <p className="text-sm text-gray-500">Loading…</p> : list.length === 0 ? (
                  <p className="text-sm text-gray-500">No file uploaded yet. The download box stays hidden on the login page until you upload one.</p>
                ) : (
                  <ul className="divide-y divide-gray-100">
                    {list.map((f) => (
                      <li key={f.id} className="space-y-2 py-3">
                        {editId === f.id ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <input value={editTitle} onChange={(e) => setEditTitle(e.target.value)}
                              className="h-9 min-w-[16rem] rounded-lg border border-gray-300 px-3 text-sm" />
                            <Button size="sm" onClick={() => void saveTitle(f.id)}>Save title</Button>
                            <Button size="sm" variant="ghost" onClick={() => setEditId(null)}>Cancel</Button>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="font-medium text-gray-900">{f.title}</p>
                              <p className="text-xs text-gray-500">{f.file_name} · {fmtAppSize(f.file_size)} · uploaded {f.created_at.slice(0, 16)}</p>
                            </div>
                            <div className="flex flex-wrap gap-2">
                              <a href={`${UPLOAD_BASE}/${f.url}`} download={f.file_name}
                                className="inline-flex items-center gap-1 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50">
                                <Download className="h-4 w-4" /> Download
                              </a>
                              <Button size="sm" variant="outline" onClick={() => { setEditId(f.id); setEditTitle(f.title) }}><Pencil className="mr-1 h-4 w-4" /> Rename</Button>
                              <Button size="sm" variant="outline" disabled={busy} onClick={() => setReplaceId(replaceId === f.id ? null : f.id)}><Upload className="mr-1 h-4 w-4" /> Replace file</Button>
                              <Button size="sm" variant="danger" onClick={() => void remove(f)}><Trash2 className="mr-1 h-4 w-4" /> Delete</Button>
                            </div>
                          </div>
                        )}
                        {replaceId === f.id && (
                          <div className="rounded-lg bg-gray-50 p-3">
                            <input type="file" accept=".apk,application/vnd.android.package-archive"
                              onChange={(e) => void replaceFile(f.id, e.target.files?.[0])}
                              className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-white file:px-3 file:py-2 file:text-sm" />
                            <p className="mt-1 text-xs text-gray-500">Choose the new .apk. The old file is removed once the new one is saved.</p>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          )
        })}
      </div>
    </PanelLayout>
  )
}
