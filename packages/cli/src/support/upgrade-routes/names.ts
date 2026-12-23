/** What a moved route's file and its export are called (story 768). */
import { posix } from 'node:path'

const RESERVED =
  /^(?:break|case|catch|class|const|continue|debugger|default|delete|do|else|enum|export|extends|false|finally|for|function|if|import|in|instanceof|new|null|return|super|switch|this|throw|true|try|typeof|var|void|while|with|yield|let|static|await|async|route|dispose|arguments|eval|implements|interface|package|private|protected|public)$/

const plain = (text: string) => text.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '')
const isWord = (segment: string) => segment !== '' && !/[:*(){}\\]/.test(segment)

const camel = (text: string) =>
  text.replace(/[^A-Za-z0-9]+(.)?/g, (_all, next: string | undefined) => (next ?? '').toUpperCase())

/** The file a route written in the config goes to: `/api/records/:id` is `records.ts`. */
export function fileForRoute(path: string): string {
  const words = path.split('/').filter(isWord).map(plain).filter(Boolean)
  if (words[0] === 'api' && words.length > 1) words.shift()
  return `${words.join('/') || 'site'}.ts`
}

/** What such a route is exported as: `/api/records/:id` is `recordsById`. */
export function exportForRoute(path: string, taken: ReadonlySet<string>): string {
  const segments = path.split('/').filter(Boolean)
  const last = segments.findLastIndex(isWord)
  const params = segments
    .slice(last + 1)
    .flatMap((segment) => /:([A-Za-z_][A-Za-z0-9_]*)/.exec(segment)?.[1] ?? [])
    .map((name) => `By${name[0]?.toUpperCase()}${name.slice(1)}`)
  const word = camel(plain(segments[last] ?? 'site')) || 'site'
  const base = `${word[0]?.toLowerCase()}${word.slice(1)}${params.join('')}`
  return freeName(/^\d/.test(base) ? `route${base}` : base, taken)
}

export function freeName(base: string, taken: ReadonlySet<string>): string {
  const free = (name: string) => !taken.has(name) && !RESERVED.test(name)
  if (free(base)) return base
  for (let n = 1; ; n++) {
    const name = `${base}Route${n === 1 ? '' : n}`
    if (free(name)) return name
  }
}

const without = (file: string, ...folders: string[]) =>
  folders.reduce(
    (path, folder) => (path.startsWith(folder) ? path.slice(folder.length) : path),
    file,
  )

/** Where a file that makes routes goes, under `components/routes/`. */
export function routesPlace(file: string): string {
  const inside = without(file, 'src/', 'routes/')
  const ending = posix.extname(inside)
  return (
    inside
      .slice(0, inside.length - ending.length)
      .split('/')
      .map((part) => plain(part) || 'site')
      .join('/') + ending
  )
}

/** Where a file that only routes use goes, under `components/shared/`. */
export const sharedPlace = (file: string): string => without(file, 'src/', 'shared/')
