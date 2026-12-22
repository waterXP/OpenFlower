import { previewMediaUrl } from '@/utils/previewMediaUrl'

/** Render saved/generated labels as text, never as executable markup. */
export function renderFocusChipContent(
  element: HTMLElement,
  chip: { label: string; sourceUrl?: string; alternatives?: unknown[] },
  active: boolean,
) {
  element.replaceChildren()
  if (chip.sourceUrl) {
    const image = document.createElement('img')
    image.src = previewMediaUrl(chip.sourceUrl) ?? chip.sourceUrl
    image.className = 'focus-chip-thumb'
    image.alt = ''
    element.append(image)
  }
  const label = document.createElement('span')
  label.className = 'chip-label'
  label.textContent = chip.label
  element.append(label)
  if (!active) return
  if (chip.alternatives && chip.alternatives.length > 1) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    for (const [key, value] of Object.entries({ class: 'chip-arrow', width: '10', height: '10', viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2.5', 'stroke-linecap': 'round' })) svg.setAttribute(key, value)
    const arrow = document.createElementNS(svg.namespaceURI, 'polyline')
    arrow.setAttribute('points', '6 9 12 15 18 9')
    svg.append(arrow)
    element.append(svg)
  }
  const remove = document.createElement('button')
  remove.type = 'button'
  remove.className = 'close-btn'
  remove.dataset.action = 'remove'
  remove.textContent = '×'
  element.append(remove)
}
