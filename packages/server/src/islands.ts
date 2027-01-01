/**
 * The browser code for a generation's islands (story 209), built when the
 * generation is taken and served beside it, so a page and its islands always
 * match. Or, with `islands.manifest`, the files a site's own Vite build wrote.
 * docs/rendering.md, "Islands".
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, isAbsolute, join, posix, relative, resolve, sep } from 'node:path'
import { ACTIONS_DIR, MIDDLEWARE_DIR, ROUTES_DIR } from '@crombolo/common'
import { isPathPart } from '@crombolo/core'
import { ISLANDS_DIR, ISLANDS_PATH, type IslandManifest, isClientModule } from '@crombolo/render'
import { writeFileAtomic } from './atomic-write.ts'
import type { IslandsConfig } from './config.ts'

/** What a client module may not import: code that only runs on the server. */
const SERVER_ONLY =
  /^(@crombolo\/(crombolo|render|server|core|data|content|auth|schema|transfer|api-delivery|api-management)(\/.*)?|node:.*|bun(:.*)?)$/
/** Whether a client module importing this would pull server code into the browser. */
export const isServerOnly = (specifier: string): boolean =>
  SERVER_ONLY.test(specifier) && !BROWSER_ENTRIES.has(specifier)

/**
 * What a browser module is told when it imports `specifier`, where that reaches the site's server
 * code: a server action (story 644), which it is given as a prop, a route (story 767) or a
 * middleware (story 770).
 */
export function serverImportRefusal(
  componentsDir: string,
  from: string,
  specifier: string,
): string | undefined {
  if (!specifier.startsWith('.')) return undefined
  const reaches = (folder: string) => {
    const target = relative(join(componentsDir, folder), resolve(dirname(from), specifier))
    return !target.startsWith('..') && !isAbsolute(target)
  }
  return reaches(ACTIONS_DIR)
    ? `imports ${specifier}, a server action. Code that runs in the browser is given an action as a prop instead.`
    : reaches(ROUTES_DIR)
      ? `imports ${specifier}, a route handler. Code that runs in the browser calls its address instead.`
      : reaches(MIDDLEWARE_DIR)
        ? `imports ${specifier}, a middleware. Code that runs in the browser cannot use one.`
        : undefined
}

/** The parts of `@crombolo/crombolo` a browser runs: React's mount, and revived actions. */
const BROWSER_ENTRY = '@crombolo/crombolo/islands-react'
const BROWSER_ENTRIES = new Set([BROWSER_ENTRY, '@crombolo/crombolo/client'])

const toKey = (path: string) => path.split(sep).join('/')
const scanner = new Bun.Transpiler({ loader: 'tsx' })
const MODULE = /\.[jt]sx?$/

/** The modules under `root`, by their path from `from`. */
function modulesUnder(root: string, from: string): string[] {
  if (!existsSync(root)) return []
  const out: string[] = []
  const walk = (current: string) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, entry.name)
      if (entry.isDirectory()) walk(path)
      else if (MODULE.test(entry.name)) out.push(toKey(relative(from, path)))
    }
  }
  walk(root)
  return out
}

/** `components/client/<name>.ts`: modules an `<Island>` mounts. */
const mountModules = (dir: string): string[] => modulesUnder(join(dir, 'client'), dir)

/** A generation's client modules, whose sources it keeps beside its views. */
export function clientModulesIn(dir: string): string[] {
  const kept = join(dir, ISLANDS_DIR, 'src')
  return modulesUnder(kept, kept)
}

/** Whether a generation has browser code to build. */
export const hasIslands = (dir: string, transformed: readonly string[]): boolean =>
  transformed.length > 0 || mountModules(dir).length > 0

/**
 * The manifest Main's pages name where Vite builds its islands, or serves them in development;
 * undefined where Crombolo builds them.
 */
export function viteIslandsAddress(config: {
  development: boolean
  islands?: IslandsConfig
}): string | undefined {
  if (config.development && config.islands?.devServer) return `${ISLANDS_PATH}/dev/manifest.json`
  return config.islands?.manifest ? `${ISLANDS_PATH}/vite/manifest.json` : undefined
}

/** Every file a relative import may name: as written, with an extension, or a folder's index. */
function importCandidates(from: string, specifier: string): string[] {
  const target = posix.join(posix.dirname(from), specifier)
  const names = ['.ts', '.tsx', '.js', '.jsx']
  return [target, ...names.map((x) => target + x), ...names.map((x) => `${target}/index${x}`)]
}

/**
 * Whether a change touches what runs in the browser (story 755): a client module, one an
 * `<Island>` mounts, or a file either imports. `files` are the components now, by path;
 * `changed` each changed path with its text before.
 */
export function changesBrowserCode(
  files: ReadonlyMap<string, string>,
  changed: ReadonlyMap<string, string | null>,
): boolean {
  const inBrowser = (path: string, text: string | null | undefined) =>
    MODULE.test(path) && (path.startsWith('client/') || isClientModule(text ?? ''))
  for (const [path, before] of changed)
    if (inBrowser(path, before) || inBrowser(path, files.get(path))) return true
  const reached = [...files].filter(([path, text]) => inBrowser(path, text)).map(([path]) => path)
  const seen = new Set(reached)
  for (const from of reached) {
    if (!MODULE.test(from)) continue
    for (const { path } of scanner.scanImports(files.get(from) ?? '')) {
      if (!path.startsWith('.')) continue
      const candidates = importCandidates(from, path)
      if (candidates.some((one) => changed.has(one))) return true
      const found = candidates.find((one) => files.has(one))
      if (!found || seen.has(found)) continue
      seen.add(found)
      reached.push(found)
    }
  }
  return false
}

/** `client/species-map.ts` as an `<Island>` names it: `client/species-map`. */
const moduleId = (key: string, client: Set<string>) =>
  client.has(key) ? key : key.replace(/\.[jt]sx?$/, '')

/**
 * Bundles a generation's client modules and `<Island>` modules with React's
 * mount, into `<generation>/.islands/out/` with `manifest.json`. Throws with
 * every problem, each naming its file, when the build fails.
 */
export async function buildIslands(
  generation: Generation & {
    /** Built though they are there: an earlier process's hold packages as they were then (story 1339). */
    again?: boolean
  },
): Promise<IslandManifest | undefined> {
  const { dir, transformed, again } = generation
  if (!hasIslands(dir, transformed)) return undefined
  const islands = join(dir, ISLANDS_DIR)
  const out = join(islands, 'out')
  const manifest = join(out, 'manifest.json')
  if (!again && existsSync(manifest))
    return JSON.parse(readFileSync(manifest, 'utf8')) as IslandManifest
  mkdirSync(islands, { recursive: true })
  const building = mkdtempSync(join(islands, 'building-'))
  try {
    const built = await buildInto(building, generation)
    // Each file whole, as another server may be answering from them, and the one that names them last.
    for (const file of readdirSync(building, { recursive: true, withFileTypes: true })) {
      if (!file.isFile()) continue
      const from = join(file.parentPath, file.name)
      const to = join(out, relative(building, from))
      mkdirSync(dirname(to), { recursive: true })
      renameSync(from, to)
    }
    writeFileAtomic(manifest, JSON.stringify(built))
    return built
  } finally {
    rmSync(building, { recursive: true, force: true })
  }
}

interface Generation {
  dir: string
  hash: string
  transformed: string[]
  development: boolean
}

async function buildInto(out: string, generation: Generation): Promise<IslandManifest> {
  const { dir, hash } = generation
  const islands = join(dir, ISLANDS_DIR)
  const client = new Set(generation.transformed)
  const mounts = mountModules(dir)
  const reactEntry = join(islands, 'react-mount.ts')
  if (client.size > 0) writeFileSync(reactEntry, `export { mount } from '${BROWSER_ENTRY}'\n`)

  const entries = [
    ...[...client].map((key) => join(dir, ...key.split('/'))),
    ...mounts.map((key) => join(dir, ...key.split('/'))),
    ...(client.size > 0 ? [reactEntry] : []),
  ]
  const keyOf = (path: string) => toKey(relative(dir, path))
  const refused: string[] = []
  const result = await Bun.build({
    entrypoints: entries,
    outdir: out,
    root: dir,
    target: 'browser',
    format: 'esm',
    splitting: true,
    minify: !generation.development,
    naming: { entry: '[dir]/[name]-[hash].[ext]', chunk: 'chunks/[name]-[hash].[ext]' },
    define: {
      'process.env.NODE_ENV': JSON.stringify(generation.development ? 'development' : 'production'),
    },
    throw: false,
    plugins: [
      {
        name: 'crombolo-islands',
        setup(build) {
          // A client module's snapshot copy is its server stub; the browser gets its source.
          build.onLoad({ filter: /\.[jt]sx?$/ }, (args) => {
            const key = keyOf(args.path)
            if (key.startsWith('..') || !client.has(key)) return undefined
            const source = readFileSync(join(islands, 'src', ...key.split('/')), 'utf8')
            // From the source too: the bundler drops an unused import before resolving it.
            for (const specifier of scanner.scanImports(source)) {
              if (isServerOnly(specifier.path))
                refused.push(
                  `components/${key} imports ${specifier.path}, which only runs on the server. A 'use client' component cannot use it.`,
                )
              const refusal = serverImportRefusal(dir, args.path, specifier.path)
              if (refusal) refused.push(`components/${key} ${refusal}`)
            }
            const pragma = /@jsxImportSource\s/.test(source) ? '' : '/** @jsxImportSource react */ '
            return { contents: `${pragma}${source}`, loader: key.endsWith('x') ? 'tsx' : 'ts' }
          })
          build.onResolve({ filter: /^\.\.?\// }, (args) => {
            const refusal = serverImportRefusal(dir, args.importer, args.path)
            if (!refusal) return undefined
            refused.push(`components/${keyOf(args.importer)} ${refusal}`)
            return { path: args.path, external: true }
          })
          build.onResolve({ filter: SERVER_ONLY }, (args) => {
            if (BROWSER_ENTRIES.has(args.path)) return undefined
            const from = keyOf(args.importer)
            refused.push(
              `components/${from} imports ${args.path}, which only runs on the server. A 'use client' component cannot use it.`,
            )
            return { path: args.path, external: true }
          })
        },
      },
    ],
  })
  if (refused.length > 0) throw new Error([...new Set(refused)].join('\n'))
  if (!result.success)
    throw new Error(
      result.logs
        .map((log) => {
          const at = log.position?.file ? `${log.position.file}:${log.position.line}: ` : ''
          return `${at}${log.message ?? log}`.replaceAll(`${dir}${sep}`, 'components/')
        })
        .join('\n'),
    )

  const urlOf = (path: string) =>
    `${ISLANDS_PATH}/${hash}/${relative(out, path).split(sep).map(encodeURIComponent).join('/')}`
  const manifest: IslandManifest = { modules: {} }
  for (const output of result.outputs) {
    if (output.kind !== 'entry-point') continue
    const built = toKey(relative(out, output.path)).replace(/-[a-z0-9]+\.js$/, '')
    if (built === `${ISLANDS_DIR}/react-mount`) {
      manifest.react = urlOf(output.path)
      continue
    }
    const source = entries.map(keyOf).find((key) => key.replace(/\.[jt]sx?$/, '') === built)
    if (source) manifest.modules[moduleId(source, client)] = urlOf(output.path)
  }
  return manifest
}

/** An address's parts as the folders and file they name, or undefined where one names no single place. */
export function decodedParts(address: string): string[] | undefined {
  try {
    const parts = address.split('/').map(decodeURIComponent)
    return parts.every(isPathPart) ? parts : undefined
  } catch {
    return undefined
  }
}

/** Where a generation's built file lives on disk, or undefined for a path outside it. */
export function builtIslandFile(cacheDir: string, hash: string, path: string): string | undefined {
  if (!/^[0-9a-f]{16}$/.test(hash)) return undefined
  if (!path || path.split('/').some((part) => part === '' || part === '.' || part === '..'))
    return undefined
  const file = join(cacheDir, hash, ISLANDS_DIR, 'out', ...path.split('/'))
  return existsSync(file) ? file : undefined
}

/** A site's Vite manifest, made over into Crombolo's, with files served from `/crombolo/islands/vite/`. */
export function viteIslandManifest(siteDir: string, manifestPath: string): IslandManifest {
  const file = resolve(siteDir, manifestPath)
  const vite = JSON.parse(readFileSync(file, 'utf8')) as Record<
    string,
    { file: string; src?: string; isEntry?: boolean }
  >
  const manifest: IslandManifest = { modules: {} }
  for (const [key, entry] of Object.entries(vite)) {
    const source = (entry.src ?? key).replace(/^\.\//, '')
    const url = `${ISLANDS_PATH}/vite/${entry.file}`
    if (/islands-react\.[jt]sx?$/.test(source)) manifest.react = url
    else if (source.startsWith('components/client/'))
      manifest.modules[source.slice('components/'.length).replace(/\.[jt]sx?$/, '')] = url
    else if (source.startsWith('components/'))
      manifest.modules[source.slice('components/'.length)] = url
  }
  return manifest
}

/** Where a Vite build's files are: the manifest's own folder, less Vite's `.vite/`. */
export function viteOutDir(siteDir: string, manifestPath: string): string {
  const folder = dirname(resolve(siteDir, manifestPath))
  return folder.endsWith(`${sep}.vite`) ? dirname(folder) : folder
}

/** A Vite dev server's modules, for development, by source path. */
export function devServerIslandManifest(devServer: string, componentsDir: string): IslandManifest {
  const base = devServer.replace(/\/+$/, '')
  const manifest: IslandManifest = { react: `${base}/@id/${BROWSER_ENTRY}`, modules: {} }
  const walk = (current: string) => {
    if (!existsSync(current)) return
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, entry.name)
      if (entry.isDirectory()) walk(path)
      else if (/\.[jt]sx?$/.test(entry.name)) {
        const key = toKey(relative(componentsDir, path))
        const url = `${base}/components/${key.split('/').map(encodeURIComponent).join('/')}`
        manifest.modules[key] = url
        if (key.startsWith('client/')) manifest.modules[key.replace(/\.[jt]sx?$/, '')] = url
      }
    }
  }
  walk(componentsDir)
  return manifest
}
