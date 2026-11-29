import { useLayoutEffect, useState, type RefObject } from 'react'

export function feedScale(strip: HTMLElement) {
  return Number(strip.dataset.feedScale) || 1
}

export function visibleFeedPage(strip: HTMLElement, fallback: number) {
  const track = strip.querySelector('.reader-feed-track')
  if (!track?.children.length) return fallback
  const top = strip.scrollTop / feedScale(strip) + 1
  let low = 0
  let high = track.children.length - 1
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    const page = track.children[middle] as HTMLElement
    if (page.offsetTop <= top) low = middle
    else high = middle - 1
  }
  return Number((track.children[low] as HTMLElement).dataset.slidePage)
}

export function feedOffset(strip: HTMLElement, page: number) {
  const node = strip.querySelector<HTMLElement>(`[data-slide-page="${page}"]`)
  return (node?.offsetTop ?? 0) * feedScale(strip)
}

export function useFeedProximity(viewport: RefObject<HTMLElement | null>, active: boolean, pageCount: number) {
  const [near, setNear] = useState<Set<number>>()

  useLayoutEffect(() => {
    const root = viewport.current
    if (!active || !root || typeof IntersectionObserver !== 'function') return
    const observer = new IntersectionObserver(entries => {
      setNear(previous => {
        const next = new Set(previous)
        for (const entry of entries) {
          const page = Number((entry.target as HTMLElement).dataset.slidePage)
          if (entry.isIntersecting) next.add(page)
          else next.delete(page)
        }
        return next
      })
    }, { root, rootMargin: `${Math.max(300, root.clientHeight)}px 0px` })
    root.querySelectorAll('[data-slide-page]').forEach(node => observer.observe(node))
    return () => { observer.disconnect(); setNear(undefined) }
  }, [viewport, active, pageCount])

  return near
}
