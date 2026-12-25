/**
 * What the developer tools' panel has open (story 800): the page's report, the component selected
 * in it and whether the pointer picks one, each told to the page as it changes. No DOM.
 */
import {
  byDrawing,
  byKey,
  isOpen,
  keptKey,
  outlinesOf,
  rowsOf,
  treeOf,
} from './developer-tools-model.js'

/** How long apart what `after()` has yet to write is asked for: some 30 seconds in all. */
const ASKED_AGAIN = [500, 1000, 2000, 4000, 8000, 15000]

export class DeveloperToolsState {
  /** The page's report; the last one until the next is read. */
  report = undefined
  /** The page has none, or it is gone. */
  missing = false
  tree = []
  selectedKey = undefined
  /** What the person opened (true) or closed (false), by key. */
  opened = new Map()
  /** `off`, `pick` (*Pick from page*) or `hover` (*Select on hover*). */
  mode = 'off'

  /** What the preview's posts did, newest first, and those opened (true) or closed (false). */
  posts = []
  openedPosts = new Map()

  /** What Logs shows: one level or all of them, and Crombolo's information lines too. */
  level = undefined
  everything = false
  /** Shows a tool by its id, given by the panel. */
  showTool = () => {}

  #page
  #read
  #readPosts
  #changed
  #keepHover
  #asked = undefined
  #pointed = undefined
  #keepEverything
  #line = undefined
  #later
  #again = undefined
  #stopped = false

  /**
   * @param {{
   *   page: { mode: Function, outline: Function },
   *   read: (id: string) => Promise<any>,
   *   readPosts?: (workspace: string) => Promise<any[]>,
   *   changed: () => void,
   *   hover?: boolean,
   *   keepHover?: (on: boolean) => void,
   *   everything?: boolean,
   *   keepEverything?: (on: boolean) => void,
   *   later?: (run: () => void, ms: number) => any,
   * }} options `page` as `pageIn` answers it; `keepHover` remembers *Select on hover*, and
   *   `keepEverything` *Show everything*
   */
  constructor({
    page,
    read,
    readPosts = async () => [],
    changed,
    hover = false,
    keepHover = () => {},
    everything = false,
    keepEverything = () => {},
    later = (run, ms) => setTimeout(run, ms),
  }) {
    this.#page = page
    this.#read = read
    this.#readPosts = readPosts
    this.#changed = changed
    this.#keepHover = keepHover
    this.everything = everything
    this.#keepEverything = keepEverything
    this.#later = later
    this.mode = hover ? 'hover' : 'off'
  }

  /** The page in the frame says which report is its own. */
  async ready(id) {
    if (id === this.#asked) {
      this.#page.mode(this.mode)
      this.#outline()
      return
    }
    this.#asked = id
    const report = await this.#read(id).catch(() => undefined)
    if (this.#asked !== id) return
    this.report = report
    this.missing = report === undefined
    this.tree = report ? treeOf(report) : []
    this.selectedKey = report ? keptKey(this.tree, this.selectedKey) : this.selectedKey
    this.#pointed = undefined
    this.#page.mode(this.mode)
    this.#outline()
    this.#changed()
    await this.posted()
  }

  /** The page in the frame has posted, or has been drawn again: what its posts did is read. */
  async posted() {
    clearTimeout(this.#again)
    await this.#readPostsOf(this.report)
    this.#askAgain(0)
  }

  async #readPostsOf(report) {
    if (!report) return
    const posts = await this.#readPosts(report.workspace?.key ?? '').catch(() => undefined)
    if (!posts || this.report !== report) return
    this.posts = posts
    this.#changed()
  }

  /** What `after()` writes comes once the page is here: it is read until there is no more to come. */
  #askAgain(tries) {
    const { report, posts } = this
    const waits = report?.logs?.waiting || posts.some(({ logs }) => logs?.waiting)
    if (!waits || this.#stopped || tries === ASKED_AGAIN.length) return
    const own = this.#later(async () => {
      if (report.logs?.waiting) {
        const now = await this.#read(report.id).catch(() => undefined)
        if (now) report.logs = now.logs
      }
      if (this.report !== report || this.#stopped) return
      this.#changed()
      await this.#readPostsOf(report)
      // Another post, or page, asks for itself.
      if (this.#again === own && this.report === report) this.#askAgain(tries + 1)
    }, ASKED_AGAIN[tries])
    this.#again = own
  }

  stop() {
    this.#stopped = true
    clearTimeout(this.#again)
  }

  showLevel(level) {
    this.level = level
    this.#changed()
  }

  /** *Show everything*, which this browser remembers. */
  showEverything(on) {
    this.everything = on
    this.#keepEverything(on)
    this.#changed()
  }

  /** Selects the component that wrote a line, and the line with it. */
  selectLine(id, key) {
    this.#line = id
    this.select(key)
  }

  lineSelected = (id, key) => key !== undefined && id === this.#line && key === this.selectedKey

  /** Shows what a post did, in Activity. */
  showPost(id) {
    this.openedPosts.set(id, true)
    this.showTool('activity')
  }

  openPost(id, open) {
    this.openedPosts.set(id, open)
    this.#changed()
  }

  /** One of the preview's own addresses. */
  pageUrl(path) {
    return this.#page.url(path)
  }

  /** The page in the frame has no report. */
  none() {
    this.#asked = undefined
    this.report = undefined
    this.tree = []
    this.missing = true
    this.#changed()
  }

  get rows() {
    return rowsOf(this.tree, this.opened)
  }

  get selected() {
    return byKey(this.tree, this.selectedKey).at(-1)
  }

  /** Outlines what is pointed at, else what is selected. */
  #outline(more) {
    const node = byKey(this.tree, this.#pointed ?? this.selectedKey).at(-1)
    this.#page.outline(node ? outlinesOf(node) : [], more)
  }

  #show(path, scroll) {
    const node = path.at(-1)
    if (!node) return
    for (const above of path.slice(0, -1))
      if (!isOpen(above, this.opened)) this.opened.set(above.key, true)
    this.selectedKey = node.key
    this.#pointed = undefined
    this.#outline({ scroll })
    this.#changed()
  }

  /** Selects an entry of the tree, which the page scrolls to. */
  select(key) {
    this.#show(byKey(this.tree, key), true)
  }

  /** Points at an entry without selecting it; at none, the selected one is outlined again. */
  point(key) {
    if (key === this.#pointed) return
    this.#pointed = key
    this.#outline({ scroll: key !== undefined })
  }

  toggle(key) {
    const node = byKey(this.tree, key).at(-1)
    if (!node || node.children.length === 0) return
    const open = !isOpen(node, this.opened)
    this.opened.set(key, open)
    // One inside what is closed is no longer seen: what holds it is selected in its place.
    const inside = byKey(node.children, this.selectedKey).length > 0
    if (!open && inside) this.select(key)
    else this.#changed()
  }

  /** *Pick from page*, and *Select on hover*: one turns the other off, and itself off again. */
  turn(mode) {
    this.mode = this.mode === mode ? 'off' : mode
    this.#keepHover(this.mode === 'hover')
    this.#page.mode(this.mode)
    this.#outline()
    this.#changed()
  }

  /** The pointer is over a drawing on the page, or over none. */
  over(id) {
    const path = id === null ? [] : byDrawing(this.tree, id)
    if (this.mode === 'hover') this.#show(path, false)
    if (this.mode !== 'pick') return
    const node = path.at(-1)
    if (node) this.#page.outline(outlinesOf(node), { dashed: true })
    else this.#outline()
  }

  /** A click on the page while picking. */
  pick(id) {
    if (this.mode === 'pick') this.#show(byDrawing(this.tree, id), false)
  }
}
