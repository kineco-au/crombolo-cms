/**
 * Where the page's editor in Page tools is and what it goes to (story 582), step by step: the
 * page, then each block down to the one asked for, then the field, each known once the one
 * before is open.
 */
import { blockPath, PAGE_EDITOR_PATH, placeOfBlock, placeOfField } from './page-editor-model.js'

const aMoment = () => new Promise((resolve) => setTimeout(resolve, 50))

/**
 * @typedef {{
 *   name: () => string | undefined,
 *   at: () => string | undefined,
 *   types: (settings?: boolean) => any[] | undefined,
 *   value: (alias: string) => any,
 *   key?: string,
 *   isFor?: (target: any) => boolean,
 *   variant?: (culture: string | null) => string | undefined,
 * }} Level the page's fields or an open block's: where they are, and what they hold
 */

export class PageEditorOpening extends EventTarget {
  /** @type {Level[]} The page's fields, then each open block's. */
  levels = []
  /** The language asked for. */
  culture = null
  /** The field shown as chosen: `{ depth, alias }`. */
  chosen = undefined

  #asked = undefined
  #go
  #here

  constructor({
    go = (path) => history.replaceState({}, '', path),
    here = () => location.pathname,
  } = {}) {
    super()
    this.#go = go
    this.#here = here
  }

  /** What is open, for the panel to say. */
  get state() {
    const [page, ...blocks] = this.levels
    return {
      ...page?.state?.(),
      culture: this.culture,
      blocks: blocks.map((level) => ({ key: level.content(), name: level.name() ?? '' })),
      field: this.chosen,
    }
  }

  told = () => this.#tell()

  #tell() {
    this.dispatchEvent(new Event('change'))
  }

  opened(depth, level) {
    this.levels = [...this.levels.slice(0, depth), level]
    this.#tell()
  }

  closed(level) {
    const depth = this.levels.indexOf(level)
    if (depth === -1) return
    this.levels = this.levels.slice(0, depth)
    this.#tell()
  }

  choose(chosen) {
    this.chosen = chosen
    this.#tell()
  }

  #visit(path) {
    const here = this.#here()
    if (here !== path && !here.startsWith(`${path}/`)) this.#go(path)
  }

  /**
   * Shows a field, a block or the whole of a page.
   * @param {{
   *   type?: string, unique: string, culture: string | null,
   *   blocks?: { alias: string, key: string }[], field?: string, settings?: boolean,
   * }} target
   */
  async show(target) {
    const own = {}
    this.#asked = own
    const until = async (test) => {
      while (this.#asked === own) {
        const answer = test()
        if (answer) return answer
        await aMoment()
      }
      return undefined
    }
    const { type = 'document', unique, culture, blocks = [], field, settings = false } = target
    this.culture = culture
    this.choose(undefined)
    if (!this.levels[0]?.isFor?.(target)) {
      const [office] = this.#here().split(`/section/${PAGE_EDITOR_PATH}`)
      this.#visit(`${office}/section/${PAGE_EDITOR_PATH}/${type}/edit/${unique}`)
    }
    const page = await until(() => {
      const [level] = this.levels
      return level?.isFor?.(target) && level.types() ? level : undefined
    })
    if (!page) return
    const variant = `${page.at()}/${page.variant(culture)}`
    if (!this.#here().startsWith(`${variant}`)) this.#go(variant)
    let level = page
    let at = variant
    for (const [index, block] of blocks.entries()) {
      const place = placeOfBlock(level.value(block.alias), block.key)
      const tab = placeOfField(level.types() ?? [], block.alias)
      if (!place || !tab) return this.#field(until, index, level, at, block.alias, false)
      const inside = this.levels[index + 1]
      if (inside && inside.key !== place.key) {
        this.#go(`${at}/view/content/${tab}`)
        await until(() => !this.levels[index + 1])
      }
      at = `${at}/view/content/${tab}/${blockPath(index === 0 ? [page.variant(culture), block.alias] : [block.alias], place)}`
      this.#visit(at)
      level = await until(() => {
        const next = this.levels[index + 1]
        return next?.key === place.key && next.types() ? next : undefined
      })
      if (!level) return
    }
    await this.#field(until, blocks.length, level, at, field, settings)
  }

  async #field(until, depth, level, at, alias, settings) {
    if (this.levels.length > depth + 1) {
      this.#go(at)
      await until(() => this.levels.length === depth + 1)
    }
    if (!alias) return
    const types = await until(() => level.types(settings))
    const tab = types && placeOfField(types, alias)
    if (!tab) return
    this.#visit(`${at}/view/${settings ? 'settings' : 'content'}/${tab}`)
    this.choose({ depth, alias, settings })
  }
}

export const opening = new PageEditorOpening()
