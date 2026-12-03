'use client'

// Teacher › My Students (Session 32): the students of the teacher's subjects, by class.
// Message one student (opens the conversation), the ticked students, or everyone shown —
// text, photo, video or voice (one message lands in each student's own conversation).

import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import * as XLSX from 'xlsx'
import { PanelLayout } from '@/components/layout'
import { Button, Card, CardContent } from '@/components/ui'
import { api, UPLOAD_BASE } from '@/lib/api'
import { Composer, uploadWithProgress, type SendFn, CloseButton } from '@/components/messaging/Chat'
import { Ban, CheckCircle2, FileSpreadsheet, MessageCircle, Search, Send, Users } from 'lucide-react'

interface Student {
  id: number
  user_id: number | null
  student_id: string
  name: string
  class: string
  class_roll: string | null
  student_group: string | null
  gender: string | null
  academic_session: string | null
  photo_path: string | null
  can_message: boolean
  subjects: string[]
  thread_id: number | null
  unread: number
}
interface Payload { class: string; classes: string[]; subjects: string[]; students: Student[]; frozen: boolean; reason: string | null }

const selectCls = 'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500'

export default function TeacherMyStudentsPage() {
  const router = useRouter()
  const [cls, setCls] = useState('')
  const [subject, setSubject] = useState('')
  const [data, setData] = useState<Payload | null>(null)
  const [loadedKey, setLoadedKey] = useState('')
  const [error, setError] = useState('')
  const [group, setGroup] = useState('')
  const [q, setQ] = useState('')
  const [picked, setPicked] = useState<Set<number>>(new Set())
  const [compose, setCompose] = useState<Student[] | null>(null)
  const [opening, setOpening] = useState<number | null>(null)

  const key = `${cls}|${subject}`
  const loading = loadedKey !== key
  useEffect(() => {
    let alive = true
    api.get<{ data: Payload }>(`/messages/my-students?class=${encodeURIComponent(cls)}&subject=${encodeURIComponent(subject)}`)
      .then((r) => {
        if (!alive) return
        setData(r.data); setError(''); setPicked(new Set()); setLoadedKey(key)
      })
      .catch((e: unknown) => { if (alive) { setError(e instanceof Error ? e.message : 'Could not load students'); setLoadedKey(key) } })
    return () => { alive = false }
  }, [cls, subject, key])

  const students = useMemo(() => data?.students || [], [data])
  const groups = useMemo(() => Array.from(new Set(students.map((s) => s.student_group).filter((g): g is string => !!g))).sort(), [students])
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase()
    return students.filter((s) => (!group || s.student_group === group)
      && (!t || s.name.toLowerCase().includes(t) || s.student_id.includes(t) || (s.class_roll || '') === t))
  }, [students, group, q])
  const shownMessageable = shown.filter((s) => s.can_message && s.user_id)
  const allPicked = shownMessageable.length > 0 && shownMessageable.every((s) => picked.has(s.id))
  const pickedList = students.filter((s) => picked.has(s.id))

  const toggle = (id: number) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const toggleAll = () => setPicked((p) => {
    const n = new Set(p)
    if (allPicked) shownMessageable.forEach((s) => n.delete(s.id)); else shownMessageable.forEach((s) => n.add(s.id))
    return n
  })

  const openChat = async (s: Student) => {
    if (!s.user_id) return
    if (s.thread_id) { router.push(`/p_R2t9b/messages?thread=${s.thread_id}`); return }
    setOpening(s.id)
    try {
      const r = await api.post<{ data: { id: number } }>('/messages/threads', { student_user_id: s.user_id })
      router.push(`/p_R2t9b/messages?thread=${r.data.id}`)
    } catch (e) { alert(e instanceof Error ? e.message : 'Could not open the conversation') } finally { setOpening(null) }
  }

  const excel = () => {
    const rows = shown.map((s, i) => ({
      SL: i + 1, 'Student ID': s.student_id, Name: s.name, Roll: s.class_roll || '', Group: s.student_group || '',
      Class: s.class, 'HSC Batch': s.academic_session || '', Subjects: s.subjects.join(', '),
    }))
    const ws = XLSX.utils.json_to_sheet(rows)
    ws['!cols'] = [{ wch: 5 }, { wch: 12 }, { wch: 30 }, { wch: 7 }, { wch: 16 }, { wch: 7 }, { wch: 10 }, { wch: 40 }]
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'My Students')
    XLSX.writeFile(wb, `My_Students_${data?.class || cls}${subject ? '_' + subject.replace(/\W+/g, '_') : ''}${group ? '_' + group.replace(/\W+/g, '_') : ''}.xlsx`)
  }

  const frozen = data?.frozen

  return (
    <PanelLayout role="teacher" title="My Students">
      <div className="mx-auto max-w-6xl space-y-4">
        <Card>
          <CardContent className="space-y-3 pt-6">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label htmlFor="ms-class" className="mb-1 block text-sm font-medium text-gray-700">Class</label>
                <select id="ms-class" className={selectCls} value={cls || data?.class || ''} onChange={(e) => setCls(e.target.value)}>
                  {(data?.classes || ['11th', '12th']).map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="ms-subject" className="mb-1 block text-sm font-medium text-gray-700">Subject</label>
                <select id="ms-subject" className={selectCls} value={subject} onChange={(e) => setSubject(e.target.value)}>
                  <option value="">All my subjects</option>
                  {(data?.subjects || []).map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="ms-group" className="mb-1 block text-sm font-medium text-gray-700">Group</label>
                <select id="ms-group" className={selectCls} value={group} onChange={(e) => setGroup(e.target.value)}>
                  <option value="">All groups</option>
                  {groups.map((g) => <option key={g} value={g}>{g}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="ms-q" className="mb-1 block text-sm font-medium text-gray-700">Search</label>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                  <input id="ms-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, ID or roll"
                    className="w-full rounded-lg border border-gray-300 py-2 pl-9 pr-3 text-sm" />
                </div>
              </div>
            </div>
            {data && data.subjects.length === 0 && (
              <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">No subjects are assigned to you yet. Ask the admin to set your subjects.</p>
            )}
            {frozen && (
              <p className="flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900"><Ban className="h-4 w-4" /> {data?.reason || 'Messaging is turned off for you.'}</p>
            )}
          </CardContent>
        </Card>

        {error && <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

        <Card>
          <CardContent className="space-y-3 pt-6">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-gray-900">
                <Users className="h-4 w-4 text-blue-600" /> {loading ? 'Loading…' : `${shown.length} student${shown.length === 1 ? '' : 's'}`}
              </span>
              {picked.size > 0 && <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-semibold text-blue-800">{picked.size} selected</span>}
              <span className="flex-1" />
              <Button variant="outline" size="sm" onClick={excel} disabled={!shown.length}><FileSpreadsheet className="mr-1 h-4 w-4" /> Excel</Button>
              <Button variant="secondary" size="sm" disabled={!!frozen || !picked.size} onClick={() => setCompose(pickedList)}>
                <Send className="mr-1 h-4 w-4" /> Message selected{picked.size ? ` (${picked.size})` : ''}
              </Button>
              <Button size="sm" disabled={!!frozen || !shownMessageable.length} onClick={() => setCompose(shownMessageable)}>
                <Send className="mr-1 h-4 w-4" /> Message all shown ({shownMessageable.length})
              </Button>
            </div>

            <div className="overflow-x-auto rounded-lg border border-gray-200">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                  <tr>
                    <th className="w-10 px-3 py-2.5">
                      <input type="checkbox" aria-label="Select all shown" checked={allPicked} onChange={toggleAll} disabled={!shownMessageable.length} className="h-4 w-4" />
                    </th>
                    <th className="px-3 py-2.5">Student</th>
                    <th className="hidden px-3 py-2.5 sm:table-cell">Roll</th>
                    <th className="hidden px-3 py-2.5 md:table-cell">Group</th>
                    <th className="hidden px-3 py-2.5 lg:table-cell">Your subject</th>
                    <th className="px-3 py-2.5 text-right">Message</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {shown.map((s) => (
                    <tr key={s.id} className={picked.has(s.id) ? 'bg-blue-50/60' : 'hover:bg-gray-50'}>
                      <td className="px-3 py-2">
                        <input type="checkbox" aria-label={`Select ${s.name}`} checked={picked.has(s.id)} onChange={() => toggle(s.id)}
                          disabled={!s.can_message} className="h-4 w-4" />
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-2.5">
                          {s.photo_path
                            ? <img src={`${UPLOAD_BASE}/${s.photo_path}`} alt="" loading="lazy" className="h-9 w-9 shrink-0 rounded-full object-cover" />
                            : <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gray-200 text-xs font-semibold text-gray-600">{s.name.trim().charAt(0)}</span>}
                          <div className="min-w-0">
                            <p className="truncate font-medium text-gray-900">{s.name}</p>
                            <p className="font-mono text-xs text-gray-500">{s.student_id}<span className="sm:hidden">{s.class_roll ? ` · Roll ${s.class_roll}` : ''}</span></p>
                          </div>
                        </div>
                      </td>
                      <td className="hidden px-3 py-2 text-gray-700 sm:table-cell">{s.class_roll || '-'}</td>
                      <td className="hidden px-3 py-2 text-gray-700 md:table-cell">{s.student_group || '-'}</td>
                      <td className="hidden px-3 py-2 text-xs text-gray-600 lg:table-cell">{s.subjects.join(', ')}</td>
                      <td className="px-3 py-2 text-right">
                        {s.can_message ? (
                          <button type="button" onClick={() => void openChat(s)} disabled={opening === s.id}
                            className="relative inline-flex items-center gap-1 rounded-full border border-blue-200 bg-white px-3 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50 disabled:opacity-50">
                            <MessageCircle className="h-3.5 w-3.5" /> {opening === s.id ? 'Opening…' : 'Chat'}
                            {s.unread > 0 && <span className="absolute -right-1.5 -top-1.5 rounded-full bg-red-600 px-1.5 text-[10px] font-bold text-white">{s.unread}</span>}
                          </button>
                        ) : <span className="text-xs text-gray-400">No login</span>}
                      </td>
                    </tr>
                  ))}
                  {!loading && shown.length === 0 && (
                    <tr><td colSpan={6} className="px-3 py-8 text-center text-gray-500">No students found for this selection.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      </div>

      {compose && <GroupMessage to={compose} onClose={(sent) => { setCompose(null); if (sent) setPicked(new Set()) }} />}
    </PanelLayout>
  )
}

/** Send one message (text / photo / video / voice) to many students. */
function GroupMessage({ to, onClose }: { to: Student[]; onClose: (sent: boolean) => void }) {
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState('')
  const [log, setLog] = useState<string[]>([])
  const ids = to.filter((s) => s.user_id).map((s) => s.user_id).join(',')

  const onSend: SendFn = async (fd, label) => {
    fd.append('student_user_ids', ids)
    setBusy(true); setProgress(label)
    try {
      const r = await uploadWithProgress<{ data: { sent: number; skipped: number } }>('/messages/broadcast', fd,
        (pct) => setProgress(pct < 100 ? `${label}… ${pct}%` : `${label}…`))
      const kind = String(fd.get('kind') || 'text')
      const what = kind === 'text' ? 'Message' : kind === 'image' ? 'Photo' : kind === 'video' ? 'Video' : 'Voice message'
      setLog((l) => [...l, `${what} sent to ${r.data.sent} student${r.data.sent === 1 ? '' : 's'}${r.data.skipped ? ` (${r.data.skipped} skipped)` : ''}`])
    } finally { setBusy(false); setProgress('') }
  }

  const names = to.slice(0, 6).map((s) => s.name.trim()).join(', ') + (to.length > 6 ? ` +${to.length - 6} more` : '')
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center" role="dialog" aria-modal="true" aria-label="Message students">
      <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl bg-white shadow-xl sm:rounded-2xl">
        <div className="flex items-start gap-2 border-b border-gray-200 px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-gray-900">Message {to.length} student{to.length === 1 ? '' : 's'}</p>
            <p className="line-clamp-2 text-xs text-gray-500">To: {names}</p>
          </div>
          <CloseButton onClick={() => onClose(log.length > 0)} />
        </div>
        <div className="min-h-[80px] flex-1 space-y-2 overflow-y-auto bg-gray-50 px-4 py-3 text-sm">
          {log.length === 0
            ? <p className="text-gray-500">Each student gets this message in their own conversation with you, and can reply to you privately. You can send text, a photo, a video or a voice message.</p>
            : log.map((l, i) => <p key={i} className="flex items-center gap-2 rounded-lg bg-green-50 px-3 py-2 text-green-800"><CheckCircle2 className="h-4 w-4 shrink-0" /> {l}</p>)}
        </div>
        <Composer onSend={onSend} busy={busy} progress={progress} />
      </div>
    </div>
  )
}
