/**
 * How a server takes up the definitions that another of its release published, with no restart
 * (story 1066): it reads by their version from then on, and brings its own files to them where
 * its disk isn't the other's. The definitions are the database's; nothing is imported from the
 * disk. docs/schema-as-code.md, "Raised by a server".
 */
import { existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { SITE_SETTINGS_FILE } from '@crombolo/core'
import {
  copyOfState,
  currentSchemaState,
  type Db,
  fileHash,
  followRaised,
  isListedSiteFile,
  Locks,
  type NodeSchemaState,
  SERVER_BEHIND,
  SiteFileRepository,
  WriteRejectedError,
} from '@crombolo/data'
import { hashSchemaSet, loadSchemaDirectory } from '@crombolo/schema'
import { writeFileAtomic } from './atomic-write.ts'
import { type CromboloConfig, VERSION } from './config.ts'
import {
  componentDefinitionFiles,
  isDefinitionKey,
  openDefinitionTree,
  SCHEMA_PREFIX,
} from './definition-tree.ts'
import { logger } from './logging.ts'
import { settingsAt } from './mains-version.ts'
import { schemaFilesIn, schemaPathOf } from './schema-transfer.ts'
import { stillBehind } from './still-behind.ts'

const log = logger('schema')
const withinSchema = (path: string) => path.slice(SCHEMA_PREFIX.length)

type Place = Pick<CromboloConfig, 'nodeId' | 'schemaDir'>
const heldBack = new Map<string, string>()
const placeOf = ({ nodeId, schemaDir }: Place) => `${nodeId}\0${schemaDir}`
/** The server each place is now, as one started again in this process is another. */
const serving = new Map<string, symbol>()

/** Forgets what an earlier server here was held back for. */
export function startedHere(config: Place): void {
  serving.set(placeOf(config), Symbol('server'))
  heldBack.delete(placeOf(config))
}

/**
 * Why this server's files aren't Main's definitions as they are, or undefined where they are.
 * While they aren't, none are written or read into the database from here.
 */
export const filesHeldBack = (config: Place): string | undefined => heldBack.get(placeOf(config))

/** Reads and writes none of this server's files until they are seen to be Main's again. */
export const holdFilesBack = (config: Place, why: string): void =>
  void heldBack.set(placeOf(config), why)

/** Whether this server may write the site's type files now. */
export const mayWriteDefinitions = (config: Place & Pick<CromboloConfig, 'schemaWritable'>) =>
  config.schemaWritable && filesHeldBack(config) === undefined

/** A change of types refused as this server's files aren't Main's: answered as any refused write. */
export class FilesHeldBackError extends WriteRejectedError {
  constructor(why: string, state: NodeSchemaState) {
    super(state, state)
    this.message = why
  }
}

/** How long a poll waits for the files, which a long import may hold the lock of. */
const FILES_WAIT_MS = 5_000

export interface SchemaFollower {
  /** Moves this server on over what others raised, reading with `reader`; its files follow at the next `settle`. */
  follow(reader: Db): Promise<void>
  /** The same, and brings the files. Answers whether it moved on since it was last asked. */
  settle(): Promise<boolean>
}

export function createSchemaFollower(options: {
  db: Db
  config: CromboloConfig
  nodeState: NodeSchemaState
  /** Whether it moved on as it started. */
  moved: boolean
  /** Whether this server keeps the site's files: one that only renders leaves them alone. */
  owns: boolean
}): SchemaFollower {
  const { db, config, nodeState, owns } = options
  const place = placeOf(config)
  const self = serving.get(place)
  let moved = false
  let bringing: Promise<void> | undefined

  const mark = () => {
    moved = true
    if (existsSync(config.schemaDir) && serving.get(place) === self)
      heldBack.set(place, SERVER_BEHIND)
  }
  if (options.moved) mark()

  const hold = (why: string) => {
    if (serving.get(place) !== self) return
    if (heldBack.get(place) !== why) log.warning('{why}', { why })
    heldBack.set(place, why)
  }

  const inStep = async (): Promise<boolean> => {
    if (!existsSync(config.schemaDir)) return true
    const { hash, version } = await currentSchemaState(db)
    const { set, problems } = loadSchemaDirectory(config.schemaDir, {
      componentsDir: config.componentsDir,
    })
    return problems.length === 0 && set.version === version && hashSchemaSet(set) === hash
  }

  const settingsRaised = (text: string): string => {
    const tree = openDefinitionTree(new Map([[SITE_SETTINGS_FILE, text]]), config)
    try {
      const { urls, environments } = tree.loaded.set
      const { version } = nodeState
      return settingsAt(config.schemaDir, text, { version, urls, environments })
    } finally {
      tree.close()
    }
  }
  const areMains = async (files: ReadonlyMap<string, string>): Promise<boolean> => {
    const tree = openDefinitionTree(files, config)
    try {
      return hashSchemaSet(tree.loaded.set) === (await currentSchemaState(db)).hash
    } finally {
      tree.close()
    }
  }

  /** The files Main has that this disk hasn't as they are, taken from the database's list. */
  const bring = async (): Promise<void> => {
    if (await inStep()) return void heldBack.delete(place)
    if (!owns || !config.schemaWritable)
      return hold(
        'The type files on this server are older than what the site has published, and it may not write them, so types can’t be changed from it. Deploy the site’s files to it.',
      )
    const list = new SiteFileRepository(db)
    const listed = await list.list()
    const read = (path: string) =>
      isDefinitionKey(path) &&
      (!path.startsWith(SCHEMA_PREFIX) || schemaPathOf(withinSchema(path)) === withinSchema(path))
    const wanted = new Map([...listed].filter(([path]) => read(path)))
    const texts = await list.texts([...wanted.values()])
    // The version a publish raised is in no change, so the list may still say the one before.
    const settings = texts.get(wanted.get(SITE_SETTINGS_FILE) ?? '')
    const raised = settings === undefined ? undefined : settingsRaised(settings)
    const textOf = (path: string) =>
      path === SITE_SETTINGS_FILE ? raised : texts.get(wanted.get(path) ?? '')
    const here = new Map([
      ...[...schemaFilesIn(config.schemaDir)].map(
        ([path, text]) => [`${SCHEMA_PREFIX}${path}`, text] as const,
      ),
      ...componentDefinitionFiles(config.componentsDir),
    ])
    const differ = [...new Set([...wanted.keys(), ...here.keys()])].filter((path) => {
      const text = here.get(path)
      if (text === undefined) return true
      if (!wanted.has(path)) return isListedSiteFile(path, text)
      return path === SITE_SETTINGS_FILE ? text !== raised : fileHash(text) !== wanted.get(path)
    })
    const held = await list.everHeld(
      differ.flatMap((path) => {
        const text = here.get(path)
        return text === undefined ? [] : [[path, fileHash(text)] as const]
      }),
    )
    const own = differ.filter((path) => here.has(path) && !held.has(path))
    if (own.length > 0)
      return hold(
        `Changed by hand on this server, so types can’t be changed from it: ${own.join(', ')}. Put back what the site has published there, or publish the change and deploy it.`,
      )
    const lost = differ.filter((path) => wanted.has(path) && textOf(path) === undefined)
    if (lost.length > 0)
      return hold(
        `The database no longer has the text of ${lost.join(', ')}, so types can’t be changed from this server. Deploy the site’s files to it.`,
      )
    const published = new Map([...wanted.keys()].map((path) => [path, textOf(path) as string]))
    // Not yet listed as they were published: looked at again at the next poll.
    if (!(await areMains(published))) return
    for (const path of differ) {
      const file = path.startsWith(SCHEMA_PREFIX)
        ? join(config.schemaDir, ...withinSchema(path).split('/'))
        : join(config.componentsDir, ...path.split('/').slice(1))
      const text = textOf(path)
      if (text === undefined) rmSync(file, { force: true })
      else writeFileAtomic(file, text)
    }
    heldBack.delete(place)
    if (differ.length > 0)
      log.info('Took up {count} type file(s) of version {version} from the database', {
        count: differ.length,
        version: nodeState.version,
      })
  }

  const follow = async (reader: Db) => {
    const was = copyOfState(nodeState)
    const next = copyOfState(nodeState)
    if (!(await followRaised(reader, next, VERSION))) return
    // It may have raised that version itself while it read.
    if (!stillBehind(was, nodeState, next)) return
    // Both at once, so that nothing finds the new version with the old files taken for its own.
    Object.assign(nodeState, next)
    mark()
  }

  return {
    follow,
    async settle() {
      await follow(db)
      if (heldBack.has(place)) {
        bringing ??= db.locks
          .withLock(Locks.Schema, bring)
          .catch((error: unknown) =>
            hold(
              `The site’s published type files could not be written on this server, so types can’t be changed from it: ${error instanceof Error ? error.message : String(error)}`,
            ),
          )
          .finally(() => {
            bringing = undefined
          })
        await Promise.race([bringing, Bun.sleep(FILES_WAIT_MS)])
      }
      const was = moved
      moved = false
      return was
    },
  }
}
