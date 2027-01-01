/** The dictionary as the commands read and change it (stories 253, 591), every server told as the back office tells them. */
import {
  type DictionaryItem,
  DictionaryRepository,
  type DictionaryWriteResult,
  LanguageRepository,
} from '@crombolo/data'
import { refuseWhereLocked } from '../command-place.ts'
import { CommandRefusal } from '../command-refusal.ts'
import { announceFinished } from '../content-events.ts'
import { readDictionaryFile } from '../dictionary-file.ts'
import {
  applyDictionaryEntries,
  type DictionaryWriting,
  dictionaryToUdt,
  importDictionaryUdt,
  writingDictionary,
} from '../dictionary-transfer.ts'
import type { UdtItem } from '../udt.ts'
import { createWebhookService } from '../webhooks.ts'
import type { CommandSite, ContentAsked } from './asked.ts'

type Language = Awaited<ReturnType<LanguageRepository['all']>>[number]

const REFUSALS: Partial<Record<DictionaryWriteResult, string>> = {
  DuplicateItemKey: 'another item has that name',
  DuplicateKey: 'another item has that id',
  ParentNotFound: 'there is no such parent',
  InvalidParent: 'an item cannot go below itself',
  NotFound: 'it is gone',
}

async function itemNamed(repo: DictionaryRepository, name: string): Promise<DictionaryItem> {
  const item = await repo.byName(name)
  if (!item) throw new CommandRefusal('not_found', `There is no dictionary item ${name}.`)
  return item
}

/** The language of this code; refused, naming those there are. */
function languageOf(languages: readonly Language[], isoCode: string): Language {
  const found = languages.find((l) => l.isoCode.toLowerCase() === isoCode.toLowerCase())
  if (!found)
    throw new CommandRefusal(
      'refused',
      `This site has no language ${isoCode}.`,
      `It has ${languages.map((l) => l.isoCode).join(', ')}.`,
    )
  return found
}

/** Runs `work` on a site that may change its dictionary. */
const changing = <T>(asked: ContentAsked, work: (site: CommandSite) => Promise<T>): Promise<T> =>
  asked.withSite((site) => {
    refuseWhereLocked(site.config)
    return work(site)
  })

/** Runs `change` on the item named, in one transaction that tells every server; a dry run writes nothing. */
async function changeItem<T>(
  asked: ContentAsked,
  site: CommandSite,
  name: string,
  dryRun: boolean,
  change: (
    repo: DictionaryRepository,
    item: DictionaryItem,
  ) => Promise<{ result: DictionaryWriteResult; value: T }>,
): Promise<{ item: DictionaryItem; value: T; change: string | null }> {
  const { db, by } = site
  const item = await itemNamed(new DictionaryRepository(db), name)
  const outcome = await writingDictionary(
    db,
    { dryRun, by, madeBy: asked.principal.id },
    async (tx) => {
      const done = await change(new DictionaryRepository(tx), item)
      return { ok: done.result === 'Success', ...done }
    },
    () => true,
  )
  if (!outcome.ok)
    throw new CommandRefusal(
      outcome.result === 'NotFound' ? 'not_found' : 'refused',
      `${name} was not changed: ${REFUSALS[outcome.result] ?? outcome.result}.`,
    )
  return { item, value: outcome.value, change: outcome.change ?? null }
}

export interface DictionaryListed {
  name: string
  parent: string | null
  /** The languages it has a translation in. */
  languages: string[]
}

/** `dictionary list`: every item, or those with no translation in the language `missing`. */
export const listDictionary = (
  asked: ContentAsked,
  input: { missing?: string },
): Promise<{ items: DictionaryListed[] }> =>
  asked.withSite(async ({ db }) => {
    const missing = input.missing?.toLowerCase()
    const languages = await new LanguageRepository(db).all()
    if (missing) languageOf(languages, input.missing as string)
    const all = await new DictionaryRepository(db).all()
    const names = new Map(all.map((item) => [item.key, item.name]))
    const items = all
      .map((item) => ({
        name: item.name,
        parent: (item.parentKey && names.get(item.parentKey)) ?? null,
        languages: item.translations
          .filter((t) => t.translation.trim() !== '')
          .map((t) => t.isoCode),
      }))
      .filter((item) => !missing || !item.languages.some((l) => l.toLowerCase() === missing))
    return { items }
  })

export interface DictionarySetDone {
  /** The item's key; undefined for one a dry run did not make. */
  key: string | undefined
  name: string
  action: 'created' | 'updated' | 'unchanged'
  changed: boolean
  change: string | null
}

/** `dictionary set`: one translation, its item made under `parent` where there is none. */
export const setDictionaryItem = (
  asked: ContentAsked,
  input: { name: string; culture: string; value: string; parent?: string; dryRun: boolean },
): Promise<DictionarySetDone> =>
  changing(asked, async ({ db, by }) => {
    const { name, dryRun } = input
    const { isoCode } = languageOf(await new LanguageRepository(db).all(), input.culture)
    const repo = new DictionaryRepository(db)
    const parent = input.parent ? await itemNamed(repo, input.parent) : undefined
    const change = await applyDictionaryEntries(
      db,
      [{ name, translations: [{ isoCode, translation: input.value }], children: [] }],
      { parentKey: parent?.key ?? null, keepPlace: true, dryRun, by, madeBy: asked.principal.id },
    )
    if (!change.ok) throw new CommandRefusal('refused', `refused: ${change.reason}`)
    const action =
      change.created.length > 0 ? 'created' : change.updated.length > 0 ? 'updated' : 'unchanged'
    return {
      key: (await repo.byName(name))?.key,
      name,
      action,
      changed: !dryRun && action !== 'unchanged',
      change: change.change ?? null,
    }
  })

/** `dictionary rename`: its translations are kept. */
export const renameDictionaryItem = (
  asked: ContentAsked,
  input: { name: string; to: string; dryRun: boolean },
): Promise<{ key: string; name: string; changed: boolean; change: string | null }> =>
  changing(asked, async (site) => {
    const { name, to, dryRun } = input
    const same = name === to
    const { item, change } = await changeItem(
      asked,
      site,
      name,
      dryRun || same,
      async (repo, item) => ({
        result: await repo.update(item.key, { name: to, translations: item.translations }),
        value: undefined,
      }),
    )
    return { key: item.key, name: to, changed: !dryRun && !same, change }
  })

export interface DictionaryMoved {
  key: string
  /** The name of the item it is under; null at the top. */
  parent: string | null
  /** Whether it was there already. */
  same: boolean
  changed: boolean
  change: string | null
}

/** `dictionary move`: under `parent`, or to the top without one, with the items below it. */
export const moveDictionaryItem = (
  asked: ContentAsked,
  input: { name: string; parent?: string; dryRun: boolean },
): Promise<DictionaryMoved> =>
  changing(asked, async (site) => {
    const { name, dryRun } = input
    const parent = input.parent
      ? await itemNamed(new DictionaryRepository(site.db), input.parent)
      : null
    const to = parent?.key ?? null
    const {
      item,
      value: same,
      change,
    } = await changeItem(asked, site, name, dryRun, async (repo, item) => {
      const same = item.parentKey === to
      return { result: same ? 'Success' : await repo.move(item.key, to), value: same }
    })
    return { key: item.key, parent: parent?.name ?? null, same, changed: !dryRun && !same, change }
  })

/** The names below an item, nearest first. */
async function namesBelow(repo: DictionaryRepository, key: string): Promise<string[]> {
  const names: string[] = []
  for (const child of await repo.children(key))
    names.push(child.name, ...(await namesBelow(repo, child.key)))
  return names
}

/** `dictionary remove`: an item, and with `children` those below it. */
export const removeDictionaryItem = (
  asked: ContentAsked,
  input: { name: string; children: boolean; dryRun: boolean },
): Promise<{ key: string; removed: string[]; changed: boolean; change: string | null }> =>
  changing(asked, async (site) => {
    const { name, dryRun } = input
    const {
      item,
      value: below,
      change,
    } = await changeItem(asked, site, name, dryRun, async (repo, item) => {
      const below = await namesBelow(repo, item.key)
      if (below.length > 0 && !input.children)
        throw new CommandRefusal(
          'refused',
          `${name} was not removed: ${below.length} item(s) are below it.`,
          'Add --children to remove them too, or move them first.',
        )
      return { result: await repo.delete(item.key), value: below }
    })
    return { key: item.key, removed: [name, ...below], changed: !dryRun, change }
  })

export interface DictionaryImported {
  /** `ts` for one written by hand, `udt` for Umbraco's. */
  format: 'ts' | 'udt'
  imported: number
  /** Languages the site has not got, whose translations were left out. */
  skipped: string[]
  created: string[]
  updated: string[]
  moved: string[]
  unchanged: number
  changed: boolean
  change: string | null
}

/** `dictionary import`: a file's text applied; `file` is its name, which says what it is. */
export async function importDictionary(
  asked: ContentAsked,
  input: { file: string; text: string; dryRun: boolean },
): Promise<DictionaryImported> {
  const { file, text, dryRun } = input
  const format = dictionaryFormat(file)
  return changing(asked, async ({ db, config, by }) => {
    const webhooks = createWebhookService({
      db,
      secretKey: config.secretKey,
      bundles: config.bundles,
    })
    const writing: DictionaryWriting = {
      dryRun,
      by,
      madeBy: asked.principal.id,
      alone: true,
      finished: (tx, change, at) => announceFinished(tx, change, webhooks, at),
    }
    if (format === 'udt') {
      const outcome = await writingDictionary(
        db,
        writing,
        (tx) => importDictionaryUdt(tx, text, null),
        (result) => result.imported > 0,
      )
      if (!outcome.ok) throw new CommandRefusal('refused', `refused: ${outcome.reason}`)
      const { imported, skipped } = outcome
      return {
        format,
        imported,
        skipped,
        created: [],
        updated: [],
        moved: [],
        unchanged: 0,
        changed: !dryRun && imported > 0,
        change: outcome.change ?? null,
      }
    }
    const { entries, problems } = readDictionaryFile(file, text)
    if (problems.length > 0)
      throw new CommandRefusal(
        'refused',
        `${file} has ${problems.length} problem(s), so nothing was applied.`,
        undefined,
        { details: problems.map((problem) => problem.message) },
      )
    const change = await applyDictionaryEntries(db, entries, writing)
    if (!change.ok) throw new CommandRefusal('refused', `refused: ${change.reason}`)
    const { created, updated, moved, unchanged, skipped } = change
    const imported = created.length + updated.length + moved.length
    return {
      format,
      imported,
      skipped,
      created,
      updated,
      moved,
      unchanged,
      changed: !dryRun && imported > 0,
      change: change.change ?? null,
    }
  })
}

/** What a dictionary file is, by its name; refused where it is neither. */
export function dictionaryFormat(file: string): 'ts' | 'udt' {
  const name = file.toLowerCase()
  if (name.endsWith('.ts')) return 'ts'
  if (name.endsWith('.udt')) return 'udt'
  throw new CommandRefusal('refused', `${file} is neither a .udt nor a .ts file.`)
}

/** `dictionary export`: the items as a tree, or the one `item` names and those below it. */
export const exportDictionary = (
  asked: ContentAsked,
  input: { item?: string },
): Promise<{ items: UdtItem[] }> =>
  asked.withSite(async ({ db }) => {
    const repo = new DictionaryRepository(db)
    const named = input.item ? await repo.byName(input.item) : undefined
    const items = await dictionaryToUdt(repo, named?.key ?? input.item)
    if (items.length === 0)
      throw new CommandRefusal('not_found', 'Nothing to export: this site has no dictionary items.')
    return { items }
  })
