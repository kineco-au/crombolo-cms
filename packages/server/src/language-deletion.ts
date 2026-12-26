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
import { DefinitionWriteError, loadSchemaDirectory, setupText } from '@crombolo/schema'
import { recordAudit } from './adapters/audit.ts'
import { recordEdit } from './adapters/change-recording.ts'
import { createSchemaFileWriter, schemaFiles } from './adapters/schema-files.ts'
import { writeLanguagesFile } from './adapters/workspace-languages.ts'
import { writeFileAtomic } from './atomic-write.ts'
import type { CromboloConfig } from './config.ts'
import { DOMAINS_TS_FILE, domainsFilePath, readDomainsFile } from './domains.ts'
import { logger } from './logging.ts'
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
  const { schemaDir } = config
  const edits: FileEdit[] = []
  const loaded = loadSchemaDirectory(schemaDir, { componentsDir: config.componentsDir })
  for (const group of loaded.set.userGroups ?? []) {
    const file = loaded.files.get(`user-group:${group.alias}`)
    if (!file || group.languages === 'all') continue
    const languages = group.languages.filter((iso) => !sameIso(iso, isoCode))
    if (languages.length === group.languages.length) continue
    const before = readFileSync(file, 'utf8')
    edits.push({
      file,
      path: `schema/${relative(schemaDir, file).split(sep).join('/')}`,
      before,
      after: setupText(
        file,
        before,
        { kind: 'userGroup', group: { ...group, languages } },
        { schemaDir },
      ),
    })
  }
  const domains = readDomainsFile(config.siteDir)?.declarations ?? []
  const kept = domains
    .filter((d) => !sameIso(d.culture, isoCode))
    .map((d) => (sameIso(d.defaultCulture, isoCode) ? { ...d, defaultCulture: undefined } : d))
    .filter((d) => d.host || d.defaultCulture)
  if (JSON.stringify(kept) !== JSON.stringify(domains)) {
    const file = domainsFilePath(config.siteDir)
    const before = readFileSync(file, 'utf8')
    edits.push({
      file,
      path: DOMAINS_TS_FILE,
      before,
      after: setupText(file, before, { kind: 'domains', domains: kept }, { schemaDir }),
    })
  }
  return edits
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
  const files = createSchemaFileWriter(db, schemaFiles(config))
  const at = join(config.schemaDir, 'languages.ts')
  const languages = async () =>
    (await repo.all()).map(({ cultureName: name, ...language }) => ({ ...language, name }))
  const text = async () =>
    existsSync(at) ? readFileSync(at, 'utf8') : writeLanguagesFile(await languages())

  return (isoCode, { by, seen }) =>
    db.locks.withLock(Locks.Schema, async () => {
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
      const result = await repo.delete(isoCode, {
        files: options.media,
        seen,
        left: (src, error) =>
          logger('languages').error('Could not remove the file {src}: {error}', {
            src,
            error: String(error),
          }),
      })
      if (result !== 'deleted') return result
      options.changed()
      // Those that import the language first, so each file reads at every step.
      for (const edit of named) writeFileAtomic(edit.file, edit.after)
      await files.writeLanguages()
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

const DEFAULT = 'The default language cannot be deleted'
const FALLEN_BACK_TO = 'Another language falls back to this one'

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
      if (!principal.isAdmin)
        return refuse(
          403,
          'forbidden',
          'Only an administrator may delete a language with what it holds.',
        )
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
