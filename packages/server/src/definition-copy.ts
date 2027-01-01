/**
 * A site's definitions, components and content files copied to a folder of their own, for a change
 * to be made there and seen whole before any of the site's own files is touched (story 1097).
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { type FileChange, type FilesDirs, fileAt, keyedRoots, saidOfFile } from './main-files.ts'

export interface FilesChanged {
  files: FileChange[]
  /** Folders made, and folders gone, by key: those with nothing in them have no file to say it. */
  made: string[]
  gone: string[]
}

export interface DefinitionCopy {
  dirs: { schemaDir: string; componentsDir: string }
  /** What was changed in the copy since it was made. */
  changed(): FilesChanged
  /** Whether the site's own files are no longer what was copied. */
  overtaken(): boolean
  close(): void
}

interface Found {
  files: Map<string, Buffer>
  folders: Set<string>
}

function found(dirs: FilesDirs): Found {
  const files = new Map<string, Buffer>()
  const folders = new Set<string>()
  const walk = (at: string, key: string) => {
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue
      const [path, own] = [join(at, entry.name), `${key}${entry.name}`]
      if (entry.isDirectory()) {
        folders.add(own)
        walk(path, `${own}/`)
      } else if (statSync(path, { throwIfNoEntry: false })?.isFile())
        files.set(own, readFileSync(path))
    }
  }
  for (const [prefix, dir] of keyedRoots(dirs)) if (existsSync(dir)) walk(dir, prefix)
  return { files, folders }
}

/** The folder all of them are in, so that each is as far from the others in the copy. */
function above(paths: readonly string[]): string {
  let at = dirname(paths[0] as string)
  while (!paths.every((path) => path.startsWith(at.endsWith(sep) ? at : `${at}${sep}`)))
    at = dirname(at)
  return at
}

export function copyDefinitions(given: FilesDirs): DefinitionCopy {
  const site = {
    schemaDir: resolve(given.schemaDir),
    componentsDir: resolve(given.componentsDir),
  }
  const base = above([site.schemaDir, site.componentsDir])
  const root = mkdtempSync(join(tmpdir(), 'crombolo-saving-'))
  const dirs = {
    schemaDir: join(root, relative(base, site.schemaDir)),
    componentsDir: join(root, relative(base, site.componentsDir)),
  }
  const close = () => rmSync(root, { recursive: true, force: true })
  try {
    const before = found(site)
    for (const [prefix, dir] of keyedRoots(site))
      if (existsSync(dir)) mkdirSync(fileAt(dirs, prefix), { recursive: true })
    for (const folder of before.folders) mkdirSync(fileAt(dirs, folder), { recursive: true })
    for (const [key, text] of before.files) writeFileSync(fileAt(dirs, key), text)
    return {
      dirs,
      changed() {
        const after = found(dirs)
        const keys = [...new Set([...before.files.keys(), ...after.files.keys()])].sort()
        return {
          files: keys.flatMap((key) => {
            const [was, now] = [before.files.get(key), after.files.get(key)]
            if (was && now ? was.equals(now) : was === now) return []
            return [{ key, before: saidOfFile(was), after: saidOfFile(now) }]
          }),
          made: [...after.folders].filter((key) => !before.folders.has(key)),
          gone: [...before.folders].filter((key) => !after.folders.has(key)),
        }
      },
      overtaken: () => !Bun.deepEquals(found(site), before),
      close,
    }
  } catch (error) {
    close()
    throw error
  }
}
