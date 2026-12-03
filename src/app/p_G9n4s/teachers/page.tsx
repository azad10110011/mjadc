'use client'

// Student › My Teachers (Session 27): the teachers of the student's subjects. Which details are shown
// is chosen by admin (Admin › Student–Teacher Messages › Teacher info). "Message" opens a conversation.

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Ban, MessageCircle, UserRound } from 'lucide-react'
import { PanelLayout } from '@/components/layout'
import { api, UPLOAD_BASE } from '@/lib/api'

interface TeacherCard {
  user_id: number
  name: string
  subjects: string[]
  info: Record<string, string>
  thread_id: number | null
  unread: number
}

const fmtValue = (key: string, v: string) => {
  if (key === 'joining_date') {
    const d = new Date(v)
    return isNaN(d.getTime()) ? v : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
  }
  if (key === 'gender') return v.charAt(0).toUpperCase() + v.slice(1)
  return v
}

export default function MyTeachersPage() {
  const router = useRouter()
  const [teachers, setTeachers] = useState<TeacherCard[]>([])
  const [labels, setLabels] = useState<Record<string, string>>({})
  const [frozen, setFrozen] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState('')
  const [opening, setOpening] = useState<number | null>(null)

  useEffect(() => {
    api.get<{ data: { teachers: TeacherCard[]; fields: Record<string, string>; frozen: boolean; reason: string | null } }>('/messages/my-teachers')
      .then((r) => { setTeachers(r.data.teachers); setLabels(r.data.fields || {}); setFrozen(r.data.frozen ? r.data.reason : null) })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Could not load your teachers'))
      .finally(() => setLoaded(true))
  }, [])

  const message = async (t: TeacherCard) => {
    setOpening(t.user_id)
    try {
      const id = t.thread_id ?? (await api.post<{ data: { id: number } }>('/messages/threads', { teacher_user_id: t.user_id })).data.id
      router.push(`/p_G9n4s/messages?thread=${id}`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not open the conversation')
      setOpening(null)
    }
  }

  return (
    <PanelLayout role="student" title="My Teachers">
      <div className="mx-auto max-w-5xl space-y-4">
        <p className="rounded-lg bg-blue-50 px-4 py-3 text-sm text-blue-900">
          These are the teachers of your subjects. If you have a problem in a subject, you can send your teacher a message,
          a photo, a video or a voice message.
        </p>
        {frozen && <p className="flex items-center gap-2 rounded-lg bg-amber-50 px-4 py-2.5 text-sm text-amber-900"><Ban className="h-4 w-4 shrink-0" /> {frozen}</p>}
        {error && <p role="alert" className="rounded-lg bg-red-50 px-4 py-2.5 text-sm text-red-700">{error}</p>}
        {!loaded && <p className="py-10 text-center text-sm text-gray-500">Loading…</p>}
        {loaded && !error && teachers.length === 0 && (
          <p className="py-10 text-center text-sm text-gray-500">No teachers were found for your subjects yet. Please contact the college office.</p>
        )}
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {teachers.map((t) => (
            <li key={t.user_id} className="flex flex-col rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
              <div className="flex items-start gap-3">
                {t.info.photo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={`${UPLOAD_BASE}/${t.info.photo}`} alt={t.name} className="h-16 w-16 shrink-0 rounded-full border object-cover" />
                ) : (
                  <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-blue-100 text-blue-600"><UserRound className="h-8 w-8" /></div>
                )}
                <div className="min-w-0">
                  <p className="font-semibold text-gray-900">{t.name}</p>
                  {t.info.designation && <p className="text-sm text-gray-600">{t.info.designation}</p>}
                  <div className="mt-1 flex flex-wrap gap-1">
                    {t.subjects.map((s) => <span key={s} className="rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-800">{s}</span>)}
                  </div>
                </div>
              </div>
              <dl className="mt-3 space-y-1 text-sm">
                {Object.entries(t.info).filter(([k]) => k !== 'photo' && k !== 'designation').map(([k, v]) => (
                  <div key={k} className="flex gap-2">
                    <dt className="w-28 shrink-0 text-gray-500">{labels[k] || k}</dt>
                    <dd className="min-w-0 break-words text-gray-900">
                      {k === 'mobile' || k === 'whatsapp' ? <a href={`tel:${v}`} className="text-blue-700 hover:underline">{v}</a>
                        : k === 'email' ? <a href={`mailto:${v}`} className="text-blue-700 hover:underline">{v}</a>
                          : fmtValue(k, v)}
                    </dd>
                  </div>
                ))}
              </dl>
              <div className="mt-auto pt-4">
                <button type="button" onClick={() => void message(t)} disabled={opening !== null || (!!frozen && !t.thread_id)}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60">
                  <MessageCircle className="h-4 w-4" />
                  {opening === t.user_id ? 'Opening…' : t.thread_id ? 'Open conversation' : 'Message'}
                  {t.unread > 0 && <span className="rounded-full bg-white px-1.5 text-[11px] font-bold text-blue-700">{t.unread}</span>}
                </button>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </PanelLayout>
  )
}
