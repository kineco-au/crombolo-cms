/** Story 591: a dictionary item changed from the command line, every node told as the back office tells them. */
import {
  type DictionaryItem,
  DictionaryRepository,
  type DictionaryWriteResult,
} from '@crombolo/data'
import { bootstrapDatabase, writingDictionary } from '@crombolo/server'
import { CliError } from '../errors.ts'
import { siteConfig } from './site.ts'

const REFUSALS: Partial<Record<DictionaryWriteResult, string>> = {
  DuplicateItemKey: 'another item has that name',
  DuplicateKey: 'another item has that name',
  ParentNotFound: 'there is no such parent',
  InvalidParent: 'an item cannot go below itself',
  NotFound: 'it is gone',
}

/** Runs `change` on the item named, in one transaction that tells every node; dry runs write nothing. */
export async function changeDictionaryItem<T>(
  name: string,
  options: { dryRun: boolean },
  change: (
    repo: DictionaryRepository,
    item: DictionaryItem,
  ) => Promise<{ result: DictionaryWriteResult; value: T }>,
): Promise<{ item: DictionaryItem; value: T }> {
  const config = await siteConfig()
  const { db } = await bootstrapDatabase(config)
  try {
    const item = await new DictionaryRepository(db).byName(name)
    if (!item) throw new CliError('not_found', `There is no dictionary item ${name}.`)
    const outcome = await writingDictionary(
      db,
      { dryRun: options.dryRun, by: `cli:${config.nodeId}` },
      async (tx) => {
        const done = await change(new DictionaryRepository(tx), item)
        return { ok: done.result === 'Success', ...done }
      },
      () => true,
    )
    if (!outcome.ok)
      throw new CliError(
        outcome.result === 'NotFound' ? 'not_found' : 'refused',
        `${name} was not changed: ${REFUSALS[outcome.result] ?? outcome.result}.`,
      )
    return { item, value: outcome.value }
  } finally {
    await db.close()
  }
}
