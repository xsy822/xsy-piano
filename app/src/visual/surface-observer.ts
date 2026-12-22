// ResizeObserver runs after requestAnimationFrame. Repaint a changed
// surface before returning. During continuous window drags, batch repeated
// notifications so old high-DPI buffers can be retired between allocations.
export function observeSurface(element: HTMLElement, render: () => void) {
  let width = 0,
    height = 0,
    dpr = 0,
    last = -Infinity,
    timer: ReturnType<typeof setTimeout> | undefined
  function refresh() {
    clearTimeout(timer)
    const w = element.clientWidth,
      h = element.clientHeight
    if (!w || !h) return
    last = performance.now()
    width = w
    height = h
    dpr = devicePixelRatio
    render()
  }
  function schedule() {
    clearTimeout(timer)
    if (width === element.clientWidth && height === element.clientHeight && dpr === devicePixelRatio)
      return
    if (performance.now() - last >= 140) refresh()
    else timer = setTimeout(refresh, 64)
  }
  const observer = new ResizeObserver(schedule)
  observer.observe(element)
  // A GPU reset can discard 2D layers as well. Their CSS size need
  // not change, so observing layout alone cannot bring them back.
  element.addEventListener('contextrestored', refresh, true)
  window.addEventListener('resize', schedule)
  refresh()
  return {
    refresh,
    dispose() {
      clearTimeout(timer)
      observer.disconnect()
      element.removeEventListener('contextrestored', refresh, true)
      window.removeEventListener('resize', schedule)
    },
  }
}
