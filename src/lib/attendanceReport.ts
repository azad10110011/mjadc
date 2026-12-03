// Attendance reports (Session 30): numbers + Excel / PDF builders for
// Teacher → Attendance Report (one subject, day by day) and Admin → Attendance Report
// (one subject, or every subject of a class with each student's average).

import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import * as XLSX from 'xlsx'
import { COLLEGE, COLLEGE_ADDR, finishPdf, loadLogo } from '@/lib/examPdf'

export interface RepStudent { id: number; student_id: string; name: string; student_group: string | null; class_roll: string | null }
export interface Register { dates: string[]; students: (RepStudent & { marks: Record<string, 'P' | 'A'> })[] }
export interface Summary { subjects: string[]; students: (RepStudent & { cells: Record<string, { held: number; attended: number }> })[] }

export interface RegisterRow { s: RepStudent; marks: Record<string, 'P' | 'A'>; held: number; present: number; absent: number; pct: number | null }
export interface SummaryRow {
  s: RepStudent
  cells: Record<string, { held: number; attended: number; pct: number }>
  average: number | null   // mean of the subject percentages
  held: number; attended: number
  overall: number | null   // all subjects together: attended / held
}

export const pct = (a: number, h: number): number | null => (h > 0 ? Math.round((a / h) * 1000) / 10 : null)
export const pctText = (v: number | null | undefined) => (v === null || v === undefined ? '-' : `${v}%`)
export const dmy = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`
const mean = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null)

export function registerRows(r: Register): RegisterRow[] {
  return r.students.map((s) => {
    const marks = s.marks || {}
    let present = 0, absent = 0
    for (const d of r.dates) { if (marks[d] === 'P') present++; else if (marks[d] === 'A') absent++ }
    const held = present + absent
    return { s, marks, held, present, absent, pct: pct(present, held) }
  })
}

export function summaryRows(sum: Summary): SummaryRow[] {
  return sum.students.map((s) => {
    const cells: SummaryRow['cells'] = {}
    let held = 0, attended = 0
    const ps: number[] = []
    for (const sub of sum.subjects) {
      const c = s.cells?.[sub]
      if (!c || c.held <= 0) continue
      const p = pct(c.attended, c.held) as number
      cells[sub] = { held: c.held, attended: c.attended, pct: p }
      held += c.held; attended += c.attended; ps.push(p)
    }
    return { s, cells, average: mean(ps), held, attended, overall: pct(attended, held) }
  })
}

/** Class average of each subject (mean of the students' percentages) + of the Average column. */
export function subjectAverages(rows: SummaryRow[], subjects: string[]) {
  const per: Record<string, number | null> = {}
  for (const sub of subjects) per[sub] = mean(rows.filter((r) => r.cells[sub]).map((r) => r.cells[sub].pct))
  return { per, average: mean(rows.map((r) => r.average).filter((v): v is number => v !== null)) }
}

export interface ReportMeta { cls: string; subject?: string; teacher?: string; group?: string; from?: string; to?: string }

export function periodText(m: ReportMeta, dates?: string[]) {
  if (m.from || m.to) return `${m.from ? dmy(m.from) : 'start'} to ${m.to ? dmy(m.to) : 'today'}`
  if (dates && dates.length) return `${dmy(dates[0])} to ${dmy(dates[dates.length - 1])}`
  return 'All dates'
}

const safe = (s: string) => s.replace(/[^\w.-]+/g, '_').replace(/_+/g, '_')
export function fileBase(m: ReportMeta) {
  return safe(['Attendance', m.subject || 'All_Subjects', m.cls, m.group || '', m.from || '', m.to || ''].filter(Boolean).join('_'))
}

// ---------------------------------------------------------------- Excel
const sheetName = (s: string) => s.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31)

export function registerWorkbook(reg: Register, rows: RegisterRow[], m: ReportMeta): XLSX.WorkBook {
  const wb = XLSX.utils.book_new()
  const info = [[`${COLLEGE} — Attendance Report`], [`Subject: ${m.subject}`, `Class: ${m.cls}`, m.group ? `Group: ${m.group}` : '', m.teacher ? `Teacher: ${m.teacher}` : ''], [`Period: ${periodText(m, reg.dates)}`, `Classes taken: ${reg.dates.length}`], []]
  const sum = XLSX.utils.aoa_to_sheet([
    ...info,
    ['SL', 'Student ID', 'Name', 'Group', 'Classes', 'Present', 'Absent', 'Attendance %'],
    ...rows.map((r, i) => [i + 1, r.s.student_id, r.s.name, r.s.student_group || '', r.held, r.present, r.absent, r.pct ?? '']),
  ])
  sum['!cols'] = [{ wch: 5 }, { wch: 12 }, { wch: 30 }, { wch: 16 }, { wch: 9 }, { wch: 9 }, { wch: 9 }, { wch: 13 }]
  XLSX.utils.book_append_sheet(wb, sum, 'Summary')
  const day = XLSX.utils.aoa_to_sheet([
    ...info,
    ['SL', 'Student ID', 'Name', ...reg.dates.map(dmy), 'Present', 'Absent', '%'],
    ...rows.map((r, i) => [i + 1, r.s.student_id, r.s.name, ...reg.dates.map((d) => r.marks[d] || ''), r.present, r.absent, r.pct ?? '']),
  ])
  day['!cols'] = [{ wch: 5 }, { wch: 12 }, { wch: 28 }, ...reg.dates.map(() => ({ wch: 10 })), { wch: 8 }, { wch: 8 }, { wch: 7 }]
  XLSX.utils.book_append_sheet(wb, day, 'Day by Day')
  return wb
}

export function summaryWorkbook(sum: Summary, rows: SummaryRow[], m: ReportMeta): XLSX.WorkBook {
  const wb = XLSX.utils.book_new()
  const avg = subjectAverages(rows, sum.subjects)
  const info = [[`${COLLEGE} — Attendance Report (all subjects)`], [`Class: ${m.cls}`, m.group ? `Group: ${m.group}` : 'All groups', `Period: ${periodText(m)}`], ['% = classes attended ÷ classes taken for that subject. Average = mean of the subject percentages. Overall = all subjects together.'], []]
  const pctSheet = XLSX.utils.aoa_to_sheet([
    ...info,
    ['SL', 'Student ID', 'Name', 'Group', ...sum.subjects.map((s) => `${s} %`), 'Average %', 'Classes', 'Attended', 'Overall %'],
    ...rows.map((r, i) => [i + 1, r.s.student_id, r.s.name, r.s.student_group || '', ...sum.subjects.map((s) => r.cells[s]?.pct ?? ''), r.average ?? '', r.held, r.attended, r.overall ?? '']),
    ['', '', 'Subject average', '', ...sum.subjects.map((s) => avg.per[s] ?? ''), avg.average ?? '', '', '', ''],
  ])
  pctSheet['!cols'] = [{ wch: 5 }, { wch: 12 }, { wch: 28 }, { wch: 14 }, ...sum.subjects.map(() => ({ wch: 14 })), { wch: 10 }, { wch: 8 }, { wch: 9 }, { wch: 10 }]
  XLSX.utils.book_append_sheet(wb, pctSheet, 'Percentage')
  const det = XLSX.utils.aoa_to_sheet([
    ...info.slice(0, 3), ['Each cell = attended / classes taken'], [],
    ['SL', 'Student ID', 'Name', 'Group', ...sum.subjects, 'Total'],
    ...rows.map((r, i) => [i + 1, r.s.student_id, r.s.name, r.s.student_group || '', ...sum.subjects.map((s) => (r.cells[s] ? `${r.cells[s].attended}/${r.cells[s].held}` : '')), `${r.attended}/${r.held}`]),
  ])
  det['!cols'] = [{ wch: 5 }, { wch: 12 }, { wch: 28 }, { wch: 14 }, ...sum.subjects.map(() => ({ wch: 14 })), { wch: 10 }]
  XLSX.utils.book_append_sheet(wb, det, sheetName('Attended of Taken'))
  return wb
}

// ---------------------------------------------------------------- PDF
const BLUE: [number, number, number] = [30, 58, 138]
const tableStyle = {
  styles: { fontSize: 8, cellPadding: 1.3, lineColor: [203, 213, 225] as [number, number, number], lineWidth: 0.1 },
  headStyles: { fillColor: BLUE, textColor: 255, fontStyle: 'bold' as const, halign: 'center' as const },
  alternateRowStyles: { fillColor: [241, 245, 249] as [number, number, number] },
}
const ascii = (s: string) => s.replace(/[—–]/g, '-').replace(/[^\x20-\x7E]/g, '')

/** Short column headings for the PDF matrix. */
const shortSub = (s: string) =>
  ascii(s).replace(/Information\s+(and|&)\s+Communications?\s+Technology/i, 'ICT').replace(/Higher Mathematics/i, 'Higher Math')

function pdfDoc(logo: string | null, title: string, line: string) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
  const W = doc.internal.pageSize.getWidth()
  const header = () => {
    if (logo) doc.addImage(logo, 'PNG', 12, 7, 14, 14, 'logo', 'FAST')
    doc.setFont('times', 'bold'); doc.setFontSize(15); doc.setTextColor(...BLUE)
    doc.text(COLLEGE, W / 2, 12, { align: 'center' })
    doc.setFont('times', 'normal'); doc.setFontSize(9); doc.setTextColor(60)
    doc.text(COLLEGE_ADDR, W / 2, 16.5, { align: 'center' })
    doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(0)
    doc.text(ascii(title), W / 2, 22.5, { align: 'center' })
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9)
    doc.text(ascii(line), W / 2, 27.5, { align: 'center' })
    doc.setDrawColor(...BLUE); doc.setLineWidth(0.4); doc.line(12, 30, W - 12, 30)
  }
  return { doc, header, top: 34 }
}

function footer(doc: jsPDF) {
  const n = doc.getNumberOfPages()
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight()
  const when = new Date().toLocaleString('en-GB')
  for (let i = 1; i <= n; i++) {
    doc.setPage(i); doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(110)
    doc.text(`Generated ${when}`, 12, H - 6)
    doc.text(`Page ${i} of ${n}`, W - 12, H - 6, { align: 'right' })
  }
}

/** Red below 60 %, amber below 75 %. */
const pctColor = (v: number | null): [number, number, number] | undefined =>
  v === null ? undefined : v < 60 ? [185, 28, 28] : v < 75 ? [180, 83, 9] : undefined

export async function registerPdf(reg: Register, rows: RegisterRow[], m: ReportMeta, mode: 'download' | 'print' = 'download') {
  const logo = await loadLogo()
  const line = [`Subject: ${m.subject}`, `Class: ${m.cls}`, m.group && `Group: ${m.group}`, m.teacher && `Teacher: ${m.teacher}`, `Period: ${periodText(m, reg.dates)}`, `Classes taken: ${reg.dates.length}`].filter(Boolean).join('   |   ')
  const { doc, header, top } = pdfDoc(logo, 'Subject Attendance Report', line)
  const margin = { top, left: 12, right: 12, bottom: 14 }

  autoTable(doc, {
    ...tableStyle, startY: top, margin,
    head: [['SL', 'Student ID', 'Name', 'Group', 'Classes', 'Present', 'Absent', 'Attendance %']],
    body: rows.map((r, i) => [String(i + 1), r.s.student_id, ascii(r.s.name), r.s.student_group || '-', String(r.held), String(r.present), String(r.absent), pctText(r.pct)]),
    columnStyles: { 0: { halign: 'center', cellWidth: 10 }, 1: { cellWidth: 24 }, 4: { halign: 'center' }, 5: { halign: 'center' }, 6: { halign: 'center' }, 7: { halign: 'center', fontStyle: 'bold' } },
    didParseCell: (d) => { if (d.section === 'body' && d.column.index === 7) { const c = pctColor(rows[d.row.index]?.pct ?? null); if (c) d.cell.styles.textColor = c } },
    didDrawPage: header,
  })

  if (reg.dates.length) {
    doc.addPage()
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.text('Day by day (P = present, A = absent)', 12, top + 1)
    const dateCols = Object.fromEntries(reg.dates.map((_, i) => [i + 3, { halign: 'center' as const, cellWidth: 9 }]))
    autoTable(doc, {
      ...tableStyle, startY: top + 4, margin,
      styles: { ...tableStyle.styles, fontSize: 7, cellPadding: 0.9 },
      head: [['SL', 'Student ID', 'Name', ...reg.dates.map((d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`), 'P', 'A', '%']],
      body: rows.map((r, i) => [String(i + 1), r.s.student_id, ascii(r.s.name), ...reg.dates.map((d) => r.marks[d] || ''), String(r.present), String(r.absent), pctText(r.pct)]),
      columnStyles: {
        0: { halign: 'center', cellWidth: 8 }, 1: { cellWidth: 20 }, 2: { cellWidth: 42 }, ...dateCols,
        [3 + reg.dates.length]: { halign: 'center', cellWidth: 8 }, [4 + reg.dates.length]: { halign: 'center', cellWidth: 8 },
        [5 + reg.dates.length]: { halign: 'center', cellWidth: 13, fontStyle: 'bold' },
      },
      horizontalPageBreak: true, horizontalPageBreakRepeat: [0, 1, 2],
      didParseCell: (d) => { if (d.section === 'body' && d.cell.raw === 'A') { d.cell.styles.textColor = [185, 28, 28]; d.cell.styles.fontStyle = 'bold' } },
      didDrawPage: header,
    })
  }
  footer(doc)
  finishPdf(doc, `${fileBase(m)}.pdf`, mode)
}

export async function summaryPdf(sum: Summary, rows: SummaryRow[], m: ReportMeta, mode: 'download' | 'print' = 'download') {
  const logo = await loadLogo()
  const avg = subjectAverages(rows, sum.subjects)
  const line = [`Class: ${m.cls}`, m.group ? `Group: ${m.group}` : 'All groups', `Period: ${periodText(m)}`, `Students: ${rows.length}`].join('   |   ')
  const { doc, header, top } = pdfDoc(logo, 'Attendance Report - All Subjects & Average', line)
  const n = sum.subjects.length
  const body = [
    ...rows.map((r, i) => [String(i + 1), r.s.student_id, ascii(r.s.name), ...sum.subjects.map((s) => pctText(r.cells[s]?.pct)), pctText(r.average), pctText(r.overall)]),
    ['', '', 'Subject average', ...sum.subjects.map((s) => pctText(avg.per[s])), pctText(avg.average), ''],
  ]
  const pctAt = (row: number, col: number): number | null => {
    const r = rows[row]
    if (!r) return null
    if (col >= 3 && col < 3 + n) return r.cells[sum.subjects[col - 3]]?.pct ?? null
    if (col === 3 + n) return r.average
    if (col === 4 + n) return r.overall
    return null
  }
  // fit every subject on one page width when possible (277 mm usable − SL/ID/Name 68 − Average/Overall 30)
  const subW = Math.max(14, Math.min(24, Math.floor((277 - 68 - 30) / Math.max(n, 1))))
  const numCols = Object.fromEntries(Array.from({ length: n }, (_, i) => [i + 3, { halign: 'center' as const, cellWidth: subW }]))
  autoTable(doc, {
    ...tableStyle, startY: top, margin: { top, left: 12, right: 12, bottom: 14 },
    styles: { ...tableStyle.styles, fontSize: n > 10 ? 6.5 : 7.5 },
    head: [['SL', 'Student ID', 'Name', ...sum.subjects.map(shortSub), 'Average', 'Overall']],
    body,
    columnStyles: { 0: { halign: 'center', cellWidth: 8 }, 1: { cellWidth: 20 }, 2: { cellWidth: 40 }, ...numCols, [3 + n]: { halign: 'center', fontStyle: 'bold', cellWidth: 15 }, [4 + n]: { halign: 'center', cellWidth: 15 } },
    horizontalPageBreak: 68 + n * subW + 30 > 277, horizontalPageBreakRepeat: [0, 1, 2],
    didParseCell: (d) => {
      if (d.section !== 'body') return
      if (d.row.index === rows.length) { d.cell.styles.fontStyle = 'bold'; d.cell.styles.fillColor = [224, 231, 255]; return }
      const c = pctColor(pctAt(d.row.index, d.column.index))
      if (c) d.cell.styles.textColor = c
    },
    didDrawPage: header,
  })
  const y = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? top
  doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(90)
  doc.text('% = classes attended / classes taken for that subject.  Average = mean of the subject percentages.  Overall = all subjects together.  Red < 60%, amber < 75%.', 12, Math.min(y + 5, doc.internal.pageSize.getHeight() - 10))
  footer(doc)
  finishPdf(doc, `${fileBase(m)}.pdf`, mode)
}

export function saveWorkbook(wb: XLSX.WorkBook, m: ReportMeta) {
  XLSX.writeFile(wb, `${fileBase(m)}.xlsx`)
}
