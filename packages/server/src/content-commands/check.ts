/** `content check` (story 456): what is stored whose blocks its next save would refuse, and where. */
import { validationPath } from '@crombolo/core'
import { storedBlockProblems } from '@crombolo/data'
import type { ContentAsked } from './asked.ts'

export interface CheckedItem {
  kind: 'document' | 'element'
  key: string
  name: string
  problems: Array<{ property: string; culture: string | null; path: string; messages: string[] }>
}

export const checkContent = (asked: ContentAsked): Promise<{ items: CheckedItem[] }> =>
  asked.withSite(async ({ db }) => ({
    items: (await storedBlockProblems(db)).map((item) => ({
      kind: item.kind,
      key: item.key,
      name: item.name,
      problems: item.errors.map((e) => ({
        property: e.alias,
        culture: e.culture,
        path: validationPath(e),
        messages: e.messages,
      })),
    })),
  }))
