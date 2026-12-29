import { useEffect, useRef, useState } from 'react'
import { desktop } from '../desktop.ts'

/**
 * In the desktop app, Claude Code asks the user within the chat. The question belongs to the program, which lays it over the page,
 * so nothing in the page can press its buttons. The page only keeps the place free and says where it is. Null while nothing is asked.
 */
export function useProgramAsks(on: boolean) {
  const [height, setHeight] = useState<number | null>(null)
  const place = useRef<HTMLDivElement>(null)
  useEffect(() => { if (on && desktop) return desktop.onQuestion(setHeight) }, [on])
  const asks = on && height !== null
  useEffect(() => {
    if (!asks) return
    let frame = 0, last = ''
    const tell = () => {
      const r = place.current?.getBoundingClientRect()
      // Another tab, a closed chat, or a window of Topaz in front of it.
      const seen = !!r && r.width > 0 && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === place.current
      const rect = seen ? { x: r.x, y: r.y, width: r.width, height: r.height } : null
      const now = JSON.stringify(rect)
      if (now !== last) { last = now; void desktop!.placeQuestion(rect) }
      frame = requestAnimationFrame(tell)
    }
    tell()
    return () => { cancelAnimationFrame(frame); void desktop!.placeQuestion(null) }
  }, [asks])
  return { asks, height, place }
}
