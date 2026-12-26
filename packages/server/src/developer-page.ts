/**
 * Page tools in a preview (story 800): the switch's cookie, which previews honour it, and the
 * script a developer render carries. The script finds the numbered comments, of components and of
 * fields (story 582), outlines what is between them and says which is under the pointer. It answers
 * the back office's origin alone, and sends a comment's number and rectangle, that something was
 * posted, and nothing of the page. docs/rendering.md, "Page tools".
 */

import { ACTIONS_PATH } from '@crombolo/common'

/** The switch, kept signed for the person who turned it on, with the back office's own origin. */
export const DEVELOPER_TOOLS_COOKIE = 'crombolo-developer-tools'
export const DEVELOPER_TOOLS_SECONDS = 365 * 24 * 60 * 60

export const DEVELOPER_SCRIPT_PATH = '/crombolo/developer-tools.js'

/** What the script and the back office's panel mark each message with (`developer-tools-frame.js`). */
export const DEVELOPER_MESSAGE = 'developer-tools'

type Sign = (data: string) => string
type Verify = (data: string, signature: string) => boolean

const signed = (origin: string, user: string) => `developer-tools|${origin}|${user}`

export const developerToolsValue = (origin: string, user: string, sign: Sign): string =>
  `${origin}|${sign(signed(origin, user))}`

/** The back office's origin, from a cookie this user turned the tools on with; else undefined. Pure. */
export function developerToolsOffice(
  value: string | undefined,
  user: string,
  verify: Verify,
): string | undefined {
  const [origin, signature] = (value ?? '').split('|')
  if (!origin || !signature) return undefined
  return verify(signed(origin, user), signature) ? origin : undefined
}

/**
 * Whether a page is asked for by a frame, as the back office's preview does. A browser says so
 * except over plain http, where the script itself finds that it is in none. Pure.
 */
export const mayBeFramed = (request: Request): boolean => {
  const dest = request.headers.get('sec-fetch-dest')
  return dest === null || dest === 'iframe'
}

const escaped = (value: string) => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;')

export interface DeveloperPage {
  /** The report's id, which only whoever asked for it can read. */
  report: string
  /** The origin the script answers. */
  office: string
}

export const developerScriptTag = ({ report, office }: DeveloperPage): string =>
  `<script src="${DEVELOPER_SCRIPT_PATH}" data-report="${escaped(report)}" data-office="${escaped(office)}" defer></script>`

/** A preview's page with the script at its end; anything but a page, as it is. */
export async function withDeveloperScript(
  response: Response,
  page: DeveloperPage,
): Promise<Response> {
  if (!response.body || !response.headers.get('content-type')?.startsWith('text/html'))
    return response
  const html = await response.text()
  const at = html.toLowerCase().lastIndexOf('</body>')
  const tag = developerScriptTag(page)
  const headers = new Headers(response.headers)
  headers.delete('content-length')
  return new Response(at < 0 ? `${html}${tag}` : `${html.slice(0, at)}${tag}${html.slice(at)}`, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

/** Whose each message is, and the colour of what is drawn. */
export const NAMES = `  const NAME = '${DEVELOPER_MESSAGE}'
  const BLUE = '#1b6fd1'
`

/** The parts of a page Crombolo drew: between the numbered comments it wrote. */
const COMMENTED = String.raw`  let marks
  /** Each mark's two comments, in the page's order: a drawing's by its number, a field's by 'f' and its. */
  const found = () => {
    if (marks) return marks
    const open = new Map()
    const walker = document.createTreeWalker(document, 128)
    while (walker.nextNode()) {
      const node = walker.currentNode
      const said = /^(\/?)([cf]):(\d+)$/.exec(node.data)
      if (!said) continue
      const id = said[2] === 'f' ? 'f' + said[3] : Number(said[3])
      const mark = open.get(id)
      if (!said[1] && !mark) open.set(id, { from: node })
      else if (said[1] && mark && !mark.to) mark.to = node
    }
    marks = new Map([...open].filter(([, mark]) => mark.to))
    return marks
  }

  const rects = ({ from, to }) => {
    const range = document.createRange()
    range.setStartAfter(from)
    range.setEndBefore(to)
    return [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0)
  }

  const before = (a, b) => (a.compareDocumentPosition(b) & 4) !== 0
  const isRound = ({ from, to }, target) => before(from, target) && before(target, to)
  const startOf = ({ from }) => from
  const idsOf = (id) => [id]
  /** What is scrolled to for a mark. */
  const elementOf = ({ from, to }) => {
    let node = from.nextSibling
    while (node && node !== to && !(node.nodeType === 1 && node.getClientRects().length > 0))
      node = node.nextSibling
    return node && node !== to ? node : from.parentElement
  }
`

/**
 * What is drawn over a page and what the pointer and the keyboard say, whatever finds the page's parts.
 * Styled through the CSSOM and never `innerHTML`, so a strict content security policy allows it.
 */
export const OVERLAY = `  /** Where a drawing is in the window; null for one that shows nothing. */
  const boxOf = (id) => {
    const mark = found().get(id)
    // What is kept off the page's top or left, as a skip link is, is no part of its outline.
    const all = mark
      ? rects(mark).filter((r) => r.right + window.scrollX > 0 && r.bottom + window.scrollY > 0)
      : []
    if (all.length === 0) return null
    const x = Math.min(...all.map((r) => r.left))
    const y = Math.min(...all.map((r) => r.top))
    return {
      x,
      y,
      width: Math.max(...all.map((r) => r.right)) - x,
      height: Math.max(...all.map((r) => r.bottom)) - y,
    }
  }

  const isField = (id) => typeof id === 'string'

  /** The innermost drawing at a point, or field where those are picked: the last to open of those round it. */
  const at = (x, y) => {
    const under = document.elementsFromPoint(x, y).filter((one) => one !== host)
    // A picture behind something with nothing of its own, such as a tint, is what is picked.
    for (const target of mode === 'fields' ? under : under.slice(0, 1)) {
      const inside = innermost(target, x, y)
      if (inside !== null) return inside
    }
    return null
  }

  const innermost = (target, x, y) => {
    let inside = null
    for (const [id, mark] of found()) {
      if (isField(id) !== (mode === 'fields')) continue
      // Text with no element of its own is told by where it is.
      const text = () =>
        target.contains(startOf(mark)) &&
        rects(mark).some((r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom)
      if (isRound(mark, target) || text()) inside = id
    }
    return inside
  }

  // ------------------------------------------------------------ what is drawn over the page
  const host = document.createElement('div')
  host.setAttribute('aria-hidden', 'true')
  host.style.cssText = 'all:initial;position:fixed;left:0;top:0;width:0;height:0;z-index:2147483647'
  const root = host.attachShadow({ mode: 'closed' })
  const shield = document.createElement('div')
  shield.style.cssText = 'position:fixed;inset:0;cursor:crosshair'

  let mode = 'off'
  const picks = () => mode === 'pick' || mode === 'fields'
  let shown = []
  let dashed = false

  const outline = (box, label) => {
    const wide = box.x > 4 && box.y > 4 && box.x + box.width < window.innerWidth - 4
    const frame = document.createElement('div')
    frame.style.cssText = 'position:fixed;pointer-events:none;outline:2px ' +
      (dashed ? 'dashed ' : 'solid ') + BLUE + ';outline-offset:' + (wide ? '3px' : '-2px')
    frame.style.left = box.x + 'px'
    frame.style.top = box.y + 'px'
    frame.style.width = box.width + 'px'
    frame.style.height = box.height + 'px'
    const name = document.createElement('span')
    name.textContent = label
    name.style.cssText = 'position:absolute;box-sizing:border-box;height:21px;padding:2px 8px;border-radius:4px 4px 0 0;white-space:nowrap;font:700 12px/17px Lato,system-ui,sans-serif;' +
      (dashed ? 'background:#fff;border:1px solid ' + BLUE + ';color:' + BLUE : 'background:' + BLUE + ';color:#fff')
    name.style.left = Math.max(wide ? -5 : 0, -box.x) + 'px'
    name.style.top = Math.max(-24, -box.y) + 'px'
    frame.append(name)
    return frame
  }

  const draw = () => {
    const outlines = shown.flatMap(({ id, label, field }) =>
      idsOf(field ? 'f' + id : id).flatMap((one) => {
        const box = boxOf(one)
        return box ? [outline(box, label)] : []
      }),
    )
    const parts = picks() ? [shield, ...outlines] : outlines
    root.replaceChildren(...parts)
    if (parts.length === 0) host.remove()
    else if (!host.isConnected) document.documentElement.append(host)
  }

  let drawing = false
  const redraw = () => {
    if (drawing || (shown.length === 0 && !picks())) return
    drawing = true
    requestAnimationFrame(() => {
      drawing = false
      draw()
    })
  }

  const reveal = (id) => {
    const box = boxOf(id)
    if (!box) return
    const tall = box.height > window.innerHeight
    const middle = window.innerHeight / 2
    const end = box.y + box.height
    if (tall ? box.y < middle && end > middle : box.y >= 0 && end <= window.innerHeight) return
    const target = elementOf(found().get(id))
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    target?.scrollIntoView({
      block: tall ? 'start' : 'center',
      inline: 'nearest',
      behavior: still ? 'auto' : 'smooth',
    })
  }

  // ------------------------------------------------------------ the pointer
  let point
  let over = null
  let looking = false
  const look = () => {
    if (looking || mode === 'off' || !point) return
    looking = true
    requestAnimationFrame(() => {
      looking = false
      if (mode === 'off' || !point) return
      const id = at(point.x, point.y)
      if (id === over) return
      over = id
      tell('over', id)
    })
  }
  /** Says something of a mark: a field's by its number and that it is one. */
  const tell = (does, id) =>
    say(does, {
      id: isField(id) ? Number.parseInt(id.slice(1), 10) : id,
      rect: id === null ? null : boxOf(id),
      ...(mode === 'fields' ? { field: true } : {}),
    })
  window.addEventListener(
    'pointermove',
    (event) => {
      point = { x: event.clientX, y: event.clientY }
      look()
    },
    { capture: true, passive: true },
  )
  document.addEventListener('pointerleave', () => {
    point = undefined
    if (mode === 'off' || over === null) return
    over = null
    tell('over', null)
  })

  /** The fields' parts by the keyboard: Tab goes from one to the next and out at the end, Enter picks. */
  let reached = null
  const step = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      say('stop')
    }
    if ((event.key === 'Enter' || event.key === ' ') && reached !== null) tell('pick', reached)
    if (event.key !== 'Tab') return
    const all = [...found().keys()].filter((id) => isField(id) && boxOf(id))
    const at = all.indexOf(reached)
    const next = event.shiftKey ? (at < 0 ? all.length : at) - 1 : at + 1
    reached = all[next] ?? null
    if (reached !== null) {
      event.preventDefault()
      reveal(reached)
    }
    tell('over', reached)
  }

  const hold = (event) => {
    if (!picks()) return
    if (mode === 'fields' && event.type === 'keydown') step(event)
    if (event.type.startsWith('key') && event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    event.stopImmediatePropagation()
    // A click the keyboard made is at no place.
    if (event.type !== 'click' || event.detail === 0) return
    const id = at(event.clientX, event.clientY)
    if (id !== null || mode === 'fields') tell('pick', id)
  }
  for (const type of ['click', 'auxclick', 'dblclick', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'keydown', 'keyup', 'submit'])
    window.addEventListener(type, hold, true)

  // ------------------------------------------------------------ the page moving
  window.addEventListener('scroll', () => { redraw(); look() }, { capture: true, passive: true })
  window.addEventListener('resize', redraw)
  window.addEventListener('load', redraw)
  new MutationObserver(() => {
    marks = undefined
    redraw()
    changed()
  }).observe(document, WATCHED)

  /** What the back office says of the pointer and of what is outlined. */
  const asked = (said) => {
    if (said.does === 'mode') {
      mode = said.mode
      over = null
      reached = null
      draw()
      look()
    }
    if (said.does === 'outline') {
      shown = said.shown
      dashed = said.dashed === true
      draw()
      const [first] = shown.slice(0, 1).flatMap((one) => idsOf(one.field ? 'f' + one.id : one.id))
      if (said.scroll && first !== undefined) reveal(first)
    }
  }
`

export const DEVELOPER_SCRIPT = `/* crombolo: page tools in preview */
(() => {
${NAMES}  const { report, office } = document.currentScript.dataset
  const parent = window.parent
  if (parent === window || window.__cromboloTools) return
  window.__cromboloTools = true

  const say = (does, more) => parent.postMessage({ crombolo: NAME, does, ...more }, office)
  const WATCHED = { childList: true, subtree: true }
  const changed = () => {}

${COMMENTED}
${OVERLAY}
  // ------------------------------------------------------------ an island's post, which loads no page
  if (window.PerformanceObserver)
    new window.PerformanceObserver((list) => {
      const posted = list.getEntries().some(({ name }) =>
        new URL(name).pathname.startsWith('${ACTIONS_PATH}/'))
      if (posted) say('posted')
    }).observe({ type: 'resource' })

  // ------------------------------------------------------------ the back office
  window.addEventListener('message', (event) => {
    if (event.origin !== office || event.source !== parent) return
    const said = event.data
    if (said?.crombolo !== NAME) return
    event.stopImmediatePropagation()
    if (said.does === 'hello') say('ready', { report })
    asked(said)
  })
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) say('ready', { report })
  })
  say('ready', { report })
})()
`
