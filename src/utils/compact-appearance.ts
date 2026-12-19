/** Reveal Pro's existing disclosure after it expands below the fold in a short drawer. */
export function installCompactAppearance() {
  let revealFrame = 0
  function reveal(event: MouseEvent) {
    if (!window.matchMedia('(height <= 820px)').matches || !(event.target instanceof Element))
      return
    const toggle = event.target.closest<HTMLButtonElement>(
      '.setting-modal button[aria-controls="manual-settings-content"]'
    )
    const scroll = toggle?.closest<HTMLElement>('.el-scrollbar__wrap')
    if (!toggle || !scroll || toggle.getAttribute('aria-expanded') !== 'false') return

    cancelAnimationFrame(revealFrame)
    revealFrame = requestAnimationFrame(() => {
      if (toggle.getAttribute('aria-expanded') !== 'true') return
      const offset = toggle.getBoundingClientRect().top - scroll.getBoundingClientRect().top
      scroll.scrollTop += offset - 12
    })
  }

  // Element Plus handles clicks inside the modal before they reach the document.
  document.addEventListener('click', reveal, true)
  return () => {
    cancelAnimationFrame(revealFrame)
    document.removeEventListener('click', reveal, true)
  }
}
