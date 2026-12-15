'use client'

// Student → Exam Routine (Session 49). Uses GET /api/student/exam-routines.
// Routines of the student's class; by default only the student's own subjects (compulsory,
// selective, optional) are shown, with paper codes ("107 English-1"). Printable.

import { useEffect, useMemo, useState } from 'react'
import { PanelLayout } from '@/components/layout'
import { Button, Card, CardContent } from '@/components/ui'
import { api } from '@/lib/api'
import { CalendarDays, Info, Printer } from 'lucide-react'

interface RoutineSubject {
  name: string
  label: string
  mine: boolean
  optional: boolean
}
interface RoutineEntry {
  exam_date: string
  exam_time: string | null
  subjects: RoutineSubject[]
}
interface ExamRoutine {
  year: string
  exam_name: string
  first_date: string | null
  last_date: string | null
  entries: RoutineEntry[]
}

const fmtDate = (d: string) => {
  const dt = new Date(d + 'T00:00:00')
  return isNaN(dt.getTime()) ? d : dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}
const dayName = (d: string) => {
  const dt = new Date(d + 'T00:00:00')
  return isNaN(dt.getTime()) ? '' : dt.toLocaleDateString('en-GB', { weekday: 'long' })
}
const fmtTime = (t: string | null) => {
  if (!t) return '-'
  const [h, m] = t.split(':').map(Number)
  if (Number.isNaN(h)) return t
  return `${((h + 11) % 12) + 1}:${String(m || 0).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}

export default function StudentExamRoutinePage() {
  const [exams, setExams] = useState<ExamRoutine[] | null>(null)
  const [error, setError] = useState('')
  const [picked, setPicked] = useState(0)
  const [showAll, setShowAll] = useState(false)

  useEffect(() => {
    let alive = true
    api.get<{ data: ExamRoutine[] }>('/student/exam-routines')
      .then((r) => { if (alive) setExams(r.data || []) })
      .catch((e: unknown) => {
        if (!alive) return
        setExams([])
        setError(e instanceof Error ? e.message : 'Could not load the exam routine')
      })
    return () => { alive = false }
  }, [])

  const exam = exams?.[picked] || null
  const today = new Date().toISOString().slice(0, 10)
  const rows = useMemo(() => {
    if (!exam) return []
    return exam.entries
      .map((e) => ({ ...e, subjects: showAll ? e.subjects : e.subjects.filter((s) => s.mine) }))
      .filter((e) => e.subjects.length > 0)
  }, [exam, showAll])
  const next = rows.find((r) => r.exam_date >= today)

  return (
    <PanelLayout role="student" title="Exam Routine">
      <Card className="mb-6 no-print">
        <CardContent className="pt-6">
          <p className="mb-3 text-sm font-semibold text-gray-700">Exams</p>
          {exams === null ? (
            <p className="text-sm text-gray-500">Loading...</p>
          ) : exams.length === 0 ? (
            <p className="flex items-start gap-2 rounded-lg border border-gray-200 bg-gray-50 p-3 text-sm text-gray-600">
              <Info className="mt-0.5 h-4 w-4 shrink-0" /> {error || 'No exam routine has been published for your class yet.'}
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {exams.map((e, i) => (
                <button key={`${e.year}-${e.exam_name}`} type="button" onClick={() => setPicked(i)}
                  className={`rounded-full border px-4 py-1.5 text-sm font-medium transition ${picked === i
                    ? 'border-blue-900 bg-blue-900 text-white'
                    : 'border-gray-300 bg-white text-gray-700 hover:border-blue-900 hover:text-blue-900'}`}>
                  {e.exam_name} {e.year}
                </button>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {exam && (
        <Card>
          <CardContent className="pt-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 no-print">
              <label className="flex items-center gap-2 text-sm text-gray-700">
                <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
                Show all subjects (not only mine)
              </label>
              <Button variant="secondary" size="sm" onClick={() => window.print()}>
                <Printer className="mr-1 h-4 w-4" /> Print
              </Button>
            </div>

            <div className="routine-print">
              <div className="mb-4 text-center">
                {/* every line centred; the logo hangs to the left of the college name */}
                <div className="relative inline-block">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/college_logo.png" alt="" className="absolute right-full top-1/2 mr-3 h-12 w-12 -translate-y-1/2 object-contain" />
                  <h2 className="text-lg font-bold text-gray-900">Miah Jinnah Alam Degree College</h2>
                </div>
                <p className="text-xs text-gray-600">Garaganj, Shailkupa, Jhenaidah</p>
                <p className="mt-2 text-sm text-gray-700">{exam.exam_name} Examination — {exam.year}</p>
                <p className="mt-1 text-xs font-semibold uppercase tracking-wide text-blue-900">
                  Exam Routine{showAll ? '' : ' — my subjects'}
                </p>
              </div>

              {next && (
                <p className="mb-3 flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900 no-print">
                  <CalendarDays className="h-4 w-4 shrink-0" />
                  Next exam: <strong>{next.subjects.map((s) => s.label).join(', ')}</strong> — {dayName(next.exam_date)}, {fmtDate(next.exam_date)}{next.exam_time ? `, ${fmtTime(next.exam_time)}` : ''}
                </p>
              )}

              {rows.length === 0 ? (
                <p className="text-sm text-gray-500">None of your subjects are in this routine yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-sm">
                    <thead>
                      <tr className="bg-gray-100 text-left text-gray-700">
                        <th className="border border-gray-300 px-3 py-2">Date</th>
                        <th className="border border-gray-300 px-3 py-2">Day</th>
                        <th className="border border-gray-300 px-3 py-2">Time</th>
                        <th className="border border-gray-300 px-3 py-2">Subject</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r) => {
                        const done = r.exam_date < today
                        const isNext = next && r.exam_date === next.exam_date
                        return (
                          <tr key={`${r.exam_date}-${r.exam_time}`} className={isNext ? 'bg-blue-50' : done ? 'text-gray-400' : ''}>
                            <td className="whitespace-nowrap border border-gray-300 px-3 py-2">{fmtDate(r.exam_date)}</td>
                            <td className="border border-gray-300 px-3 py-2">{dayName(r.exam_date)}</td>
                            <td className="whitespace-nowrap border border-gray-300 px-3 py-2">{fmtTime(r.exam_time)}</td>
                            <td className="border border-gray-300 px-3 py-2">
                              {r.subjects.map((s, i) => (
                                <span key={s.name}>
                                  {i > 0 && ', '}
                                  <span className={showAll && s.mine ? 'font-semibold text-blue-900' : ''}>{s.label}</span>
                                  {s.optional && <span className="ml-1 text-xs text-gray-500">(optional)</span>}
                                </span>
                              ))}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              {showAll && rows.length > 0 && (
                <p className="mt-2 text-xs text-gray-500">Your subjects are shown in bold.</p>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      <style jsx>{`
        @media print {
          :global(aside), :global(header) { display: none !important; }
          :global(.flex-1.overflow-auto) { overflow: visible !important; padding: 0 !important; }
          :global(.flex.min-h-screen), :global(.flex.flex-1.flex-col) { display: block !important; }
          :global(.no-print) { display: none !important; }
          :global(body) { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        }
      `}</style>
    </PanelLayout>
  )
}
