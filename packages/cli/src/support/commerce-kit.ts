/**
 * What `crombolo commerce add` writes (story 572): the cart's actions and
 * components, plain or React, into the site, the site's to change. A file is
 * written when it is missing, refreshed when it is still as this wrote it, and
 * left alone, named, when the site has changed it. What was written is recorded
 * in `.crombolo/commerce-files.json` by hash.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'

export const COMMERCE_KIT_DIR = join(import.meta.dir, '..', '..', 'commerce')
export const COMMERCE_FILES_RECORD = '.crombolo/commerce-files.json'

export type KitFlavour = 'plain' | 'react'
export type KitFileState = 'written' | 'refreshed' | 'unchanged' | 'kept'

const hash = (text: string) => createHash('sha256').update(text).digest('hex')

function filesIn(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out
  for (const name of readdirSync(dir).sort()) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) filesIn(path, out)
    else out.push(path)
  }
  return out
}

/** The kit's files for a flavour, by the path each is written at in the site. */
export function kitFiles(flavour: KitFlavour, kit = COMMERCE_KIT_DIR): Map<string, string> {
  const files = new Map<string, string>()
  for (const part of ['common', flavour]) {
    const root = join(kit, part)
    for (const file of filesIn(root)) files.set(relative(root, file), readFileSync(file, 'utf8'))
  }
  return files
}

/** Writes the kit into `site`, answering each file's state. */
export function writeKit(
  site: string,
  flavour: KitFlavour,
  kit = COMMERCE_KIT_DIR,
): { path: string; state: KitFileState }[] {
  const recordPath = join(site, COMMERCE_FILES_RECORD)
  let record: Record<string, string> = {}
  try {
    record = JSON.parse(readFileSync(recordPath, 'utf8')) as Record<string, string>
  } catch {}
  const out: { path: string; state: KitFileState }[] = []
  for (const [path, text] of kitFiles(flavour, kit)) {
    const target = join(site, path)
    const current = existsSync(target) ? readFileSync(target, 'utf8') : undefined
    let state: KitFileState
    if (current === undefined) state = 'written'
    else if (current === text) state = 'unchanged'
    else if (record[path] === hash(current)) state = 'refreshed'
    else state = 'kept'
    if (state === 'written' || state === 'refreshed') {
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, text)
    }
    if (state !== 'kept') record[path] = hash(text)
    out.push({ path, state })
  }
  mkdirSync(dirname(recordPath), { recursive: true })
  writeFileSync(recordPath, `${JSON.stringify(record, null, 2)}\n`)
  return out
}

export const CART_IMPORT = "import * as cart from '#actions/cart.ts'"

/**
 * The config with `cart` among its actions, or undefined when this cannot tell
 * where to put it; unchanged when it is there already. Pure.
 */
export function withCartAction(config: string): string | undefined {
  if (/\bactions\s*:\s*\{[^}]*\bcart\b/.test(config)) return config
  const imported = config.includes(CART_IMPORT)
    ? config
    : config.replace(/^((?:import[^\n]*\n)+)/, `$1${CART_IMPORT}\n`)
  if (imported === config && !config.includes(CART_IMPORT)) return undefined
  if (/\bactions\s*:\s*\{/.test(imported))
    return imported.replace(/\bactions\s*:\s*\{\s*/, (found) => `${found.trimEnd()} cart, `)
  if (/defineConfig\(\s*\{\s*\}\s*\)/.test(imported))
    return imported.replace(/defineConfig\(\s*\{\s*\}\s*\)/, 'defineConfig({ actions: { cart } })')
  if (/defineConfig\(\s*\{/.test(imported))
    return imported.replace(/defineConfig\(\s*\{/, (found) => `${found}\n  actions: { cart },`)
  return undefined
}

/** Whether the site's package.json maps `#actions/*`, which the copied files import. */
export function mapsActions(site: string): boolean {
  try {
    const pkg = JSON.parse(readFileSync(join(site, 'package.json'), 'utf8')) as {
      imports?: Record<string, string>
    }
    return pkg.imports?.['#actions/*'] !== undefined
  } catch {
    return false
  }
}
