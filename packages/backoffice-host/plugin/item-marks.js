/**
 * `crombolo-item-marks`: what the workspace this tab is in holds of one item, drawn
 * after its name in every tree. A dot in the workspace's colour for an item it changed,
 * with a word where more is to be said (New, Moved, Deleted); a fainter dot for an item
 * that only holds a changed one below it; nothing for one that is as Main has it.
 * Story 667: once the workspace was sent, a change's review in its place: a tick in a
 * circle accepted, a cross in a square rejected, a ring changed and not marked.
 * Each tree gives it the item's `unique`, and it is the same element in all of them.
 */
import { colourOf, MARK_WORDS, markOf } from './workspace-client.js'
import { treeMarkLabel, treeMarkOf } from './workspace-marked.js'
import { marksNow, watchMarks } from './workspace-marks.js'

const STYLE = `
  :host { display: inline-flex; align-items: center; gap: 6px; margin-left: auto; padding-left: 8px; }
  :host([hidden]) { display: none; }
  .tag {
    padding: 0 7px;
    border: 1px solid var(--mark);
    border-radius: 9px;
    color: var(--mark);
    font-size: 11px;
    font-weight: 700;
    line-height: 16px;
    white-space: nowrap;
  }
  .tag.deleted { border-color: var(--uui-color-danger, #a3271c); color: var(--uui-color-danger-standalone, #a3271c); }
  .dot { flex: none; width: 9px; height: 9px; border-radius: 50%; background: var(--mark); }
  .dot.below { opacity: 0.35; }
  svg { flex: none; display: block; }
  .accepted { fill: var(--uui-color-positive, #0f7a48); }
  .rejected { fill: var(--uui-color-danger, #a3201d); }
  .open { fill: none; stroke: var(--mark); stroke-width: 2; }
  .glyph { fill: none; stroke: #fff; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
`

const SVG = 'http://www.w3.org/2000/svg'

/** Story 667: a review's shape, told apart by more than its colour. */
function shapeOf(mark, label) {
  const svg = document.createElementNS(SVG, 'svg')
  for (const [name, value] of [
    ['width', '14'],
    ['height', '14'],
    ['viewBox', '0 0 18 18'],
    ['role', 'img'],
    ['aria-label', label],
  ])
    svg.setAttribute(name, value)
  const part = (tag, attributes) => {
    const made = document.createElementNS(SVG, tag)
    for (const [name, value] of Object.entries(attributes)) made.setAttribute(name, value)
    svg.append(made)
  }
  if (mark === 'accepted') {
    part('circle', { cx: '9', cy: '9', r: '9', class: 'accepted' })
    part('path', { d: 'M5 9.5l2.6 2.6L13 6.6', class: 'glyph' })
  } else if (mark === 'rejected') {
    part('rect', { width: '18', height: '18', rx: '4', class: 'rejected' })
    part('path', { d: 'M5.5 5.5l7 7M12.5 5.5l-7 7', class: 'glyph' })
  } else part('circle', { cx: '9', cy: '9', r: '5', class: 'open' })
  return svg
}

export class CromboloItemMarksElement extends HTMLElement {
  #unique
  #stop
  entityType

  constructor() {
    super()
    this.attachShadow({ mode: 'open' })
  }

  get unique() {
    return this.#unique
  }

  set unique(value) {
    if (value === this.#unique) return
    this.#unique = value
    this.#draw()
  }

  connectedCallback() {
    this.#stop = watchMarks(() => this.#draw())
    this.#draw()
  }

  disconnectedCallback() {
    this.#stop?.()
  }

  #draw() {
    const { workspace, marks } = marksNow()
    const mark = workspace ? markOf(marks, this.#unique) : undefined
    this.hidden = !mark
    if (!mark) {
      this.shadowRoot.replaceChildren()
      this.removeAttribute('title')
      return
    }
    const words = MARK_WORDS[mark]
    this.title = `${words.says} in ${workspace.name}`
    this.style.setProperty('--mark', colourOf(workspace.key))
    const style = document.createElement('style')
    style.textContent = STYLE
    const parts = [style]
    if (words.tag) {
      const tag = document.createElement('span')
      tag.className = `tag ${mark}`
      tag.textContent = words.tag
      parts.push(tag)
    }
    const reviewed = mark === 'below' ? undefined : treeMarkOf(marks.review, this.#unique)
    if (reviewed) {
      const label = treeMarkLabel(reviewed, words.says, workspace.name)
      this.title = label
      parts.push(shapeOf(reviewed.mark, label))
    } else {
      const dot = document.createElement('span')
      dot.className = `dot ${mark}`
      dot.setAttribute('role', 'img')
      dot.setAttribute('aria-label', this.title)
      parts.push(dot)
    }
    this.shadowRoot.replaceChildren(...parts)
  }
}

if (!customElements.get('crombolo-item-marks'))
  customElements.define('crombolo-item-marks', CromboloItemMarksElement)
