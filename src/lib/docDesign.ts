// Shared look settings for the printable Transcript and Admit Card (Session 131).
// The academic layout is unchanged; these feed CSS variables + orientation into the document.

export type DocType = 'transcript' | 'admit_card'

export interface DocDesign {
  orientation: 'portrait' | 'landscape'
  bg: string
  text: string
  accent: string
  accent_text: string
  title: string
  border: string
  font: 'serif' | 'sans'
  scale: number
  watermark_opacity: number
}

export const DOC_DESIGN_DEFAULTS: Record<DocType, DocDesign> = {
  transcript: {
    orientation: 'portrait', bg: '#ffffff', text: '#0f172a',
    accent: '#1e3a8a', accent_text: '#ffffff', title: '#b91c1c', border: '#94a3b8',
    font: 'serif', scale: 100, watermark_opacity: 12,
  },
  admit_card: {
    orientation: 'portrait', bg: '#ffffff', text: '#1f2937',
    accent: '#1e3a5f', accent_text: '#ffffff', title: '#b45309', border: '#9ca3af',
    font: 'serif', scale: 100, watermark_opacity: 8,
  },
}

export function fontStack(font: DocDesign['font']): string {
  return font === 'sans' ? "'Segoe UI', Arial, Helvetica, sans-serif" : "'Times New Roman', Times, serif"
}

// Hex (#rgb / #rrggbb) → [r,g,b], for the jsPDF admit-card path.
export function hexToRgb(hex: string): [number, number, number] {
  let h = (hex || '').replace('#', '').trim()
  if (h.length === 3) h = h.split('').map((c) => c + c).join('')
  const n = parseInt(h.slice(0, 6) || '000000', 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

// Mix an rgb toward white by pct (0..1) — derives light tints from the accent.
export function mixWhite(rgb: [number, number, number], pct: number): [number, number, number] {
  return rgb.map((c) => Math.round(c + (255 - c) * pct)) as [number, number, number]
}

// CSS custom properties applied to the document root. The document CSS references these as var(--doc-*),
// and derives lighter tints of the accent with color-mix so one accent recolours the whole sheet.
export function docDesignVars(d: DocDesign): React.CSSProperties {
  return {
    ['--doc-bg' as string]: d.bg,
    ['--doc-text' as string]: d.text,
    ['--doc-accent' as string]: d.accent,
    ['--doc-accent-text' as string]: d.accent_text,
    ['--doc-title' as string]: d.title,
    ['--doc-border' as string]: d.border,
    ['--doc-font' as string]: fontStack(d.font),
  } as React.CSSProperties
}
