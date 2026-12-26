/**
 * The languages publishing a workspace deletes from Main (story 888): those it removed itself, by
 * what it was opened or last updated from, and never one its file only lacks. docs/workspaces.md,
 * "Languages, the dictionary, blueprints and forms".
 */
import {
  ChangeSourceRepository,
  type Db,
  type LanguageDeletion,
  LanguageRepository,
  languageHeldWords,
  languageUseWords,
  sameIso,
  WorkspaceRepository,
} from '@crombolo/data'
import { DefinitionWriteError, type SchemaLanguage } from '@crombolo/schema'
import {
  languagesIn,
  toInput,
  WORKSPACE_LANGUAGES,
  writeLanguagesFile,
} from './adapters/workspace-languages.ts'
import type { DefinitionTree } from './definition-tree.ts'
import { IMPORT_SOURCE } from './import-source.ts'
import { DEFAULT, FALLEN_BACK_TO, type LanguageGone } from './language-refusals.ts'
import { groupsWithout } from './languages-in-files.ts'

type Text = string | null

const read = (text: Text) => (text === null ? [] : languagesIn(WORKSPACE_LANGUAGES, text))
const without = (all: readonly SchemaLanguage[], some: readonly SchemaLanguage[]) =>
  all.filter((l) => !some.some((o) => sameIso(o.iso, l.iso)))

/** The languages file the last import into a workspace brought; null where none did. */
export async function importedLanguages(db: Db, workspaceId: number): Promise<Text> {
  const last = await new ChangeSourceRepository(db).stagedIn(workspaceId)
  if (!last?.source.startsWith(IMPORT_SOURCE)) return null
  const { staged } = JSON.parse(last.snapshot) as { staged?: { files?: Record<string, string> } }
  return staged?.files?.[WORKSPACE_LANGUAGES] ?? null
}

/**
 * What Main's languages file becomes. `removed` are those the workspace took out; any other that
 * would go is kept in the file, but for one an import did not bring (`lacked`), which Main has still.
 */
export async function languagesPublished(texts: {
  /** What the workspace began from, or was last updated from. */
  base: Text
  mine: Text
  /** Main's now: its file, or its languages as one. */
  now: string
  merged: string
  imported(): Promise<Text>
}): Promise<{ text: string; removed: SchemaLanguage[]; lacked: string[] }> {
  const [now, merged] = [read(texts.now), read(texts.merged)]
  const as = { text: texts.merged, removed: [], lacked: [] }
  if (!now || !merged) return as
  const gone = without(now, merged)
  if (gone.length === 0) return as
  const imported = await texts.imported()
  const brought = imported === null ? undefined : read(imported)
  const lacked = brought ? without(gone, brought) : []
  const own = without(read(texts.base) ?? [], read(texts.mine) ?? [])
  const removed = without(gone, lacked).filter((l) => own.some((o) => sameIso(o.iso, l.iso)))
  const kept = without(without(gone, lacked), removed).map((l) => ({ ...l, default: false }))
  return {
    text:
      kept.length > 0
        ? writeLanguagesFile([...merged, ...kept].map(toInput), texts.merged)
        : texts.merged,
    removed,
    lacked: lacked.map((l) => l.iso),
  }
}

/**
 * What deleting them takes, and why Main would refuse it: as it refuses one deleted there.
 * On the publish's transaction, nothing else is written in them until it ends.
 */
export async function languagesGoing(
  db: Db,
  /** The workspace that removes them, whose own changes in them hold none back; none at an undo. */
  workspaceId: number | undefined,
  plan: { removed: readonly SchemaLanguage[]; base: Text; text: string },
  lock: boolean,
): Promise<{ gone: LanguageGone[]; refusals: string[] }> {
  const languages = new LanguageRepository(db)
  const found: LanguageDeletion[] = []
  for (const { iso } of plan.removed) {
    const one = await languages.deletion(iso, { lock })
    if (one) found.push(one)
  }
  if (found.length === 0) return { gone: [], refusals: [] }
  const own =
    workspaceId === undefined
      ? undefined
      : (await new WorkspaceRepository(db).byId(workspaceId))?.key
  const [before, after] = [read(plan.base) ?? [], read(plan.text) ?? []]
  const staying = (await languages.all()).filter(
    (l) => !found.some((one) => sameIso(one.language.isoCode, l.isoCode)),
  )
  const refusals = found.flatMap(({ language, heldBy }) => {
    const { isoCode, cultureName, isDefault } = language
    // One it was opened with as the default has given that up in the workspace.
    if (isDefault && !before.some((l) => l.default && sameIso(l.iso, isoCode)))
      return [`${cultureName}: ${DEFAULT}.`]
    const fallenBackTo = staying.some((l) => {
      const now = after.find((a) => sameIso(a.iso, l.isoCode))
      return sameIso(now ? now.fallback : l.fallbackIsoCode, isoCode)
    })
    if (fallenBackTo) return [`${cultureName}: ${FALLEN_BACK_TO}.`]
    return heldBy.some((w) => w.key !== own) ? [languageHeldWords(cultureName)] : []
  })
  return {
    gone: found.map(({ language: { isoCode, cultureName: name }, use, seen }) => {
      const uses = languageUseWords(name, use)
      return { isoCode, name, inUse: uses !== undefined, seen, ...(uses ? { uses } : {}) }
    }),
    refusals,
  }
}

/**
 * Story 900: the languages file as undoing a change leaves it. `taken` are those the change added,
 * by `added`; one that was in Main before it, though in no file, stays in both.
 */
export async function languagesPutBack(
  db: Db,
  file: { before: Text; after: Text },
  added: readonly string[],
): Promise<{ text: Text; taken: SchemaLanguage[] }> {
  const [before, after] = [read(file.before) ?? [], read(file.after) ?? []]
  const here = await new LanguageRepository(db).all()
  const extra = without(after, before).filter((l) => here.some((h) => sameIso(h.isoCode, l.iso)))
  const taken = extra.filter((l) => added.some((iso) => sameIso(iso, l.iso)))
  if (file.before === null) {
    if (taken.length === 0) return { text: null, taken }
    return { text: writeLanguagesFile(without(after, taken).map(toInput), file.after ?? ''), taken }
  }
  const kept = without(extra, taken).map((l) => ({ ...l, default: false }))
  return {
    text:
      kept.length > 0
        ? writeLanguagesFile([...before, ...kept].map(toInput), file.before)
        : file.before,
    taken,
  }
}

/** The user groups' files that name them, by key, in a tree whose languages still have them. */
export function groupFilesWithout(
  tree: DefinitionTree,
  isoCodes: readonly string[],
): { writes: Record<string, string>; refusals: string[] } {
  try {
    const edits = groupsWithout(tree.loaded, tree.dirs.schemaDir, isoCodes)
    return {
      writes: Object.fromEntries(
        edits.flatMap(({ file, after }) => {
          const key = tree.keyOf(file)
          return key ? [[key, after]] : []
        }),
      ),
      refusals: [],
    }
  } catch (error) {
    if (error instanceof DefinitionWriteError) return { writes: {}, refusals: [error.message] }
    throw error
  }
}
