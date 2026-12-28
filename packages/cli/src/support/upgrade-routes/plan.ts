/**
 * Moves the routes a site's config lists into `components/routes/`, with the code only they use
 * (story 768). A route is moved whole or left, with the reason; everything is planned, and tried as
 * a save is, before a file is written. docs/packaging-and-upgrades.md, "Routes in the config".
 */
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { MOVE_ROUTES, quotedPath, routesProperty } from '@crombolo/core'
import {
  type CheckedRoutes,
  type CromboloConfig,
  compareRoutePaths,
  type DeclaredRoute,
  isSiteRoute,
  routePath,
  routesBefore,
  routesBesideOffline,
  type SiteRoute,
  tryRoutesOffline,
} from '@crombolo/server'
import { removeEmptyFolder, writeAllOrNone } from '../all-or-none.ts'
import { specifierTo } from '../upgrade-forms/code.ts'
import {
  giveRoutes,
  itemsOf,
  type ListItem,
  literalAt,
  type RouteList,
  readItem,
  readList,
  usedOutside,
} from './lists.ts'
import {
  type Binding,
  edited,
  importKeeping,
  importsOf,
  namesUsed,
  readsItsPlace,
  type SiteModule,
  type Statement,
  wholeLines,
  withComment,
} from './module.ts'
import { exportForRoute, fileForRoute, routesPlace, sharedPlace } from './names.ts'
import {
  afterItem,
  dedented,
  importedValues,
  isEmptyList,
  LIST_BY_NAME,
  type Listed,
  leadOf,
  type RouteFile,
  RouteLeft,
  readRouteFile,
  valueAt,
  type Why,
} from './route-file.ts'
import { CONFIG, SiteCode } from './site-code.ts'

/** A route that moves: its address, and the file and the name it has there. */
export interface MovedRoute {
  route: string
  file: string
  name: string
}

export interface LeftRoute extends Why {
  route: string
}

export interface RoutesPlan {
  /** The config has `routes`, though it may be empty. */
  listed: boolean
  moves: MovedRoute[]
  left: LeftRoute[]
  /** The site's own files that go to `components/shared/`. */
  files: Array<{ from: string; to: string }>
  /** Files that stay, with an import that follows one that moves. */
  rewritten: string[]
  /** What is in `components/routes/` already and stops the start. */
  problems: string[]
  writes: Map<string, string>
  removes: string[]
}

type Exports = Record<string, unknown>

const AGAIN = 'then run this again'

export const planRoutes = (config: CromboloConfig): Promise<RoutesPlan> =>
  new Planner(config).plan()

class Planner {
  readonly #config: CromboloConfig
  readonly #code: SiteCode
  readonly #routes: readonly unknown[]
  readonly #why = new Map<number, Why>()
  /** Items of the list that gave no route here, such as one listed only where a variable is set. */
  readonly #unseen: LeftRoute[] = []
  readonly #files = new Map<string, RouteFile>()
  readonly #broken = new Map<string, { routes: Set<number>; why: Why }>()
  #list: RouteList | undefined
  /** What the config's `routes` names in place of a list written there. */
  #module: SiteModule | undefined
  #values: ReadonlyMap<string, { value: unknown; target: string | undefined }> = new Map()

  constructor(config: CromboloConfig) {
    this.#config = config
    this.#code = new SiteCode(config)
    this.#routes = routesBefore(config) ?? []
  }

  readonly #listed: Listed = {
    of: (value) => {
      const all = Array.isArray(value) ? value : [value]
      const found = all.map((one) => this.#routes.indexOf(one))
      return all.length === 0 || found.includes(-1) ? undefined : found
    },
    path: (route) => this.#path(route),
  }

  #path(route: number): string {
    const one = this.#routes[route]
    return isSiteRoute(one) ? one.path : 'one that is no route'
  }

  #leave(routes: Iterable<number>, why: Why): boolean {
    let changed = false
    for (const route of routes)
      if (!this.#why.has(route)) {
        this.#why.set(route, why)
        changed = true
      }
    return changed
  }

  #moving(): number[] {
    return this.#routes.map((_, n) => n).filter((n) => !this.#why.has(n))
  }

  readonly #load = async (from: string, specifier: string): Promise<Exports | undefined> => {
    const target = this.#code.resolve(from, specifier)
    try {
      const path =
        target === undefined
          ? Bun.resolveSync(specifier, dirname(join(this.#code.site, from)))
          : join(this.#code.site, target)
      return (await import(path.startsWith('/') ? pathToFileURL(path).href : path)) as Exports
    } catch {
      return undefined
    }
  }

  async plan(): Promise<RoutesPlan> {
    const plan: RoutesPlan = {
      listed: routesBefore(this.#config) !== undefined,
      moves: [],
      left: [],
      files: [],
      rewritten: [],
      problems: [],
      writes: new Map(),
      removes: [],
    }
    const has = existsSync(join(this.#config.componentsDir, 'routes'))
    const beside =
      has || this.#routes.length > 0 ? (await routesBesideOffline(this.#config)).routes : []
    const before = has ? await tryRoutesOffline(this.#config, new Map(), beside) : undefined
    plan.problems = before?.problems ?? []
    if (!plan.listed) return plan
    this.#module = this.#code.module(CONFIG)
    if (this.#routes.length === 0 && !this.#readsAny()) {
      const text = this.#configText([])
      if (text !== undefined) plan.writes.set(CONFIG, text)
      return plan
    }
    this.#compareOrder(beside)
    await this.#readConfig()
    for (;;) {
      this.#settle()
      const made = this.#write()
      if (!made) continue
      if (made.moves.length === 0 || !(await this.#refused(made, beside, plan.problems))) {
        plan.left = [
          ...[...this.#why]
            .sort(([a], [b]) => a - b)
            .map(([route, why]) => ({ route: this.#path(route), ...why })),
          ...this.#unseen,
        ]
        return made.moves.length === 0 ? plan : { ...plan, ...made }
      }
    }
  }

  /** Whether the config lists something, though it gave no route here. */
  #readsAny(): boolean {
    const found = this.#module && routesProperty(this.#module.source)
    if (!found || !this.#module) return true
    const open = literalAt(this.#module, found.value, found.end)
    return open === undefined || !isEmptyList(this.#module, open)
  }

  /** A route the list's order gives an address another would answer among the components. */
  #compareOrder(beside: readonly DeclaredRoute[]): void {
    const paths = this.#routes.map((route) => (isSiteRoute(route) ? routePath(route.path) : null))
    const others = beside.map(({ route, owner }) => ({ path: routePath(route.path), owner }))
    for (const [n, path] of paths.entries()) {
      if (!path) {
        this.#leave([n], {
          reason: 'it is not made with route()',
          write: `it with route(), ${AGAIN}`,
        })
        continue
      }
      for (const [m, later] of paths.entries()) {
        if (m <= n || !later) continue
        const stand = compareRoutePaths(path, later)
        if (stand === 'second')
          this.#leave([n, m], {
            reason: `${path.path} is listed before ${later.path} and answers its address, which the more exact of the two does in components/routes/`,
            write: `${later.path} first in the list if it is to answer there, or take it out, ${AGAIN}`,
          })
        else if (stand === 'neither' || stand === 'same')
          this.#leave([n, m], {
            reason: `${path.path} and ${later.path} can match the same address, and ${stand === 'same' ? 'both match every one' : 'neither is more exact'}`,
            write: `another path for one of them, ${AGAIN}`,
          })
      }
      for (const other of others) {
        const stand = compareRoutePaths(path, other.path)
        if (stand !== 'apart' && stand !== 'first')
          this.#leave([n], {
            reason: `it answers before ${other.path.path} of ${other.owner}, which would answer first in its place, or could not be told from it`,
            write: `another path for it, ${AGAIN}`,
          })
      }
    }
  }

  /** Reads the list, and each file of the site's its routes come from. */
  async #readConfig(): Promise<void> {
    const all = this.#routes.map((_, n) => n)
    const unread = () =>
      this.#leave(all, {
        reason: `${CONFIG} builds its list of routes in a way that cannot be read`,
        write: LIST_BY_NAME,
      })
    const module = this.#module
    const found = module && routesProperty(module.source)
    if (!module || !found) {
      unread()
      return
    }
    this.#values = await importedValues(this.#code, CONFIG, module, this.#load)
    const open = literalAt(module, found.value, found.end)
    const list: RouteList =
      open === undefined
        ? { open: -1, items: [readItem(module, [found.value, found.end], true)] }
        : readList(module, open)
    if (!giveRoutes(list, this.#routes, valueAt(this.#values))) {
      unread()
      return
    }
    this.#list = list
    for (const item of itemsOf(list)) {
      const { kind, from, to } = item
      const code = module.source.slice(module.tokens[from]?.start, module.tokens[to - 1]?.end)
      const routes = this.#of(item)
      const why = this.#cannotTakeOut(module, item)
      if (why) {
        this.#leave(routes, why)
        if (routes.length === 0)
          this.#unseen.push({ route: code.replace(/\s+/g, ' ').slice(0, 80), ...why })
      }
      if (kind === 'imported') {
        const target = this.#values.get(item.path?.[0] as string)?.target
        if (target !== undefined) await this.#visit(target)
      }
    }
    for (const n of all) {
      const item = this.#itemOf(n)
      if (item?.kind !== 'imported' || this.#homeOf(n) || this.#isPackages(item)) continue
      this.#leave([n], {
        reason: `where it is made cannot be read from ${CONFIG}`,
        write: LIST_BY_NAME,
      })
    }
  }

  #of(item: ListItem): number[] {
    return item.values.map((value) => this.#routes.indexOf(value)).filter((n) => n >= 0)
  }

  /** The item a route is given by: the innermost. */
  #itemOf(route: number): ListItem | undefined {
    return this.#list && itemsOf(this.#list).findLast((item) => this.#of(item).includes(route))
  }

  /** One route of a package's, named where it is listed. */
  #isPackages(item: ListItem): boolean {
    return (
      item.kind === 'imported' &&
      !item.spread &&
      item.path?.length === 1 &&
      this.#values.get(item.path[0] as string)?.target === undefined
    )
  }

  /** Why an item cannot be taken out of the config, or its code cannot go with it. */
  #cannotTakeOut(module: SiteModule, item: ListItem): Why | undefined {
    if (item.kind === 'unread')
      return {
        reason: `${CONFIG} builds its list of routes in a way that cannot be read`,
        write: LIST_BY_NAME,
      }
    const { statement } = item
    if (statement) {
      const [name = ''] = statement.names
      if (statement.exported || usedOutside(module, name, [[item.from, item.to]]))
        return {
          reason: `${CONFIG} uses \`${name}\` for more than its routes`,
          write: `\`${name}\` in a file of its own, imported by what needs it, ${AGAIN}`,
        }
    }
    if (item.kind !== 'inline' && item.kind !== 'declared') return undefined
    const [from, to] = this.#rangeOf(item)
    const declared = new Set(
      module.statements
        .filter(({ kind }) => kind !== 'import')
        .flatMap(({ names }) => names)
        .filter((name) => !statement?.names.includes(name)),
    )
    const [reads] = namesUsed(module, from, to, declared)
    if (reads)
      return {
        reason: `it reads \`${reads}\`, which ${CONFIG} declares`,
        write: `\`${reads}\` in a file of its own under ${this.#code.components}shared/, imported by ${CONFIG}, ${AGAIN}`,
      }
    const place = readsItsPlace({ ...module, tokens: module.tokens.slice(from, to) })
    if (place) return this.#placeRead('it', place)
    return undefined
  }

  #placeRead = (what: string, reads: string): Why => ({
    reason: `${what} reads \`${reads}\`, which is not the same in another folder`,
    write: `that another way, as from \`process.cwd()\`, ${AGAIN}`,
  })

  /** What of the config goes with an item that is written there: its variable whole, or the item. */
  #rangeOf(item: ListItem): [number, number] {
    return item.kind === 'declared' && item.statement
      ? [item.statement.from, item.statement.to]
      : [item.from, item.to]
  }

  /** Reads a file that makes or lists routes, and each it takes them from. */
  async #visit(file: string): Promise<void> {
    if (this.#files.has(file) || this.#broken.has(file)) return
    const exports = await this.#load(CONFIG, `./${file}`)
    if (!exports) return
    const routes = new Set(Object.values(exports).flatMap((one) => this.#listed.of(one) ?? []))
    if (routes.size === 0) return
    try {
      this.#files.set(
        file,
        await readRouteFile(this.#code, file, exports, this.#listed, this.#load),
      )
    } catch (error) {
      if (!(error instanceof RouteLeft)) throw error
      this.#broken.set(file, { routes, why: error.why })
      this.#leave(routes, error.why)
    }
    for (const { target, typeOnly } of this.#code.reached(file))
      if (target !== undefined && !typeOnly) await this.#visit(target)
  }

  /** The file that makes a route. */
  #homeOf(route: number): RouteFile | undefined {
    return [...this.#files.values()].find(({ own }) => own.has(route))
  }

  // ------------------------------------------------------------------ what moves

  /** Each file of the site's a route needs from outside the components, those that hold it first. */
  #needs(route: number): string[] {
    const module = this.#module as SiteModule
    const item = this.#itemOf(route) as ListItem
    const home = this.#homeOf(route)
    const roots: string[] = []
    if (home) roots.push(home.file)
    else {
      const [from, to] = this.#rangeOf(item)
      for (const name of namesUsed(module, from, to, new Set(this.#values.keys()))) {
        const { target } = this.#values.get(name) as { target: string | undefined }
        if (target !== undefined) roots.push(target)
      }
      for (const { token, specifier, typeOnly } of importsOf(module))
        if (token >= from && token < to && !typeOnly) {
          const target = this.#code.resolve(CONFIG, specifier)
          if (target !== undefined) roots.push(target)
        }
    }
    const found = new Set<string>()
    const follow = (file: string) => {
      if (this.#code.isComponent(file) || found.has(file)) return
      found.add(file)
      for (const { target, typeOnly } of this.#code.reached(file))
        if (target !== undefined && !typeOnly) follow(target)
    }
    for (const root of roots) follow(root)
    return [...found]
  }

  /** The files that go with the routes still moving: those they need, and those that only list them. */
  #going(): Set<string> {
    const moving = new Set(this.#moving())
    const going = new Set([...moving].flatMap((route) => this.#needs(route)))
    for (const { file, routes } of this.#files.values())
      if (!this.#code.isComponent(file) && [...routes].every((route) => moving.has(route)))
        going.add(file)
    return going
  }

  /** Token ranges of the config that go with the routes still moving. */
  #gone(): Array<[number, number]> {
    const module = this.#module as SiteModule
    const goes = (item: ListItem) => this.#goes(item)
    const items = this.#list ? itemsOf(this.#list).filter(goes) : []
    return items.flatMap((item): Array<[number, number]> => {
      const range: [number, number] = [item.from, item.to]
      const { statement } = item
      return statement && module.statements.includes(statement)
        ? [range, [statement.from, statement.to]]
        : [range]
    })
  }

  #goes(item: ListItem): boolean {
    if (item.kind === 'unread') return false
    if (item.list) return item.list.items.every((one) => this.#goes(one))
    return item.values.every((value) => {
      const n = this.#routes.indexOf(value)
      return n >= 0 && !this.#why.has(n)
    })
  }

  /** What still uses a file once these go, or undefined for nothing. */
  #usedBy(file: string, going: ReadonlySet<string>): string | undefined {
    for (const user of this.#code.users(file)) {
      if (user.typeOnly || going.has(user.file)) continue
      if (user.file !== CONFIG) return user.file
      if (this.#configUses(file)) return CONFIG
    }
    return this.#code.namedBy(file)
  }

  #configUses(file: string): boolean {
    const module = this.#module as SiteModule
    const gone = this.#gone()
    const reaches = (token: number | undefined) =>
      token !== undefined &&
      this.#code.resolve(CONFIG, module.tokens[token]?.text.slice(1, -1) as string) === file
    for (const { kind, specifier, bindings, typeOnly } of module.statements) {
      if (typeOnly || !reaches(specifier)) continue
      if (kind !== 'import' || bindings.length === 0) return true
      if (bindings.some((one) => !one.typeOnly && usedOutside(module, one.as, gone))) return true
    }
    const named = new Set(module.statements.map(({ specifier }) => specifier))
    return importsOf(module).some(
      ({ token, typeOnly }) =>
        !typeOnly &&
        !named.has(token) &&
        reaches(token) &&
        !gone.some(([from, to]) => token >= from && token < to),
    )
  }

  /** Leaves every route that cannot move while another or the site's code stays as it is. */
  #settle(): void {
    for (let changed = true; changed; ) {
      changed = false
      const going = this.#going()
      const needing = (file: string) =>
        this.#moving().filter((route) => this.#needs(route).includes(file))
      for (const file of going) {
        const routes = needing(file)
        const held = this.#files.get(file)
        const staying = held && [...held.routes].find((route) => this.#why.has(route))
        const broken = this.#broken.get(file)
        const used = this.#usedBy(file, going)
        const why = broken
          ? broken.why
          : staying !== undefined
            ? {
                reason: `${file} holds it beside ${this.#path(staying)}, which is left`,
                write: `what ${this.#path(staying)} needs, or a file of its own for each, ${AGAIN}`,
              }
            : used
              ? {
                  reason: `it needs ${file}, which ${used} uses too`,
                  write: `what both need in a file under ${this.#code.components}, imported by each, ${AGAIN}`,
                }
              : this.#cannotMove(file)
        if (!why) continue
        const all = held ? [...routes, ...held.routes] : routes
        if (this.#leave(all, why)) changed = true
      }
    }
  }

  /** Why a file would not do the same from `components/`. */
  #cannotMove(file: string): Why | undefined {
    if (file === CONFIG)
      return {
        reason: `code it needs imports ${CONFIG}`,
        write: `what they need of it in a file under ${this.#code.components}shared/, ${AGAIN}`,
      }
    if (!existsSync(join(this.#code.site, file)))
      return { reason: `it needs ${file}, which is not there`, write: `it, ${AGAIN}` }
    if (!this.#code.files.has(file)) return undefined
    const module = this.#code.module(file)
    if (!module)
      return {
        reason: `it needs ${file}, which cannot be read`,
        write: `that file where ${this.#code.components} has the site's own code, ${AGAIN}`,
      }
    const place = readsItsPlace(module)
    if (place) return this.#placeRead(`${file}, which it needs,`, place)
    if (/(?:^|\/)actions\//.test(sharedPlace(file)))
      return {
        reason: `it needs ${file}, and only ${this.#code.components}actions/ may have that name`,
        write: `that file in a folder of another name, ${AGAIN}`,
      }
    return undefined
  }

  // ------------------------------------------------------------------ what is written

  /** Every file as it would be, or undefined where one more route had to be left. */
  #write(): Pick<RoutesPlan, 'moves' | 'files' | 'rewritten' | 'writes' | 'removes'> | undefined {
    const code = this.#code
    const routes = this.#moving()
    const going = this.#going()
    this.#addTypes(going)
    const place = new Map<string, string>()
    const again = new Map<string, RouteFile>()
    const taken = new Set<string>()
    /** A path no other file here takes, or undefined where one of the site's has it. */
    const claim = (folder: string, path: string, needs: () => number[]) => {
      const ending = /\.[^./]+$/.exec(path)?.[0] ?? ''
      let free = `${code.components}${folder}${path}`
      for (let n = 2; taken.has(free.toLowerCase()); n++)
        free = `${code.components}${folder}${path.slice(0, path.length - ending.length)}-${n}${ending}`
      taken.add(free.toLowerCase())
      if (!existsSync(join(code.site, free))) return free
      this.#leave(needs(), {
        reason: `${free} is already there`,
        write: `one of the two under another name, ${AGAIN}`,
      })
      return undefined
    }
    let clear = true
    const needing = (file: string) => () =>
      routes.filter(
        (route) => this.#needs(route).includes(file) || this.#files.get(file)?.routes.has(route),
      )
    for (const file of [...going].sort()) {
      const held = this.#files.get(file)
      if (held?.empty) continue
      const whole = held && !held.others && held.own.size > 0
      const to = claim(
        whole ? 'routes/' : 'shared/',
        whole ? routesPlace(file) : sharedPlace(file),
        needing(file),
      )
      if (to === undefined) clear = false
      else place.set(file, to)
    }
    for (const held of this.#files.values()) {
      const mine = [...held.own.keys()].filter((route) => !this.#why.has(route))
      const passes =
        mine.length > 0 && held.others && (going.has(held.file) || code.isComponent(held.file))
      if (!passes) continue
      const inside = code.isComponent(held.file)
        ? held.file.slice(code.components.length).replace(/^shared\//, '')
        : held.file
      const to = claim('routes/', routesPlace(inside), () => mine)
      if (to === undefined) clear = false
      else again.set(to, held)
    }
    const written = new Map<string, Array<{ route: number; item: ListItem }>>()
    for (const route of routes) {
      const item = this.#itemOf(route) as ListItem
      if (this.#homeOf(route)) continue
      const file = fileForRoute(this.#path(route))
      written.set(file, [...(written.get(file) ?? []), { route, item }])
    }
    const placed = new Map<string, Array<{ route: number; item: ListItem }>>()
    for (const [file, those] of written) {
      const to = claim('routes/', file, () => those.map(({ route }) => route))
      if (to === undefined) clear = false
      else placed.set(to, those)
    }
    if (!clear) return undefined

    const now = (file: string) => place.get(file) ?? file
    const moves: MovedRoute[] = []
    const writes = new Map<string, string>()
    for (const [file, to] of place) {
      const held = this.#files.get(file)
      const text = held?.text ?? code.text(file)
      writes.set(to, code.files.has(file) ? code.following(file, text, to, now) : text)
      if (held && !held.others)
        for (const [route, name] of held.own)
          moves[route] = { route: this.#path(route), file: to, name }
    }
    for (const [to, held] of again) {
      const names: string[] = []
      for (const [route, name] of held.own)
        if (!this.#why.has(route)) {
          names.push(name)
          moves[route] = { route: this.#path(route), file: to, name }
        }
      writes.set(
        to,
        `export { ${names.join(', ')} } from ${quotedPath(specifierTo(to, now(held.file)), `'`)}\n`,
      )
    }
    for (const [to, those] of placed) {
      const { text, names } = this.#moduleOf(to, those, now)
      writes.set(to, text)
      for (const [route, name] of names) moves[route] = { route: this.#path(route), file: to, name }
    }
    const rewritten: string[] = []
    const config = this.#configText(routes, now)
    if (config !== undefined && routes.length > 0) writes.set(CONFIG, config)
    for (const file of code.files.keys()) {
      if (going.has(file) || file === CONFIG) continue
      if (!code.reached(file).some(({ target }) => target !== undefined && place.has(target)))
        continue
      const source = code.text(file)
      const text = code.following(file, source, file, now)
      if (text === source) continue
      writes.set(file, text)
      rewritten.push(file)
    }
    return {
      moves: moves.filter(Boolean),
      files: [...place]
        .filter(([, to]) => to.startsWith(`${code.components}shared/`))
        .map(([from, to]) => ({ from, to })),
      rewritten,
      writes,
      removes: [...going].sort(),
    }
  }

  /** Adds the files of types that nothing but these use, and that nothing keeps where they are. */
  #addTypes(going: Set<string>): void {
    for (let added = true; added; ) {
      added = false
      for (const file of [...going])
        for (const { target } of this.#code.reached(file)) {
          if (target === undefined || going.has(target) || this.#code.isComponent(target)) continue
          if (target === CONFIG || !this.#code.files.has(target)) continue
          if (this.#cannotMove(target) || this.#code.namedBy(target)) continue
          if (this.#code.users(target).some((user) => !going.has(user.file))) continue
          if (
            existsSync(join(this.#code.site, this.#code.components, 'shared', sharedPlace(target)))
          )
            continue
          const runs = this.#code
            .reached(target)
            .some(
              (one) =>
                one.target !== undefined &&
                !one.typeOnly &&
                !going.has(one.target) &&
                !this.#code.isComponent(one.target),
            )
          if (runs) continue
          going.add(target)
          added = true
        }
    }
  }

  /** A module of the routes the config wrote out, with the imports they use. */
  #moduleOf(
    file: string,
    those: ReadonlyArray<{ route: number; item: ListItem }>,
    now: (target: string) => string,
  ) {
    const module = this.#module as SiteModule
    const { tokens, source } = module
    const words = new Set(tokens.filter(({ kind }) => kind === 'word').map(({ text }) => text))
    const taken = namesUsed(module, 0, tokens.length, words)
    const names = new Map<number, string>()
    const uses = new Set<string>()
    const imported = new Set(
      module.statements.filter(({ kind }) => kind === 'import').flatMap((one) => one.names),
    )
    const parts = those.map(({ route, item }) => {
      const [from, to] = this.#rangeOf(item)
      if (item.kind === 'imported') {
        const [as = ''] = item.path as string[]
        const [name, specifier] = this.#bindingOf(as)
        names.set(route, as)
        return `export { ${name === as ? as : `${name} as ${as}`} } from ${quotedPath(specifier, "'")}`
      }
      for (const name of namesUsed(module, from, to, imported)) uses.add(name)
      const start = tokens[from]?.start as number
      const end = tokens[to - 1]?.end as number
      if (item.kind === 'declared') {
        names.set(route, item.statement?.names[0] as string)
        const lead = source.slice(withComment(source, start), start)
        return `${leadOf(module, item)}${lead}export ${dedented(module, start, end)}`
      }
      const name = exportForRoute(this.#path(route), taken)
      taken.add(name)
      names.set(route, name)
      return `${leadOf(module, item)}export const ${name} = ${dedented(module, start, end)}`
    })
    const lines = module.statements.flatMap((statement): Array<[boolean, string]> => {
      if (statement.kind !== 'import') return []
      const line = importKeeping(module, statement, ({ as }: Binding) => uses.has(as))
      const specifier = tokens[statement.specifier as number]?.text.slice(1, -1) as string
      return line ? [[this.#code.resolve(CONFIG, specifier) !== undefined, line]] : []
    })
    const imports = [...lines.filter(([own]) => !own), ...lines.filter(([own]) => own)].map(
      ([, line]) => line,
    )
    const text = `${imports.length > 0 ? `${imports.join('\n')}\n\n` : ''}${parts.join('\n\n')}\n`
    return { text: this.#code.following(CONFIG, text, file, now), names }
  }

  /** What a package calls something the config imports of it, and the package. */
  #bindingOf(as: string): [name: string, specifier: string] {
    const module = this.#module as SiteModule
    for (const { kind, bindings, specifier } of module.statements)
      for (const one of kind === 'import' ? bindings : [])
        if (one.as === as)
          return [one.name, module.tokens[specifier as number]?.text.slice(1, -1) as string]
    return [as, '']
  }

  /** The config without the routes that move; undefined where its list cannot be taken out. */
  #configText(
    routes: readonly number[],
    now: (target: string) => string = (target) => target,
  ): string | undefined {
    const module = this.#module
    const found = module && routesProperty(module.source)
    if (!module || !found) return undefined
    const { source, tokens } = module
    const edits: Array<{ start: number; end: number; text: string }> = []
    const gone = this.#gone()
    const list = this.#list
    const whole = routes.length === 0 || (list?.items.every((item) => this.#goes(item)) ?? false)
    if (whole) {
      const start = withRoutesComment(source, tokens[found.start]?.start as number)
      const comma = tokens[found.end]?.text === ',' ? found.end : found.end - 1
      const after = afterItem(module, found.end)
      const last = tokens[comma]?.end as number
      let [from, to] = wholeLines(
        source,
        start,
        after ? source.indexOf(after, last) + after.length : last,
      )
      // On a line with others: the space beside it goes, and the comma before it where it is last.
      if (from === start && to === last) {
        while (/[ \t]/.test(source[to] ?? '')) to++
        const before = tokens[found.start - 1]
        if (source[to] === '}' && before?.text === ',') {
          from = before.start
          to = last
        }
      }
      edits.push({ start: from, end: to, text: '' })
      gone.push([found.start, found.end])
    } else if (list) edits.push(...this.#withoutItems(module, list))
    const dropped = new Set<Statement>()
    for (const { statement } of list ? itemsOf(list).filter((item) => this.#goes(item)) : []) {
      if (!statement || dropped.has(statement)) continue
      dropped.add(statement)
      const start = withComment(source, tokens[statement.from]?.start as number)
      const [from, to] = wholeLines(source, start, tokens[statement.to - 1]?.end as number)
      edits.push({ start: from, end: to, text: '' })
    }
    for (const statement of module.statements) {
      if (statement.kind !== 'import' || statement.bindings.length === 0) continue
      const unused = new Set(
        statement.names.filter(
          (name) =>
            gone.some(([from, to]) => namesUsed(module, from, to, new Set([name])).size > 0) &&
            !usedOutside(module, name, gone),
        ),
      )
      if (unused.size === 0) continue
      const kept = importKeeping(module, statement, ({ as }) => !unused.has(as))
      const start = tokens[statement.from]?.start as number
      const end = tokens[statement.to - 1]?.end as number
      const [from, to] = kept ? [start, end] : wholeLines(source, start, end)
      edits.push({ start: from, end: to, text: kept })
    }
    return this.#code.following(CONFIG, edited(source, edits), CONFIG, now)
  }

  /** The edits that take the items that move out of a list some stay in. */
  #withoutItems(module: SiteModule, list: RouteList) {
    const { source, tokens } = module
    const out: Array<{ start: number; end: number; text: string }> = []
    const staying = list.items.filter((item) => !this.#goes(item))
    for (const item of staying) if (item.list) out.push(...this.#withoutItems(module, item.list))
    if (staying.length === list.items.length || list.open < 0) return out
    const start = (item: ListItem) => tokens[item.from]?.start as number
    const alone = (item: ListItem) =>
      source.slice(source.lastIndexOf('\n', start(item) - 1) + 1, start(item)).trim() === ''
    if (list.items.every(alone)) {
      for (const item of list.items) {
        if (!this.#goes(item)) continue
        const comma = tokens[item.to]?.text === ',' ? item.to : item.to - 1
        const last = tokens[comma]?.end as number
        const after = afterItem(module, item.to)
        const [from, to] = wholeLines(
          source,
          withComment(source, start(item)),
          after ? source.indexOf(after, last) + after.length : last,
        )
        out.push({ start: from, end: to, text: '' })
      }
      return out
    }
    const first = tokens[list.open]?.end as number
    const last = list.items.at(-1) as ListItem
    return [
      {
        start: first,
        end: tokens[last.to - 1]?.end as number,
        text: staying.map((item) => source.slice(start(item), tokens[item.to - 1]?.end)).join(', '),
      },
    ]
  }

  // ------------------------------------------------------------------ tried, as a save is

  /** Whether trying it left another route, for it to be planned again. */
  async #refused(
    made: Pick<RoutesPlan, 'moves' | 'writes'>,
    beside: readonly DeclaredRoute[],
    already: readonly string[],
  ): Promise<boolean> {
    const { components } = this.#code
    const changes = new Map(
      [...made.writes]
        .filter(([file]) => file.startsWith(components))
        .map(([file, text]) => [file.slice(components.length), text]),
    )
    const found = await tryRoutesOffline(this.#config, changes, beside)
    const routes = this.#moving()
    const at = (move: MovedRoute) =>
      routes.find((route) => this.#path(route) === move.route) as number
    const label = (file: string) => `components/${file.slice(components.length)}`
    const refused = (which: readonly MovedRoute[], problem: string) =>
      this.#leave(which.map(at), {
        reason: `it would be refused in components/routes/: ${problem}`,
        write: `it so that it is not, ${AGAIN}`,
      })
    let left = false
    for (const problem of found.problems.filter((one) => !already.includes(one))) {
      const those = made.moves.filter(({ file }) => problem.includes(label(file)))
      left = refused(those.length > 0 ? those : made.moves, problem) || left
    }
    if (left) return true
    for (const move of made.moves)
      if (!same(this.#routes[at(move)] as SiteRoute, found, label(move.file), move.name))
        left = refused([move], 'it would not answer as it does now') || left
    return left
  }
}

/** Whether a route answers with the path, methods and options it had. */
function same(was: SiteRoute, found: CheckedRoutes, file: string, name: string): boolean {
  const now = found.routes.find((one) => one.file === file && one.name === name)?.route
  return (
    now !== undefined &&
    now.path === was.path &&
    Object.keys(now.handlers).sort().join() === Object.keys(was.handlers).sort().join() &&
    Bun.deepEquals(now.options, was.options)
  )
}

/** Where the comment above `routes` starts, where it speaks of them. */
function withRoutesComment(source: string, start: number): number {
  let from = start
  for (;;) {
    const line = source.lastIndexOf('\n', from - 1)
    if (line < 0) return from
    const above = source.lastIndexOf('\n', line - 1) + 1
    if (!/^\s*\/\/.*\b(?:route|endpoint)/i.test(source.slice(above, line))) return from
    from = above + (/^[ \t]*/.exec(source.slice(above))?.[0].length ?? 0)
  }
}

/** Writes the plan, every file or none; false where it has nothing to write. */
export function applyRoutes(config: CromboloConfig, plan: RoutesPlan): boolean {
  if (plan.writes.size === 0) return false
  writeAllOrNone(config.siteDir, plan.writes, plan.removes)
  for (const folder of new Set(plan.removes.map((file) => file.split('/')[0] as string)))
    if (plan.removes.some((file) => file.startsWith(`${folder}/`)))
      removeEmptyFolder(join(config.siteDir, folder))
  return true
}

/** The report, as `upgrade check` returns it; null for a site with nothing to say of its routes. */
export function routesReport(plan: RoutesPlan, moved = false) {
  if (!plan.listed && plan.problems.length === 0) return null
  return {
    moves: plan.moves,
    left: plan.left,
    files: plan.files,
    rewritten: plan.rewritten,
    problems: plan.problems,
    moved: moved ? plan.moves.map(({ route }) => route) : [],
  }
}

/** Whether it stops the site starting once `--fix` has run. */
export const routesBlock = (plan: RoutesPlan): boolean =>
  plan.left.length > 0 || plan.problems.length > 0

/** As the command prints it, a line each. */
export function routesLines(plan: RoutesPlan, moved?: boolean): string[] {
  const { moves, left, files, rewritten, problems } = plan
  const out: string[] = []
  if (moves.length + left.length > 0)
    out.push(
      moved
        ? 'Routes are kept in components/routes/ now:'
        : 'Routes are kept in components/routes/ now. This site lists them in crombolo.config.ts, and will not start until none is left:',
    )
  for (const { route, file, name } of moves)
    out.push(`  route    ${route}${moved ? ' moved' : ''}: ${file}, as ${name}`)
  for (const { from, to } of files) out.push(`  file     ${from}${moved ? ' moved' : ''}: ${to}`)
  for (const file of rewritten) out.push(`  imports  ${file}${moved ? ' rewritten' : ''}`)
  for (const { route, reason, write } of left)
    out.push(`  left     ${route}: ${reason}`, `             write ${write}`)
  if (problems.length > 0)
    out.push('What components/routes/ holds already stops the site starting:')
  for (const problem of problems) out.push(`  stops    ${problem}`)
  if (plan.listed && moves.length + left.length === 0)
    out.push(
      moved
        ? '  config   the empty routes taken out of crombolo.config.ts'
        : '  config   crombolo.config.ts has an empty routes, which --fix takes out',
    )
  if (moved === undefined && moves.length > 0) out.push(`Run \`${MOVE_ROUTES}\` to move them.`)
  return out
}
