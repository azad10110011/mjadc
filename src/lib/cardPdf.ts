// Session 36: draw a designed card (CardTemplate from the ID Card / Admit Card designer) into a jsPDF page,
// element by element at the same millimetre positions the designer and the print view use.
import type jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { CardElement, CardTemplate, Person, RoutineRow, elementText, watermarkSettings, hasLabelStyle, fieldLabelValue } from '@/lib/idcard'

const PT_TO_MM = 0.3528

/** jsPDF built-in font for a FontKey. */
function pdfFont(f?: string): string {
  return f === 'serif' ? 'times' : f === 'mono' ? 'courier' : 'helvetica'
}
function fStyle(bold?: boolean, italic?: boolean): string {
  return bold && italic ? 'bolditalic' : bold ? 'bold' : italic ? 'italic' : 'normal'
}

export interface CardPdfImages {
  photo?: HTMLImageElement | null
  logo?: HTMLImageElement | null
  signature?: HTMLImageElement | null
  /** QR as a PNG data URL */
  qr?: string
}

/** Load an image so a canvas may read it (CORS). Resolves null when it can't be loaded. */
export function loadImage(src: string | undefined | null): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null)
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = src
  })
}

function rgb(hex: string | undefined, fallback: [number, number, number]): [number, number, number] {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec((hex || '').trim())
  if (!m) return fallback
  let h = m[1]
  if (h.length === 3) h = h.split('').map((c) => c + c).join('')
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
}

// Images are re-encoded small (photo ≤400px JPEG, logo ≤240px PNG) so a class of cards stays a small PDF.
const imgCache = new Map<string, string>()
function imageData(img: HTMLImageElement, maxPx: number, cropAspect: number | null, jpeg: boolean): string | null {
  const key = `${img.src}|${maxPx}|${cropAspect ?? 'x'}|${jpeg}`
  if (imgCache.has(key)) return imgCache.get(key)!
  try {
    let sx = 0, sy = 0, sw = img.naturalWidth, sh = img.naturalHeight
    if (cropAspect) {
      // "cover": crop the centre to the box's shape (same as object-fit: cover on screen)
      if (sw / sh > cropAspect) { const nw = sh * cropAspect; sx = (sw - nw) / 2; sw = nw }
      else { const nh = sw / cropAspect; sy = (sh - nh) / 2; sh = nh }
    }
    const k = Math.min(1, maxPx / Math.max(sw, sh))
    const c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(sw * k)); c.height = Math.max(1, Math.round(sh * k))
    const ctx = c.getContext('2d')!
    if (jpeg) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height) }
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height)
    const url = c.toDataURL(jpeg ? 'image/jpeg' : 'image/png', 0.88)
    imgCache.set(key, url)
    return url
  } catch {
    return null // tainted canvas (no CORS) — skip the image rather than fail the PDF
  }
}

function boxFillAndBorder(doc: jsPDF, el: CardElement, x: number, y: number) {
  const fill = el.bg ? rgb(el.bg, [255, 255, 255]) : null
  const line = el.border ? rgb(el.border, [209, 213, 219]) : null
  if (!fill && !line) return
  if (fill) doc.setFillColor(...fill)
  if (line) { doc.setDrawColor(...line); doc.setLineWidth(0.3) }
  const style = fill && line ? 'FD' : fill ? 'F' : 'S'
  if (el.radius) doc.roundedRect(x, y, el.w, el.h, el.radius, el.radius, style)
  else doc.rect(x, y, el.w, el.h, style)
}

function drawText(doc: jsPDF, el: CardElement, text: string, x: number, y: number) {
  if (!text) return
  const fs = el.fontSize || 8
  doc.setFont(pdfFont(el.font), fStyle(el.bold, el.italic))
  doc.setFontSize(fs)
  doc.setTextColor(...rgb(el.color, [55, 65, 81]))
  const pad = 0.4
  const lineH = fs * PT_TO_MM * 1.15
  const maxLines = Math.max(1, Math.floor((el.h + 0.01) / lineH))
  let lines = doc.splitTextToSize(text, Math.max(1, el.w - pad * 2)) as string[]
  if (lines.length > maxLines) lines = lines.slice(0, maxLines)
  const total = lines.length * lineH
  // vertically centred like the screen (flex column, justify-content: center)
  let by = y + (el.h - total) / 2 + lineH * 0.78
  const align = el.align || 'left'
  const tx = align === 'center' ? x + el.w / 2 : align === 'right' ? x + el.w - pad : x + pad
  for (const ln of lines) {
    doc.text(ln, tx, by, { align })
    by += lineH
  }
}

/**
 * Session 55: draw a labelled field whose title ("Name:") is styled differently from its value.
 * Left-aligned only; the value wraps after the label on the first line, then at full width.
 */
function drawFieldText(doc: jsPDF, el: CardElement, label: string, value: string, x: number, y: number) {
  const pad = 0.4
  const vSize = el.fontSize || 8
  const lSize = el.labelSize ?? vSize
  const lineH = Math.max(vSize, lSize) * PT_TO_MM * 1.15
  const innerW = Math.max(1, el.w - pad * 2)
  const maxLines = Math.max(1, Math.floor((el.h + 0.01) / lineH))
  const labelStr = label ? label + ' ' : ''
  // Measure the label at its own font/size.
  doc.setFont(pdfFont(el.labelFont ?? el.font), fStyle(el.labelBold ?? el.bold, el.labelItalic ?? el.italic))
  doc.setFontSize(lSize)
  const labelW = labelStr ? doc.getTextWidth(labelStr) : 0
  // Wrap the value: first line in the space left of the label, later lines at full width.
  doc.setFont(pdfFont(el.font), fStyle(el.bold, el.italic))
  doc.setFontSize(vSize)
  const words = String(value).split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let cur = ''
  let avail = Math.max(1, innerW - labelW)
  for (const w of words) {
    const test = cur ? cur + ' ' + w : w
    if (!cur || doc.getTextWidth(test) <= avail) { cur = test }
    else { lines.push(cur); cur = w; avail = innerW }
  }
  if (cur || lines.length === 0) lines.push(cur)
  const valLines = lines.slice(0, maxLines)
  const total = valLines.length * lineH
  let by = y + (el.h - total) / 2 + lineH * 0.78
  // Label on the first baseline.
  if (labelStr) {
    doc.setFont(pdfFont(el.labelFont ?? el.font), fStyle(el.labelBold ?? el.bold, el.labelItalic ?? el.italic))
    doc.setFontSize(lSize)
    doc.setTextColor(...rgb(el.labelColor ?? el.color, [55, 65, 81]))
    doc.text(labelStr, x + pad, by)
  }
  // Value lines.
  doc.setFont(pdfFont(el.font), fStyle(el.bold, el.italic))
  doc.setFontSize(vSize)
  doc.setTextColor(...rgb(el.color, [55, 65, 81]))
  valLines.forEach((ln, i) => {
    doc.text(ln, i === 0 ? x + pad + labelW : x + pad, by)
    by += lineH
  })
}

function drawContain(doc: jsPDF, img: HTMLImageElement, el: CardElement, x: number, y: number, maxPx: number) {
  const url = imageData(img, maxPx, null, false)
  if (!url) return
  const ar = img.naturalWidth / img.naturalHeight || 1
  let w = el.w, h = el.w / ar
  if (h > el.h) { h = el.h; w = el.h * ar }
  doc.addImage(url, 'PNG', x + (el.w - w) / 2, y + (el.h - h) / 2, w, h)
}

/** Draw one card with its top-left corner at (ox, oy) mm. */
export function drawCardPdf(
  doc: jsPDF, tpl: CardTemplate, person: Person, audience: string, images: CardPdfImages, ox: number, oy: number,
) {
  // card background
  doc.setFillColor(...rgb(tpl.background, [255, 255, 255]))
  doc.rect(ox, oy, tpl.width_mm, tpl.height_mm, 'F')
  const els = [...tpl.elements].sort((a, b) => (a.z ?? 1) - (b.z ?? 1))
  for (const el of els) {
    const x = ox + el.x, y = oy + el.y
    switch (el.type) {
      case 'box':
        boxFillAndBorder(doc, el, x, y)
        break
      case 'line':
        doc.setFillColor(...rgb(el.color, [0, 0, 0]))
        doc.rect(x, y, el.w, Math.max(el.h, 0.3), 'F')
        break
      case 'field':
      case 'text': {
        boxFillAndBorder(doc, el, x, y)
        // Session 55: a labelled, left-aligned field with its own title style draws label + value separately.
        const seg = fieldLabelValue(el, person, audience)
        if (el.type === 'field' && seg && seg.label && (hasLabelStyle(el) || el.font) && (el.align || 'left') === 'left') {
          drawFieldText(doc, el, seg.label, seg.value, x, y)
        } else {
          drawText(doc, el, elementText(el, person, audience), x, y)
        }
        break
      }
      case 'photo': {
        const url = images.photo ? imageData(images.photo, 400, el.w / el.h, true) : null
        if (url) doc.addImage(url, 'JPEG', x, y, el.w, el.h)
        else {
          doc.setFillColor(243, 244, 246); doc.rect(x, y, el.w, el.h, 'F')
          drawText(doc, { ...el, align: 'center', bold: true, color: '#9ca3af', fontSize: 9 }, 'PHOTO', x, y)
        }
        if (el.border) { doc.setDrawColor(...rgb(el.border, [209, 213, 219])); doc.setLineWidth(0.3); doc.rect(x, y, el.w, el.h, 'S') }
        break
      }
      case 'image': {
        const img = el.src === 'signature' ? images.signature : images.logo
        if (img) drawContain(doc, img, el, x, y, 240)
        break
      }
      case 'qr':
        if (images.qr) {
          const s = Math.min(el.w, el.h)
          doc.addImage(images.qr, 'PNG', x + (el.w - s) / 2, y + (el.h - s) / 2, s, s)
        }
        break
      case 'routine': {
        const rows = (person.__routine as RoutineRow[] | undefined) || []
        const head = rgb(el.bg, [30, 58, 95])
        autoTable(doc, {
          startY: y,
          margin: { left: x },
          tableWidth: el.w,
          theme: 'grid',
          head: [['Date', 'Day', 'Time', 'Subject']],
          body: rows.length ? rows.map((r) => [r.date, r.day, r.time || '-', r.subjects]) : [[{ content: 'No exam routine for this student', colSpan: 4, styles: { halign: 'center' } }]],
          styles: { font: 'helvetica', fontSize: el.fontSize || 8.5, textColor: rgb(el.color, [31, 41, 55]), lineColor: rgb(el.border, [156, 163, 175]), lineWidth: 0.2, cellPadding: 0.9, overflow: 'linebreak' },
          headStyles: { fillColor: head, textColor: [255, 255, 255], fontStyle: 'bold' },
          columnStyles: { 0: { cellWidth: 'wrap' }, 1: { cellWidth: 'wrap' }, 2: { cellWidth: 'wrap' } },
          pageBreak: 'avoid',
          rowPageBreak: 'avoid',
        })
        break
      }
    }
  }
  // Logo watermark (Session 55): a faint overlay (centre at x / y % — Session 57) drawn last, so filled boxes / tables can't hide it.
  const wm = watermarkSettings(tpl, !!images.logo)
  const gs = (doc as unknown as { GState?: new (o: { opacity: number }) => unknown; setGState?: (g: unknown) => void })
  // Drawn on top, so it is only drawn when transparency is available (never a solid logo over the card).
  if (wm && images.logo && gs.GState && gs.setGState) {
    const url = imageData(images.logo, 240, null, false)
    if (url) {
      const ar = images.logo.naturalWidth / images.logo.naturalHeight || 1
      let w = (tpl.width_mm * wm.scale) / 100
      let h = w / ar
      const maxH = (tpl.height_mm * wm.scale) / 100
      if (h > maxH) { h = maxH; w = h * ar }
      try {
        gs.setGState!(new gs.GState!({ opacity: wm.opacity }))
        const cx = ox + (tpl.width_mm * wm.x) / 100, cy = oy + (tpl.height_mm * wm.y) / 100
        doc.addImage(url, 'PNG', cx - w / 2, cy - h / 2, w, h)
      } finally {
        gs.setGState!(new gs.GState!({ opacity: 1 }))
      }
    }
  }
}

/** How many cards of this template fit on one A4 page, and which orientation the page should use. */
export function pageLayout(tpl: CardTemplate, margin = 8, gap = 5) {
  const landscape = tpl.width_mm > 210 - margin * 2 && tpl.width_mm <= 297 - margin * 2
  const pageW = landscape ? 297 : 210
  const pageH = landscape ? 210 : 297
  const perCol = Math.max(1, Math.floor((pageH - margin * 2 + gap) / (tpl.height_mm + gap)))
  const perRow = Math.max(1, Math.floor((pageW - margin * 2 + gap) / (tpl.width_mm + gap)))
  return { landscape, pageW, pageH, perRow, perCol, perPage: perRow * perCol, margin, gap }
}
