/** The names a publish's files are kept under until it has committed, and what is done with one that is found (story 1098). Pure. */

export interface PreparedName {
  /** The file it is to be. */
  name: string
  /** The publish it is of: eight characters of its database's id, then eight of its own. */
  id: string
  /** How many folders were made to hold it. */
  made: number
  /** What the file said before: the start of its hash, or `none` where there was no file. */
  before: string
  /** It is `new`, or stands for one that is to go. */
  as: 'new' | 'gone'
}

const PREPARED = /^\.(.+)\.([0-9a-f]{16})-(\d+)-([0-9a-f]{12}|none)\.(new|gone)$/

export const preparedName = ({ name, id, made, before, as }: PreparedName): string =>
  `.${name}.${id}-${made}-${before}.${as}`

export function readPreparedName(file: string): PreparedName | undefined {
  const [, name, id, made, before, as] = PREPARED.exec(file) ?? []
  return name && id && before
    ? { name, id, made: Number(made), before, as: as as PreparedName['as'] }
    : undefined
}

/** Whether a path a watcher was told of is one of them. */
export const isPreparedPath = (path: string): boolean =>
  PREPARED.test(path.split(/[\\/]/).at(-1) ?? '')

const DATABASE = 8

/** The id of one publish of a database. */
export const preparedId = (database: string | undefined, own: string): string =>
  `${hex(database)}${hex(own)}`
const hex = (id: string | undefined) =>
  (id ?? '')
    .replace(/[^0-9a-f]/gi, '')
    .toLowerCase()
    .slice(0, DATABASE)
    .padEnd(DATABASE, '0')

export const hashStart = (hash: string | undefined): string => hash?.slice(0, 12) ?? 'none'

export type NextForPrepared =
  /** A note names it, or it is another database's on the same folder. */
  | 'leave'
  /** Its publish was made, and finished by a server with a folder of its own. */
  | 'put'
  /** Its publish was never made, or the site has gone on since. */
  | 'remove'

/** What is done with a prepared file that is found, as hashes: what it says, what is there now, and what the site lists. */
export function nextForPrepared(
  file: Pick<PreparedName, 'id' | 'before' | 'as'> & { hash: string },
  here: {
    database: string | undefined
    noted: boolean
    now: string | undefined
    listed: string | undefined
    /** Whether the site keeps a list, and a file in this place is on it. */
    lists: boolean
  },
): NextForPrepared {
  if (here.noted || !file.id.startsWith(hex(here.database))) return 'leave'
  if (!here.lists || hashStart(here.now) !== file.before) return 'remove'
  const to = file.as === 'gone' ? undefined : file.hash
  return here.listed === to && here.now !== to ? 'put' : 'remove'
}
