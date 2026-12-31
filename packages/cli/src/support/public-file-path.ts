import { basename, relative, resolve, sep } from 'node:path'

/** The path a file is put at: the one given, its own in the site's `public/`, or its name. Pure. */
export function publicPathOf(file: string, given: string | undefined, siteDir: string): string {
  if (given !== undefined) return given.replace(/^\/+/, '').replace(/^public\//, '')
  const inside = relative(resolve(siteDir, 'public'), resolve(siteDir, file)).split(sep)
  return inside[0] === '..' || inside[0] === '' || /^[A-Za-z]:$/.test(inside[0] ?? '')
    ? basename(file)
    : inside.join('/')
}

/** The path a file of the site's code is put at: the one given, its own from the site's folder, or its name. Pure. */
export function codePathOf(file: string, given: string | undefined, siteDir: string): string {
  if (given !== undefined) return given.replace(/^(\.?\/)+/, '')
  const inside = relative(siteDir, resolve(siteDir, file)).split(sep)
  return inside[0] === '..' || /^[A-Za-z]:$/.test(inside[0] ?? '')
    ? basename(file)
    : inside.join('/')
}
