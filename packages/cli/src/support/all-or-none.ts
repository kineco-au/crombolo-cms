/** Writes a site's files, every one or, where one cannot be written, none. */
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'

/** Writes and removes files by their path from `site`; one that fails puts the rest back and is thrown. */
export function writeAllOrNone(
  site: string,
  writes: ReadonlyMap<string, string>,
  removes: readonly string[],
): void {
  const was = new Map<string, Buffer | undefined>()
  const folders: string[] = []
  const remember = (file: string) => {
    const path = join(site, file)
    if (!was.has(file)) was.set(file, existsSync(path) ? readFileSync(path) : undefined)
  }
  try {
    for (const [file, text] of writes) {
      remember(file)
      const made = mkdirSync(dirname(join(site, file)), { recursive: true })
      if (made) folders.push(made)
      writeFileSync(join(site, file), text)
    }
    for (const file of removes) {
      remember(file)
      rmSync(join(site, file))
    }
  } catch (error) {
    for (const [file, bytes] of was)
      if (bytes === undefined) rmSync(join(site, file), { force: true })
      else writeFileSync(join(site, file), bytes)
    for (const folder of folders.reverse()) removeEmptyFolder(folder)
    throw error
  }
}

/** Takes a folder away where it, and each in it, holds no file but a `.gitkeep`. */
export function removeEmptyFolder(dir: string): void {
  if (!existsSync(dir)) return
  for (const entry of readdirSync(dir, { withFileTypes: true }))
    if (entry.isDirectory()) removeEmptyFolder(join(dir, entry.name))
  const left = readdirSync(dir)
  if (left.some((name) => name !== '.gitkeep' && name !== '.DS_Store')) return
  for (const name of left) rmSync(join(dir, name))
  rmdirSync(dir)
}
