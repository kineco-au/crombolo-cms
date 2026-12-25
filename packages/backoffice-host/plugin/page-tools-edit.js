/**
 * *Edit* in Page tools (story 582), without the DOM: which part of the page is picked, what the
 * page's own editor in the panel is asked to open, and what to do once it has saved.
 */

const lower = (key) => String(key).toLowerCase()

/** What two reports of one page call the same place. */
const placeOf = (target) =>
  JSON.stringify([
    target.kind,
    lower(target.key),
    target.blocks.map(({ key }) => lower(key)),
    target.field,
    target.settings,
  ])

const wholePage = ({ key, name, culture }) => ({
  kind: 'page',
  key,
  culture,
  page: name,
  blocks: [],
  name,
})

export class PageToolsEdit {
  /** *Pick from page*. */
  picking = true
  /** What was picked: outlined on the page, and open unless it is in `elsewhere`. */
  picked = undefined
  /** A part another page or a Library item holds, offered and not yet opened. */
  elsewhere = undefined
  /** What the editor says it has open. */
  open = undefined

  #page
  #ask
  #changed
  #reload
  #move
  #restart
  #report = undefined
  /** The page and language the editor was last sent to with the preview. */
  #followed = undefined
  /** The workspace the preview is in, null for Main. */
  #workspace = undefined
  #wanted = undefined
  #leaving = undefined

  /**
   * @param {{
   *   page: { outline: Function },
   *   ask: (does: string, more?: object) => void,
   *   changed: () => void,
   *   reload: (saved: string) => void,
   *   move: (workspace: { key: string, name: string }) => void,
   *   restart: () => void,
   * }} options `ask` says something to the editor in the panel; `reload` draws the preview again
   *   once the item with that key is saved; `move` puts the preview in a workspace, and `restart`
   *   loads the editor again, in the preview's
   */
  constructor({ page, ask, changed, reload, move, restart }) {
    this.#page = page
    this.#ask = ask
    this.#changed = changed
    this.#reload = reload
    this.#move = move
    this.#restart = restart
  }

  get #tools() {
    return this.#report?.tools
  }

  /** The preview shows a page, or has drawn it again. */
  follow(report) {
    this.#report = report
    if (!report) return
    // What it saves goes to the workspace it was loaded in.
    const workspace = report.workspace?.key ?? null
    const moved = this.#workspace !== undefined && workspace !== this.#workspace
    this.#workspace = workspace
    if (moved) void this.mayLeave().then((may) => may && this.#restart())
    const { key, culture } = report.page
    const at = `${lower(key)}|${culture ?? ''}`
    if (at === this.#followed) {
      const was = this.picked && placeOf(this.picked)
      this.picked = this.#tools?.targets.find((one) => placeOf(one) === was) ?? this.picked
      return
    }
    this.#followed = at
    this.picked = undefined
    this.elsewhere = undefined
    this.show(wholePage(report.page))
  }

  /** What to open first, for an editor that has just loaded. */
  ready() {
    if (this.#wanted) this.#ask('show', { target: this.#wanted })
  }

  /** Opens a field, a block or a page in the editor. */
  show(target) {
    const { kind, key, culture, blocks, field, settings } = target
    this.elsewhere = undefined
    this.#wanted = {
      type: kind === 'element' ? 'element' : 'document',
      unique: key,
      culture,
      blocks: blocks.map((block) => ({ field: block.field, key: block.key })),
      ...(field ? { field } : {}),
      ...(settings ? { settings } : {}),
    }
    this.#ask('show', { target: this.#wanted })
    this.#changed()
  }

  target = (index) => this.#tools?.targets[index]

  /** Whether a part is of the page in the preview, or of what the editor has open already. */
  isHere = ({ key }) =>
    lower(key) === lower(this.#report?.page.key) || lower(key) === lower(this.open?.unique)

  /** Opens one the panel lists, wherever it is. */
  choose(index) {
    const target = this.target(index)
    if (!target) return
    this.picked = target
    this.show(target)
    this.outline({ scroll: true })
  }

  /** A click on the page: on a marked part, or on none, which is the page's own. */
  pick(mark) {
    const report = this.#report
    if (!this.picking || !report) return
    const target = mark === null ? wholePage(report.page) : this.target(this.#tools?.marks[mark])
    if (!target) return
    this.picked = target
    if (this.isHere(target)) this.show(target)
    else this.elsewhere = target
    this.outline()
    this.#changed()
  }

  over(mark) {
    if (!this.picking) return
    const target = mark === null ? undefined : this.target(this.#tools?.marks[mark])
    if (target && !(this.picked && placeOf(target) === placeOf(this.picked)))
      this.#page.outline([{ id: mark, label: target.name, field: true }], { dashed: true })
    else this.outline()
  }

  /** Outlines every part of the page that is what was picked. */
  outline(more) {
    const { picked } = this
    const at = picked ? placeOf(picked) : undefined
    const shown = Object.entries(this.#tools?.marks ?? {})
      .filter(([, index]) => at !== undefined && placeOf(this.target(index)) === at)
      .map(([mark]) => ({ id: Number(mark), label: picked.name, field: true }))
    this.#page.outline(shown, more)
  }

  /** What the editor says. */
  heard(said) {
    if (said.does === 'ready') this.ready()
    if (said.does === 'left') {
      this.#leaving?.(said.may === true)
      this.#leaving = undefined
    }
    if (said.does === 'moved' && typeof said.workspace?.key === 'string') {
      // The switch has asked about anything unsaved already.
      this.gone()
      this.#move(said.workspace)
    }
    if (said.does !== 'open') return
    const before = this.open
    this.open = {
      unique: said.unique,
      type: said.type,
      name: said.name,
      changed: said.changed === true,
      readOnly: said.readOnly === true,
      blocks: Array.isArray(said.blocks) ? said.blocks : [],
    }
    if (before?.changed && !this.open.changed && before.unique === this.open.unique)
      this.#reload(this.open.unique)
    this.#changed()
  }

  /** The editor is gone from the panel: the next one starts where it was. */
  gone() {
    this.open = undefined
    this.#leaving?.(true)
    this.#leaving = undefined
  }

  /** Whether the editor may go: at once with nothing unsaved, else as the person answers it. */
  mayLeave() {
    if (!this.open?.changed) return Promise.resolve(true)
    this.#leaving?.(false)
    return new Promise((resolve) => {
      this.#leaving = resolve
      this.#ask('leave')
    })
  }

  /** Where the editor is: the page, then each block below the field that holds it. */
  get path() {
    const { open } = this
    if (!open?.unique) return []
    const kind = open.type === 'element' ? 'element' : 'page'
    const at = { kind, key: open.unique, culture: this.#report?.page.culture ?? null }
    const path = [{ name: open.name ?? '', target: { ...at, blocks: [], name: open.name } }]
    const blocks = []
    for (const { key, name, field, fieldName } of open.blocks) {
      const above = [...blocks]
      blocks.push({ field, key })
      if (fieldName)
        path.push({ name: fieldName, target: { ...at, blocks: above, field, name: fieldName } })
      path.push({ name, target: { ...at, blocks: [...blocks], name } })
    }
    return path
  }
}
