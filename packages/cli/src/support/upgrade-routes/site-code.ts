/** The site's own files as its code imports them (story 768): what each reaches, and what uses it. */

import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { dirname, isAbsolute, join, posix, relative, resolve, sep } from 'node:path'
import { quotedPath } from '@crombolo/core'
import type { CromboloConfig } from '@crombolo/server'
import { type SiteFiles, siteFiles, specifierTo } from '../upgrade-forms/code.ts'
import { edited, importsOf, readModule, type SiteModule } from './module.ts'

export const CONFIG = 'crombolo.config.ts'

export interface Reached {
  /** The file, by its path from the site; undefined for a package's. */
  target: string | undefined
  specifier: string
  typeOnly: boolean
}

const ENDINGS = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts', '.json']

export class SiteCode {
  readonly site: string
  /** `components/`, or what the site calls it. */
  readonly components: string
  readonly files: SiteFiles
  readonly #real: string
  readonly #modules = new Map<string, SiteModule | undefined>()
  readonly #reached = new Map<string, Reached[]>()
  readonly #packages = new Map<string, boolean>()
  #users: Map<string, Array<{ file: string; typeOnly: boolean }>> | undefined

  constructor(config: CromboloConfig) {
    this.site = config.siteDir
    this.#real = realpathSync(config.siteDir)
    this.components = `${relative(config.siteDir, config.componentsDir).split(sep).join('/')}/`
    this.files = siteFiles(config).code
  }

  /** Whether a file is among the components. */
  isComponent(file: string): boolean {
    return file.startsWith(this.components)
  }

  text(file: string): string {
    return this.files.get(file) ?? readFileSync(join(this.site, file), 'utf8')
  }

  /** The module, or undefined where it is not code or cannot be read. */
  module(file: string): SiteModule | undefined {
    if (!this.#modules.has(file)) {
      const source = this.files.get(file)
      this.#modules.set(file, source === undefined ? undefined : readModule(source))
    }
    return this.#modules.get(file)
  }

  /** The site's file an import reaches, or undefined for a package's. */
  resolve(from: string, specifier: string): string | undefined {
    if (specifier.startsWith('.')) {
      const plain = posix.normalize(posix.join(posix.dirname(from), specifier))
      return this.#file(plain) ?? plain
    }
    if (isAbsolute(specifier) || /^(?:node|bun|https?|data):/.test(specifier)) return undefined
    if (this.#isPackage(specifier)) return undefined
    // A path the site's package.json or tsconfig.json names.
    try {
      const found = Bun.resolveSync(specifier, dirname(join(this.#real, from)))
      const path = relative(this.#real, found).split(sep).join('/')
      return path.startsWith('..') || isAbsolute(path) || path.includes('node_modules/')
        ? undefined
        : path
    } catch {
      return undefined
    }
  }

  #file(path: string): string | undefined {
    for (const ending of [...ENDINGS, ...ENDINGS.slice(1).map((one) => `/index${one}`)]) {
      const at = join(this.site, path + ending)
      if (existsSync(at) && statSync(at).isFile()) return path + ending
    }
    return undefined
  }

  #isPackage(specifier: string): boolean {
    if (specifier.startsWith('#')) return false
    const name = specifier
      .split('/')
      .slice(0, specifier.startsWith('@') ? 2 : 1)
      .join('/')
    let known = this.#packages.get(name)
    if (known === undefined) {
      known = false
      for (let dir = resolve(this.site); ; dir = dirname(dir)) {
        if (existsSync(join(dir, 'node_modules', name))) known = true
        if (known || dir === dirname(dir)) break
      }
      this.#packages.set(name, known)
    }
    return known
  }

  /** What a file imports, wherever in it. */
  reached(file: string): Reached[] {
    let found = this.#reached.get(file)
    if (!found) {
      const module = this.module(file)
      const named = module
        ? importsOf(module)
        : [
            ...(this.files.get(file) ?? '').matchAll(
              /(?:from|import)\s*\(?\s*(['"])((?:(?!\1)[^\n])+)\1/g,
            ),
          ].map(([, , specifier]) => ({ specifier: specifier as string, typeOnly: false }))
      found = named.map(({ specifier, typeOnly }) => ({
        specifier,
        typeOnly,
        target: this.resolve(file, specifier),
      }))
      this.#reached.set(file, found)
    }
    return found
  }

  /** The site's files that import one. */
  users(file: string): ReadonlyArray<{ file: string; typeOnly: boolean }> {
    if (!this.#users) {
      this.#users = new Map()
      for (const from of this.files.keys())
        for (const { target, typeOnly } of this.reached(from)) {
          if (target === undefined || target === from) continue
          const users = this.#users.get(target) ?? []
          const already = users.find((user) => user.file === from)
          if (already) already.typeOnly &&= typeOnly
          else users.push({ file: from, typeOnly })
          this.#users.set(target, users)
        }
    }
    return this.#users.get(file) ?? []
  }

  /** What names a file by its path rather than importing it, such as a script or a screen's `module`. */
  namedBy(file: string): string | undefined {
    const pkg = join(this.site, 'package.json')
    if (existsSync(pkg) && readFileSync(pkg, 'utf8').includes(file)) return 'package.json'
    const module = this.module(CONFIG)
    if (!module) return undefined
    const imported = new Set(importsOf(module).map(({ token }) => token))
    const names = module.tokens.some(
      ({ kind, text }, n) =>
        kind === 'string' && !imported.has(n) && posix.normalize(text.slice(1, -1) || '.') === file,
    )
    return names ? CONFIG : undefined
  }

  /** A file's code as it is in `self`, its imports following it and what they reach. */
  following(file: string, source: string, self: string, now: (target: string) => string): string {
    const module = readModule(source)
    if (!module) throw new Error(`${file} cannot be read`)
    return edited(
      source,
      importsOf(module).flatMap(({ token, specifier }) => {
        const target = this.resolve(file, specifier)
        if (target === undefined) return []
        const to = now(target)
        if (to === target && self === file) return []
        const { start, end, text } = module.tokens[token] as SiteModule['tokens'][number]
        const quote = text[0] as string
        return [{ start, end, text: quotedPath(specifierTo(self, to), quote) }]
      }),
    )
  }
}
