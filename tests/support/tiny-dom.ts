/**
 * As much of a page as the scripts of Page tools read (story 827): elements, text, a few selectors and
 * a tree walker. Text is laid out a line to a piece, 20 high, so a point finds what is there.
 */

export class TinyText {
  readonly nodeType = 3
  parentElement: TinyElement | null = null
  constructor(public data: string) {}
  get textContent() {
    return this.data
  }
}

type Node = TinyElement | TinyText

const SIMPLE = /^([a-z][\w-]*)?((?:\[[^\]]+\])*)$/
const ATTRIBUTE = /\[([\w-]+)(?:([*~]?)="([^"]*)")?\]/g

function isOne(element: TinyElement, selector: string): boolean {
  const [, tag, attributes = ''] = SIMPLE.exec(selector) ?? []
  if (!SIMPLE.test(selector)) throw new Error(`No such selector here: ${selector}`)
  if (tag && tag !== element.localName) return false
  return [...attributes.matchAll(ATTRIBUTE)].every(([, name, how, wanted]) => {
    const value = element.getAttribute(name as string)
    if (value === null || wanted === undefined) return value !== null
    if (how === '*') return value.includes(wanted)
    return how === '~' ? value.split(' ').includes(wanted) : value === wanted
  })
}

export class TinyElement {
  readonly nodeType = 1
  parentElement: TinyElement | null = null
  readonly childNodes: Node[] = []
  style: Record<string, string> = {}
  isConnected = false

  constructor(
    readonly localName: string,
    readonly attributes: Record<string, string> = {},
  ) {}

  get children(): TinyElement[] {
    return this.childNodes.filter((one) => one instanceof TinyElement)
  }
  get textContent(): string {
    return this.childNodes.map((one) => one.textContent).join('')
  }
  set textContent(text: string) {
    this.childNodes.splice(0, this.childNodes.length, new TinyText(text))
  }
  append(...more: Node[]) {
    for (const one of more) {
      one.parentElement = this
      this.childNodes.push(one)
      if (one instanceof TinyElement) one.isConnected = true
    }
  }
  replaceChildren(...more: Node[]) {
    this.childNodes.length = 0
    this.append(...more)
  }
  remove() {
    const all = this.parentElement?.childNodes
    all?.splice(all.indexOf(this), 1)
    this.isConnected = false
  }
  /** Every node below, in the page's order. */
  *below(): Generator<Node> {
    for (const one of this.childNodes) {
      yield one
      if (one instanceof TinyElement) yield* one.below()
    }
  }
  contains(other: Node | null): boolean {
    for (let at = other; at; at = at.parentElement) if (at === this) return true
    return false
  }
  matches = (selector: string) => selector.split(', ').some((one) => isOne(this, one))
  closest(selector: string): TinyElement | null {
    for (let at: TinyElement | null = this; at; at = at.parentElement)
      if (at.matches(selector)) return at
    return null
  }
  querySelectorAll = (selector: string) =>
    [...this.below()].filter((one): one is TinyElement => {
      return one instanceof TinyElement && one.matches(selector)
    })
  querySelector = (selector: string) => this.querySelectorAll(selector)[0] ?? null
  getAttribute = (name: string) => this.attributes[name] ?? null
  hasAttribute = (name: string) => name in this.attributes
  setAttribute(name: string, value: string) {
    this.attributes[name] = value
  }
  attachShadow = () => new TinyElement('shadow')
  scrollIntoView() {}
}

const VOID = new Set(['img', 'meta', 'link', 'source'])

/** A page from plain markup: tags, double-quoted attributes and text, with every tag closed. */
export function tinyPage(html: string): TinyElement {
  const root = new TinyElement('html')
  let at = root
  for (const [, closing, tag, attributes, text] of html.matchAll(
    /<(\/?)([a-z][\w-]*)([^>]*)>|([^<]+)/g,
  )) {
    if (text !== undefined) at.append(new TinyText(text))
    else if (closing) at = at.parentElement as TinyElement
    else {
      const given = [...(attributes ?? '').matchAll(/([\w-]+)="([^"]*)"/g)]
      const made = new TinyElement(
        tag as string,
        Object.fromEntries(given.map(([, name, value]) => [name, value])),
      )
      at.append(made)
      if (!VOID.has(tag as string)) at = made
    }
  }
  return root
}

/** The globals a script of the page's is given, with what lays the page out. */
export function tinyDocument(root: TinyElement, scriptSrc: string) {
  const lines = () =>
    [...root.below()].filter((one) =>
      one instanceof TinyText
        ? one.data.trim() !== '' && one.parentElement?.closest('body')
        : one.localName === 'img',
    )
  const lineOf = (node: Node) => lines().indexOf(node)
  const boxOf = (line: number) => ({
    left: 0,
    right: 100,
    top: line * 20,
    bottom: line * 20 + 20,
    width: 100,
    height: 20,
  })
  const rectsIn = (node: Node) =>
    lines().flatMap((one, line) =>
      one === node || (node instanceof TinyElement && node.contains(one)) ? [boxOf(line)] : [],
    )
  for (const one of root.below())
    if (one instanceof TinyElement) Object.assign(one, { getClientRects: () => rectsIn(one) })
  const order = () => [root, ...root.below()]
  for (const one of order())
    Object.assign(one, {
      compareDocumentPosition: (other: Node) =>
        order().indexOf(other) > order().indexOf(one) ? 4 : 2,
    })
  const document = {
    currentScript: { src: scriptSrc },
    readyState: 'complete',
    documentElement: root,
    body: root.querySelector('body') as TinyElement,
    get images() {
      return root.querySelectorAll('img')
    },
    querySelector: (selector: string) =>
      root.matches(selector) ? root : root.querySelector(selector),
    querySelectorAll: root.querySelectorAll,
    createElement: (name: string) => new TinyElement(name),
    createTreeWalker: (from: TinyElement) => {
      const texts = [...from.below()].filter((one) => one instanceof TinyText)
      const walker = {
        currentNode: undefined as TinyText | undefined,
        nextNode: () => {
          walker.currentNode = texts.shift()
          return walker.currentNode !== undefined
        },
      }
      return walker
    },
    createRange: () => {
      let of: Node = root
      return {
        selectNodeContents: (node: Node) => {
          of = node
        },
        getClientRects: () => rectsIn(of),
      }
    },
    elementsFromPoint: (_: number, y: number) => {
      const found = lines()[Math.floor(y / 20)]
      return found ? [found instanceof TinyText ? found.parentElement : found] : []
    },
    addEventListener() {},
  }
  return { document, middleOf: (node: Node) => lineOf(node) * 20 + 10 }
}
