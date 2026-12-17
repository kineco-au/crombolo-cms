/**
 * Story 529: each open workspace's copies converted with the site. A workspace's rows hold
 * every shared definition and template as it opened and as it has them, so its two sites
 * are rebuilt from them in temporary folders, each converted as the site is, and its rows
 * written from the two: the text at open from the first, its own from the second. A merge
 * after compares the converted site as the workspace opened it with the converted site
 * now, and finds only the workspace's own changes.
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { isOldLayoutKey, MEMBER_TYPES_NOW } from '@crombolo/core'
import { type Db, fileHash, WorkspaceFileRepository, WorkspaceRepository } from '@crombolo/data'
import {
  applyConversion,
  ConversionError,
  type PageOnTemplate,
  planConversion,
  planSettings,
} from './upgrade-definitions.ts'
import { applyLayout, planLayout } from './upgrade-layout.ts'

/** The folders a conversion rewrites; a workspace's other rows are left as they are. */
const CONVERTED = ['schema/', 'components/']
const converted = (path: string) => CONVERTED.some((prefix) => path.startsWith(prefix))

/** From the least to the most a change to definitions asks of a merge. */
const CLASSES = ['none', 'additive', 'data-requiring', 'breaking']

interface Row {
  path: string
  base: string | null
  now: string | null
  class: string | null
}

/** One open workspace's rows as the conversion leaves them. */
export interface WorkspaceConversion {
  id: number
  name: string
  /** Every row under `schema/` and `components/`, replacing those it held. */
  rows: Row[]
  /** How many of them the workspace changed: its own work, carried over. */
  changed: number
}

/** A workspace that could not be converted, and why. */
export interface WorkspaceRefusal {
  id: number
  name: string
  problem: string
}

export interface WorkspacesPlan {
  /** Every open workspace, by name, whether or not it needed converting. */
  open: Array<{ id: number; name: string }>
  conversions: WorkspaceConversion[]
  refused: WorkspaceRefusal[]
}

/** The open workspaces; none on a database from before workspaces. */
export async function openWorkspaces(db: Db): Promise<Array<{ id: number; name: string }>> {
  const tables = await db.query<{ name: string }>(db.dialect.tableNames)
  if (!tables.some((t) => t.name === 'workspace_file')) return []
  const rows = await db.q
    .selectFrom('workspace')
    .select(['id', 'name'])
    .where('state', '=', 'open')
    .orderBy('name')
    .execute()
  return rows.map((row) => ({ id: Number(row.id), name: String(row.name) }))
}

/** Each workspace's rows under the converted folders, with their texts. */
async function rowsOf(db: Db, ids: number[]): Promise<Map<number, Row[]>> {
  const out = new Map<number, Row[]>()
  if (ids.length === 0) return out
  const rows = (
    await db.q
      .selectFrom('workspace_file')
      .select(['workspace_id', 'path', 'base_hash', 'hash', 'class'])
      .where('workspace_id', 'in', ids)
      .execute()
  ).filter((row) => converted(String(row.path)))
  const hashes = [
    ...new Set(rows.flatMap((r) => [r.base_hash, r.hash]).filter((h): h is string => !!h)),
  ]
  const texts = new Map<string, string>()
  for (let n = 0; n < hashes.length; n += 500)
    for (const row of await db.q
      .selectFrom('file_blob')
      .select(['hash', 'text'])
      .where('hash', 'in', hashes.slice(n, n + 500))
      .execute())
      texts.set(String(row.hash), String(row.text))
  const textOf = (hash: string | null) => (hash ? (texts.get(hash) ?? null) : null)
  for (const row of rows) {
    const id = Number(row.workspace_id)
    out.set(id, [
      ...(out.get(id) ?? []),
      {
        path: String(row.path),
        base: textOf(row.base_hash),
        now: textOf(row.hash),
        class: (row.class as string | null) ?? null,
      },
    ])
  }
  return out
}

function filesIn(root: string, dir = root, out = new Map<string, string>()): Map<string, string> {
  if (!existsSync(dir)) return out
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) filesIn(root, path, out)
    else out.set(relative(root, path).split(sep).join('/'), readFileSync(path, 'utf8'))
  }
  return out
}

/**
 * A site of these files, written in a folder of its own and converted as the site is:
 * TOML to TypeScript, the layout before 0.94 to this one, then its data types' settings.
 * Its files after, by key.
 */
function convertedSite(
  scratch: string,
  files: ReadonlyMap<string, string>,
  pages: { read: boolean; templates: ReadonlyArray<PageOnTemplate> },
): Map<string, string> {
  const dir = mkdtempSync(join(scratch, 'site-'))
  for (const [key, text] of files) {
    const file = join(dir, ...key.split('/'))
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, text)
  }
  const dirs = {
    siteDir: dir,
    schemaDir: join(dir, 'schema'),
    componentsDir: join(dir, 'components'),
  }
  mkdirSync(dirs.schemaDir, { recursive: true })
  mkdirSync(dirs.componentsDir, { recursive: true })
  applyConversion(planConversion(dirs, pages, false))
  applyLayout(planLayout(dirs))
  applyConversion(planSettings(dirs, false))
  return new Map([...filesIn(dir)].filter(([key]) => converted(key)))
}

/** The most a workspace's own changes asked of a merge, which its converted rows keep. */
function severest(rows: readonly Row[]): string {
  return rows.reduce(
    (worst, row) =>
      row.base !== row.now && CLASSES.indexOf(row.class ?? 'additive') > CLASSES.indexOf(worst)
        ? (row.class ?? 'additive')
        : worst,
    'none',
  )
}

/** One workspace converted, or the problem that stops it. */
function convertWorkspace(
  scratch: string,
  rows: readonly Row[],
  pages: { read: boolean; templates: ReadonlyArray<PageOnTemplate> },
): { rows: Row[]; changed: number } | { problem: string } {
  const side = (pick: (row: Row) => string | null) =>
    new Map(rows.flatMap((row) => (pick(row) === null ? [] : [[row.path, pick(row) as string]])))
  let atOpen: Map<string, string>
  let own: Map<string, string>
  try {
    atOpen = convertedSite(
      scratch,
      side((r) => r.base),
      pages,
    )
  } catch (error) {
    if (!(error instanceof ConversionError)) throw error
    return { problem: `as it was opened, ${error.message}` }
  }
  try {
    own = convertedSite(
      scratch,
      side((r) => r.now),
      pages,
    )
  } catch (error) {
    if (!(error instanceof ConversionError)) throw error
    return { problem: `as it has its files, ${error.message}` }
  }
  const worst = severest(rows)
  const out: Row[] = []
  let changed = 0
  for (const path of [...new Set([...atOpen.keys(), ...own.keys()])].sort()) {
    const base = atOpen.get(path) ?? null
    const now = own.get(path) ?? null
    // Story 540: member types are the site's settings, which no workspace keeps.
    if (path.startsWith(`${MEMBER_TYPES_NOW}/`)) {
      if (base !== now)
        return {
          problem: `it changed ${path}, and member types are the site's settings now, kept in no workspace`,
        }
      continue
    }
    if (base !== now) changed++
    out.push({ path, base, now, class: base === now ? null : worst })
  }
  return { rows: out, changed }
}

/** Whether a conversion left every text as it was. */
function sameTexts(before: readonly Row[], after: readonly Row[]): boolean {
  const was = new Map(before.map((row) => [row.path, row]))
  return after.every((row) => {
    const own = was.get(row.path)
    return own !== undefined && own.base === row.base && own.now === row.now
  })
}

/**
 * What converting each open workspace would write, planned with nothing written. `which`
 * picks the workspaces to convert; the others are left as they are.
 */
export async function planWorkspaces(
  db: Db,
  options: {
    siteDir: string
    pages: { read: boolean; templates: ReadonlyArray<PageOnTemplate> }
    which: 'all' | 'left behind'
  },
): Promise<WorkspacesPlan> {
  const open = await openWorkspaces(db)
  const rows = await rowsOf(
    db,
    open.map((w) => w.id),
  )
  const plan: WorkspacesPlan = { open, conversions: [], refused: [] }
  const scratch = join(options.siteDir, '.crombolo', `upgrade-${crypto.randomUUID().slice(0, 8)}`)
  mkdirSync(scratch, { recursive: true })
  try {
    for (const workspace of open) {
      const own = rows.get(workspace.id) ?? []
      const optional = options.which === 'left behind' && !own.some((r) => isOldLayoutKey(r.path))
      const done = convertWorkspace(scratch, own, options.pages)
      if (optional && ('problem' in done || sameTexts(own, done.rows))) continue
      if ('problem' in done) plan.refused.push({ ...workspace, problem: done.problem })
      else plan.conversions.push({ ...workspace, ...done })
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
  return plan
}

/**
 * Writes the plan: each converted workspace's rows under the converted folders replaced,
 * and each workspace named in `discard` discarded. Run inside the site's transaction.
 */
export async function applyWorkspaces(
  db: Db,
  plan: WorkspacesPlan,
  discard: ReadonlyArray<{ id: number }>,
): Promise<void> {
  const put = async (text: string | null) => {
    if (text === null) return null
    const hash = fileHash(text)
    const found = await db.q
      .selectFrom('file_blob')
      .select('hash')
      .where('hash', '=', hash)
      .execute()
    if (found.length === 0)
      await db.q
        .insertInto('file_blob')
        .values({ hash, text, size: Buffer.byteLength(text) })
        .execute()
    return hash
  }
  const gone = new Set(discard.map((w) => w.id))
  for (const id of gone) await new WorkspaceRepository(db).discard(id, null)
  for (const workspace of plan.conversions) {
    if (gone.has(workspace.id)) continue
    for (const prefix of CONVERTED)
      await db.q
        .deleteFrom('workspace_file')
        .where('workspace_id', '=', workspace.id)
        .where('path', 'like', `${prefix}%`)
        .execute()
    for (const row of workspace.rows)
      await db.q
        .insertInto('workspace_file')
        .values({
          workspace_id: workspace.id,
          path: row.path,
          base_hash: await put(row.base),
          hash: await put(row.now),
          class: row.class,
        })
        .execute()
  }
  await new WorkspaceFileRepository(db).collect()
}
