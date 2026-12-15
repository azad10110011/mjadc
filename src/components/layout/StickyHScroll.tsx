'use client'

// Frozen bottom scrollbar for EVERY wide table in the panels (Session 42).
// Finds the horizontally scrollable box (overflow-x auto/scroll) that is on screen while its own
// scrollbar is below the bottom of the window, and shows a copy of that scrollbar fixed to the bottom
// of the window — dragging either one scrolls the other. Works on every panel page without changing
// the pages. Boxes that already have their own pinned bar (DataTable stickyScrollbar) carry
// data-hscroll-own and are skipped.

import { useEffect, useRef, useState } from 'react'
import { usePathname } from 'next/navigation'

const SELECTOR = '.overflow-x-auto, .overflow-auto, .overflow-x-scroll, .overflow-scroll, [data-hscroll]'

interface Bar { left: number; width: number; scrollW: number }

export function StickyHScroll() {
  const pathname = usePathname()
  const barRef = useRef<HTMLDivElement>(null)
  const target = useRef<HTMLElement | null>(null)
  const [bar, setBar] = useState<Bar | null>(null)

  useEffect(() => {
    let raf = 0
    const pick = (): HTMLElement | null => {
      const vh = window.innerHeight
      let best: HTMLElement | null = null
      let bestArea = 0
      document.querySelectorAll<HTMLElement>(SELECTOR).forEach((el) => {
        if (el.hasAttribute('data-hscroll-own') || el.closest('[role="dialog"], .no-hscroll')) return
        if (el.scrollWidth <= el.clientWidth + 1) return
        const ox = getComputedStyle(el).overflowX
        if (ox !== 'auto' && ox !== 'scroll') return
        const r = el.getBoundingClientRect()
        // its own scrollbar is below the window, and enough of the box is on screen
        if (r.width < 50 || r.bottom <= vh + 1 || r.top >= vh - 60) return
        const area = (Math.min(r.bottom, vh) - Math.max(r.top, 0)) * r.width
        if (area > bestArea) { bestArea = area; best = el }
      })
      return best
    }
    const update = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        const el = pick()
        target.current = el
        setBar((prev) => {
          if (!el) return null
          const r = el.getBoundingClientRect()
          const next = { left: Math.round(r.left), width: Math.round(r.width), scrollW: el.scrollWidth }
          return prev && prev.left === next.left && prev.width === next.width && prev.scrollW === next.scrollW ? prev : next
        })
        const b = barRef.current
        if (el && b && Math.abs(b.scrollLeft - el.scrollLeft) > 0.5) b.scrollLeft = el.scrollLeft
      })
    }
    // the table box scrolled sideways → move the copy
    const onScroll = (e: Event) => {
      const el = target.current
      if (el && e.target === el) {
        const b = barRef.current
        if (b && Math.abs(b.scrollLeft - el.scrollLeft) > 0.5) b.scrollLeft = el.scrollLeft
        return
      }
      if (e.target === barRef.current) return
      update()
    }
    update()
    window.addEventListener('scroll', onScroll, true) // capture: also scrolling inside the panel's <main>
    window.addEventListener('resize', update)
    // tables appear / grow after data loads
    const mo = new MutationObserver(() => update())
    mo.observe(document.body, { childList: true, subtree: true })
    const ro = new ResizeObserver(() => update())
    ro.observe(document.body)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', update)
      mo.disconnect()
      ro.disconnect()
    }
  }, [pathname])

  if (!bar) return null
  return (
    <div ref={barRef}
      onScroll={() => { const el = target.current; const b = barRef.current; if (el && b && Math.abs(el.scrollLeft - b.scrollLeft) > 0.5) el.scrollLeft = b.scrollLeft }}
      className="fixed-hscroll no-print fixed bottom-0 z-30 h-4 overflow-x-scroll overflow-y-hidden border-t border-gray-300 bg-white/95 shadow-[0_-2px_6px_rgba(0,0,0,0.08)] backdrop-blur"
      style={{ left: bar.left, width: bar.width }} aria-hidden="true">
      <div style={{ width: bar.scrollW, height: 1 }} />
    </div>
  )
}
