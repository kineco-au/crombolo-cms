/**
 * A language deleted with all it holds (story 839), once an administrator has been told what goes:
 * from the back office and, for the command line, the remote protocol. docs/data-model.md,
 * "Deleting a language".
 */
import { existsSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import type { Principal } from '@crombolo/api-management/domain'
import {
  type AuditEntryInput,
  type Db,
  type LanguageDeleted,
  type LanguageDeletion,
  LanguageRepository,
  Locks,
  languageHeldWords,
  languageUseWords,
  publishedChanged,
  sameIso,
} from '@crombolo/data'
import { DefinitionWriteError, loadSchemaDirectory } from '@crombolo/schema'
import { recordAudit } from './adapters/audit.ts'
import { recordEdit } from './adapters/change-recording.ts'
import { createSchemaFileWriter, savedWhole, schemaFiles } from './adapters/schema-files.ts'
import { writeLanguagesFile } from './adapters/workspace-languages.ts'
import { writeFileAtomic } from './atomic-write.ts'
import type { CromboloConfig } from './config.ts'
import { DOMAINS_TS_FILE } from './domains.ts'
import { ADMINISTRATORS_ONLY, DEFAULT, FALLEN_BACK_TO } from './language-refusals.ts'
import { domainsWithout, groupsWithout } from './languages-in-files.ts'
import { mediaHands } from './main-files.ts'
import type { MediaFileStore } from './media-files.ts'
import { type Gate, read, routeTable, write } from './route-table.ts'
import { type FileWrite, filesInTheWay } from './scheduled-in-main.ts'

/** What a site offers this to the command line under. */
export const LANGUAGE_DELETION = 'language-deletion'

const LANGUAGES_FILE = 'schema/languages.ts'

/** `seen`: what `LanguageRepository.deletion` answered, where whoever asks was shown it. */
export type DeleteLanguage = (
  isoCode: string,
  how: { by?: string; seen?: string },
) => Promise<LanguageDeleted>

type FileEdit = FileWrite & { file: string; after: string }

/** The user groups and hostnames that name a language in the site's files, written without it. */
function namedInFiles(config: CromboloConfig, isoCode: string): FileEdit[] {
  if (!config.schemaWritable || !existsSync(config.schemaDir)) return []
  const { schemaDir, componentsDir } = config
  const groups = groupsWithout(loadSchemaDirectory(schemaDir, { componentsDir }), schemaDir, [
    isoCode,
  ]).map((edit) => ({
    ...edit,
    path: `schema/${relative(schemaDir, edit.file).split(sep).join('/')}`,
  }))
  const domains = domainsWithout(config, [isoCode])
  return domains ? [...groups, { ...domains, path: DOMAINS_TS_FILE }] : groups
}

/** Deletes a language from Main and from the site's files, each file recorded as `by`'s change. */
export function languageDeleter(options: {
  db: Db
  config: CromboloConfig
  media?: MediaFileStore
  /** What this server keeps of its content goes. */
  changed(): void
}): DeleteLanguage {
  const { db, config } = options
  const repo = new LanguageRepository(db)
  const site = schemaFiles(config)
  const files = createSchemaFileWriter(db, site)
  const at = join(config.schemaDir, 'languages.ts')
  const languages = async () =>
    (await repo.all()).map(({ cultureName: name, ...language }) => ({ ...language, name }))
  const text = async () =>
    existsSync(at) ? readFileSync(at, 'utf8') : writeLanguagesFile(await languages())

  return (isoCode, { by, seen }) =>
    db.locks.withLock(Locks.Schema, async () => {
      await files.assertNotHeld()
      const all = await languages()
      if (!all.some((l) => sameIso(l.isoCode, isoCode))) return 'not-found'
      let named: FileEdit[]
      try {
        named = namedInFiles(config, isoCode)
      } catch (error) {
        if (error instanceof DefinitionWriteError) return { refused: error.message }
        throw error
      }
      const now = existsSync(at) ? readFileSync(at, 'utf8') : null
      const kept = all.filter((l) => !sameIso(l.isoCode, isoCode))
      await filesInTheWay(db, [
        { path: LANGUAGES_FILE, before: now, after: writeLanguagesFile(kept, now ?? undefined) },
        ...named,
      ])
      const before = await text()
      const media: string[] = []
      // Every lock it takes, in their order, before its transaction.
      const saved = await db.locks.withLock(Locks.MediaTree, () =>
        db.locks.withLock(Locks.ContentTree, () =>
          savedWhole(
            db,
            site,
            async (tx, on) => {
              media.length = 0
              const value = await new LanguageRepository(tx).delete(isoCode, {
                files: { remove: async (src) => void media.push(src) },
                seen,
              })
              if (value === 'deleted' && on) {
                for (const { path, after } of named)
                  if (path !== DOMAINS_TS_FILE)
                    writeFileAtomic(join(on.schemaDir, path.slice('schema/'.length)), after)
                await createSchemaFileWriter(tx, on).writeLanguages()
              }
              return { ok: true as const, value }
            },
            {
              also: () => ({
                media,
                files: named.flatMap(({ path, before, after }) =>
                  path === DOMAINS_TS_FILE ? [{ key: path, before, after }] : [],
                ),
              }),
              hands: mediaHands(options.media),
            },
          ),
        ),
      )
      if (!saved.ok) return { refused: saved.reason }
      const result = saved.value
      if (result !== 'deleted') return result
      options.changed()
      for (const edit of named) await recordEdit(db, by, edit.path, edit.before, edit.after)
      await recordEdit(db, by, LANGUAGES_FILE, before, await text())
      return result
    })
}

/** Whether the site's files name a language: one that may not write them has it back at a deploy. */
export function languageInFiles(config: CromboloConfig, isoCode: string): boolean {
  if (!existsSync(config.schemaDir)) return false
  const { set } = loadSchemaDirectory(config.schemaDir, { componentsDir: config.componentsDir })
  return set.languages.some((l) => sameIso(l.iso, isoCode))
}

const NO_STORE = { 'cache-control': 'no-store' }

const refuse = (status: number, code: string, title: string, more: object = {}) =>
  Response.json({ title, code, status, ...more }, { status, headers: NO_STORE })

export interface LanguageDeletionHost {
  /** Answers below `languages`: `<iso>/deletion`, and `DELETE <iso>?seen=`. */
  handle(request: Request, rest: string, principal: Principal): Promise<Response>
}

interface Call {
  request: Request
  principal: Principal
}

/** What deleting one takes, as the back office and the command line read it. */
const shown = ({ language, use, seen, heldBy }: LanguageDeletion) => ({
  isoCode: language.isoCode,
  name: language.cultureName,
  inUse: languageUseWords(language.cultureName, use) !== undefined,
  use,
  seen,
  heldBy,
})

export function createLanguageDeletion(options: {
  db: Db
  nodeId: string
  remove: DeleteLanguage
  /** Whether the site's files, where it may not write them, still have the language. */
  inFiles(isoCode: string): boolean
  gate?: Gate
  /** Whether a workflow holds this change of Main's files; what it answers says so. */
  covered(
    request: Request,
    principal: Principal,
    path: string,
  ): Promise<Response | { after(): Promise<void> } | undefined>
  clientAddress(request: Request): Partial<Pick<AuditEntryInput, 'ipAddress' | 'forwardedFor'>>
}): LanguageDeletionHost {
  const { db } = options
  const repo = new LanguageRepository(db)
  const gone = () => refuse(404, 'not-found', 'The language could not be found')

  const routes = routeTable<Call>([
    read(':iso/deletion', async (_call, { iso }) => {
      const found = await repo.deletion(iso ?? '')
      if (!found) return gone()
      if (found.language.isDefault) return refuse(400, 'default', DEFAULT)
      if ((await repo.all()).some((l) => sameIso(l.fallbackIsoCode, found.language.isoCode)))
        return refuse(400, 'fallback', FALLEN_BACK_TO)
      return Response.json(shown(found), { headers: NO_STORE })
    }),
    write('DELETE', ':iso', 'content', async ({ request, principal }, { iso }) => {
      const was = await repo.deletion(iso ?? '')
      if (!was) return gone()
      const { cultureName: name, isoCode } = was.language
      const seen = new URL(request.url).searchParams.get('seen') ?? undefined
      const cover = await options.covered(request, principal, LANGUAGES_FILE)
      if (cover instanceof Response) return cover
      const result = await options.remove(isoCode, { by: principal.id, seen })
      if (result === 'not-found') return gone()
      if (result === 'default') return refuse(400, 'default', DEFAULT)
      if (result === 'in-use') return refuse(400, 'fallback', FALLEN_BACK_TO)
      if (result !== 'deleted') {
        if ('refused' in result) return refuse(409, 'refused', result.refused)
        if ('heldBy' in result)
          return refuse(409, 'held', languageHeldWords(name, result.heldBy), {
            heldBy: result.heldBy,
          })
        return refuse(409, 'changed', `What is in ${name} has changed.`, {
          deletion: shown(result.changed),
        })
      }
      await cover?.after()
      await recordAudit(db, {
        category: 'settings',
        action: 'Delete',
        source: 'request',
        userKey: principal.id,
        userName: principal.name,
        entityType: 'Language',
        entityKey: isoCode,
        entityName: name,
        detail: deletedWith(was),
        ...options.clientAddress(request),
      })
      await publishedChanged(db, options.nodeId)
      return Response.json({ inFiles: options.inFiles(isoCode) }, { headers: NO_STORE })
    }),
  ])

  return {
    async handle(request, rest, principal) {
      if (!principal.isAdmin) return refuse(403, 'forbidden', ADMINISTRATORS_ONLY)
      return (
        (await routes.handle(request, rest, { request, principal }, options.gate)) ??
        refuse(404, 'not-found', 'Nothing here')
      )
    },
  }
}

const deletedWith = ({ language, use }: LanguageDeletion): string | null => {
  const words = languageUseWords(language.cultureName, use)
  return words ? `Deleted for good. ${words}` : null
}
