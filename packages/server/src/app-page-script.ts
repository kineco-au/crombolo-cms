/**
 * The script an app's page loads in the back office's preview window (story 827), from Crombolo. It
 * answers the back office it came from alone, in the frame round it, and does nothing anywhere else. It
 * finds the page's parts by the words and pictures it is told to look for, or by what the app named,
 * and says a part's number. docs/delivery-api.md, "Click to edit in an app".
 */
import { NAMES, OVERLAY } from './developer-page.ts'

export const PAGE_TOOLS_SCRIPT_PATH = '/crombolo/page-tools.js'

/** The parts of a page an app drew. */
const MATCHED = String.raw`  /** What the back office said to look for, by its words and by its picture's address. */
  let words = new Map()
  let pictures = new Map()
  let wholes = new Map()
  let named = new Map()
  let longest = 0

  const listed = (map, key, one) => map.set(key, [...(map.get(key) ?? []), one])
  const placeOf = (at) => at.join('|')
  const pathOf = (address, base = window.location.href) => {
    try {
      const url = new URL(address, base)
      const inside = url.searchParams.get('url') ?? url.searchParams.get('src')
      return decodeURIComponent((inside ? new URL(inside, base) : url).pathname)
    } catch {
      return ''
    }
  }
  const lookFor = ({ parts, wholes: all, named: ids }) => {
    words = new Map()
    pictures = new Map()
    longest = 0
    for (const part of parts) {
      if (part.picture !== undefined) listed(pictures, pathOf(part.picture, office), part)
      else {
        listed(words, part.text, part)
        longest = Math.max(longest, part.text.length)
      }
    }
    wholes = new Map(all.map((one) => [placeOf(one.at), one]))
    named = new Map(page.names.map((one, index) => [nameOf(one), ids[index] ?? undefined]))
    marks = undefined
  }

  const NOT_WORDS = 'script, style, noscript, template, textarea, [' + FIELD + ']'
  /** Parts of the page, rather than of something in it. */
  const PARTS = 'html, body, main, header, footer, nav'
  const elementRound = (node) => (node.nodeType === 1 ? node : node.parentElement)
  const isIn = (at, place) => place.every((key, index) => at[index] === key)

  /** Every piece of text and picture that one of the fields said, with those it may be of. */
  const said = () => {
    const pieces = []
    const consider = (node, of) => {
      const item = itemRound(elementRound(node))
      const own = item ? of.filter(({ at }) => at.includes(item)) : []
      pieces.push({ node, of: own.length > 0 ? own : of })
    }
    const texts = document.createTreeWalker(document.body, 4)
    const seen = new Map()
    while (texts.nextNode()) {
      const node = texts.currentNode
      const text = spaced(node.data)
      const parent = node.parentElement
      if (text === '' || !parent || parent.closest(NOT_WORDS)) continue
      if (words.has(text)) consider(node, words.get(text))
      // Text a field said whole is often in pieces: round a link, or a value the app put beside it.
      let within = words.has(text) ? text : undefined
      for (let at = parent; at && at !== document.body; at = at.parentElement) {
        if (seen.has(at) || at.textContent.length > longest * 2) break
        const all = spaced(at.textContent)
        seen.set(at, all)
        if (all !== within && words.has(all)) {
          consider(at, words.get(all))
          within = all
        }
      }
    }
    const pictured = (node, addresses) => {
      if (node.closest('[' + FIELD + ']')) return
      const of = addresses.map((one) => one && pictures.get(pathOf(one))).find(Boolean)
      if (of) consider(node, of)
    }
    const inSet = (set) => (set ?? '').split(/,\s+/).map((one) => one.trim().split(/\s/)[0])
    if (pictures.size > 0) {
      for (const image of document.images)
        pictured(image, [
          image.getAttribute('src'),
          ...inSet(image.getAttribute('srcset')),
          ...[...(image.closest('picture')?.querySelectorAll('source') ?? [])].flatMap((one) =>
            inSet(one.getAttribute('srcset')),
          ),
        ])
      for (const drawn of document.querySelectorAll('[style*="url("], video[poster]'))
        pictured(drawn, [
          drawn.getAttribute('poster'),
          ...[...(drawn.getAttribute('style') ?? '').matchAll(/url\(\s*["']?([^"')]*)/g)].map(([, one]) => one),
        ])
    }
    return pieces
  }

  /**
   * Of several fields that said the same, the one whose block or page is what is nearest round it;
   * where that is more than one, or none, the block that holds them all, if one does.
   */
  const settle = ({ node, of }, sure) => {
    let left = of
    for (let at = elementRound(node).parentElement; at; at = at.parentElement) {
      const near = new Set(sure.filter((one) => at.contains(one.node)).map((one) => placeOf(one.at)))
      const held = of.filter((one) => near.has(placeOf(one.at)))
      if (held.length === 0) continue
      left = held
      break
    }
    if (left.length === 1) return left[0]
    const [first] = left
    const shared = first.at.filter((_, index) => left.every((one) => isIn(one.at, first.at.slice(0, index + 1))))
    return wholes.get(placeOf(shared))
  }

  /** Each block, other page and Library item is all that is round its own parts and no other's. */
  const wholesRound = (all) => {
    const found = []
    for (const { node, at } of all)
      for (let depth = 1; depth <= at.length; depth++) {
        const place = at.slice(0, depth)
        const whole = wholes.get(placeOf(place))
        if (!whole || found.some((one) => one.id === whole.id && one.node.contains(node))) continue
        const own = all.filter((one) => isIn(one.at, place))
        const others = all.filter((one) => !isIn(one.at, place))
        let round = elementRound(node)
        for (let up = round.parentElement; up && !up.matches(PARTS); up = up.parentElement) {
          if (others.some((one) => up.contains(one.node))) break
          const alone = [...up.children].filter((one) => one.localName === round.localName).length === 1
          const before = round
          if (!alone && !own.some((one) => up.contains(one.node) && !before.contains(one.node))) break
          round = up
        }
        found.push({ id: whole.id, at: place, node: round })
      }
    return found
  }

  let marks
  /** Each part of the page that is a field's or a block's, in the page's order: its number may be on several. */
  const found = () => {
    if (marks) return marks
    const pieces = said()
    const sure = pieces.flatMap(({ node, of }) => (of.length === 1 ? [{ ...of[0], node }] : []))
    const settled = pieces.flatMap((piece) => {
      const one = piece.of.length > 1 && settle(piece, sure)
      return one ? [{ ...one, node: piece.node }] : []
    })
    const given = namedHere().flatMap((one) => {
      const told = named.get(nameOf(one))
      return told ? [{ ...told, node: one.node }] : []
    })
    const all = [...given, ...sure, ...settled]
    const order = (a, b) =>
      a.node === b.node ? 0 : a.node.compareDocumentPosition(b.node) & 4 ? -1 : 1
    marks = new Map(
      [...wholesRound(all), ...all]
        .sort(order)
        .map(({ id, node }, index) => ['f' + id + '.' + index, { id, node }]),
    )
    return marks
  }

  const rects = ({ node }) => {
    const range = document.createRange()
    range.selectNodeContents(node)
    const own = node.nodeType === 1 ? [...node.getClientRects()] : []
    return (own.length > 0 ? own : [...range.getClientRects()]).filter(
      (r) => r.width > 0 && r.height > 0,
    )
  }
  const isRound = ({ node }, target) => node.nodeType === 1 && node.contains(target)
  const startOf = ({ node }) => node
  const idsOf = (id) => [...found().keys()].filter((one) => one.startsWith(id + '.'))
  const elementOf = ({ node }) => elementRound(node)
`

export const PAGE_TOOLS_SCRIPT = String.raw`/* crombolo: page tools in an app's preview */
(() => {
${NAMES}  const script = document.currentScript
  const parent = window.parent
  if (parent === window || !script || window.__cromboloTools) return
  const office = new URL(script.src).origin
  // Where the browser says what frames this, another site's frame gets no further.
  const { ancestorOrigins } = window.location
  if (ancestorOrigins && ancestorOrigins[0] !== office) return
  window.__cromboloTools = true

  const say = (does, more) => parent.postMessage({ crombolo: NAME, does, ...more }, office)

  // ------------------------------------------------------------ what the page says of itself
  const FIELD = 'data-crombolo-field'
  const ITEM = 'data-crombolo-item'
  const spaced = (text) => text.replace(/\s+/g, ' ').trim()
  const keyOf = (text) => {
    const [, a, b, c, d, e] =
      /^\s*(\w{8})-?(\w{4})-?(\w{4})-?(\w{4})-?(\w{12})\s*$/.exec(text ?? '') ?? []
    return a ? [a, b, c, d, e].join('-').toLowerCase() : null
  }
  const itemRound = (element) => keyOf(element.closest('[' + ITEM + ']')?.getAttribute(ITEM))

  /** The elements the app has named, and the field or item of each. */
  const namedHere = () =>
    [...document.querySelectorAll('[' + FIELD + '], [' + ITEM + ']')].map((node) => ({
      node,
      item: itemRound(node),
      field: node.getAttribute(FIELD),
    }))
  const nameOf = ({ item, field }) => (item ?? '') + '|' + (field ?? '')

  const HEAD = ['name', 'property', 'content', 'rel', 'href', 'hreflang', 'type']
  const headHere = () =>
    [...document.querySelectorAll(
      'title, meta[name], meta[property], link[rel~="canonical"], link[rel~="alternate"], script[type="application/ld+json"]',
    )]
      .filter((tag) => !tag.closest('svg'))
      .slice(0, 100)
      .map((tag) => ({
        tag: tag.localName,
        attributes: Object.fromEntries(
          HEAD.flatMap((name) => (tag.hasAttribute(name) ? [[name, tag.getAttribute(name)]] : [])),
        ),
        text: tag.textContent,
      }))

  const pageHere = () => {
    const page = ['html', 'body', 'main'].map((name) => document.querySelector(name + '[' + ITEM + ']'))
    const names = new Map(namedHere().map((one) => [nameOf(one), { item: one.item, field: one.field }]))
    return {
      path: window.location.pathname,
      item: keyOf(page.find(Boolean)?.getAttribute(ITEM)),
      names: [...names.values()].slice(0, 500),
      head: headHere(),
    }
  }
  let page
  /** Told apart from this page loaded again. */
  const visit = Math.random().toString(36).slice(2)
  const ready = () => {
    page = pageHere()
    say('ready', { page, visit })
  }

${MATCHED}
  const begin = () => {
    const WATCHED = { childList: true, subtree: true, characterData: true }
${OVERLAY}
    let drawn = ''
    /** Which of them are on the page, for what is listed of other pages. */
    const tellDrawn = () => {
      const ids = [...new Set([...found().values()].map(({ id }) => id))]
      if (ids.join() === drawn) return
      drawn = ids.join()
      say('drawn', { ids })
    }

    let waiting
    // An app draws the next page in place: what this one says of itself is told again.
    function changed() {
      clearTimeout(waiting)
      waiting = setTimeout(() => {
        if (JSON.stringify(pageHere()) !== JSON.stringify(page)) ready()
        else tellDrawn()
      }, 300)
    }

    return (told) => {
      if (told.does === 'hello') ready()
      if (told.does === 'reload') window.location.reload()
      if (told.does === 'parts') {
        lookFor(told)
        drawn = ''
        tellDrawn()
        redraw()
      }
      asked(told)
    }
  }

  /** Nothing is watched until the back office has answered. */
  let answer
  window.addEventListener('message', (event) => {
    if (event.origin !== office || event.source !== parent) return
    if (event.data?.crombolo !== NAME) return
    event.stopImmediatePropagation()
    answer ??= begin()
    answer(event.data)
  })
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) ready()
  })
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready)
  else ready()
})()
`
