/**
 * Story 380: the merge's plan, pure. Each language goes live or comes down as the
 * workspace left it; publishing what Main took down since is a finding; and a
 * page whose parent Main deleted, or that Main moved, cannot go as it is.
 */
import { describe, expect, test } from 'bun:test'
import {
  acceptedAgain,
  draftMoved,
  draftPinned,
  draftsNamed,
  fieldWords,
  mergeBlockers,
  planWorkspaceMerge,
} from '@crombolo/content'
import type { WorkspacePageMerge, WorkspacePending } from '@crombolo/data'

const page = (over: Partial<WorkspacePageMerge> = {}): WorkspacePageMerge => ({
  kind: 'document',
  key: 'k1',
  nodeId: 10,
  made: false,
  level: 1,
  contentTypeKey: 't',
  parentKey: null,
  sharedHead: 2,
  baseEvent: 1,
  fields: [{ field: '@name', base: 'Home', mine: 'Home', theirs: 'Home' }],
  published: { base: true, mine: true, theirs: true, here: false, sharedEdited: false },
  cultures: [],
  ...over,
})

const pending = (over: Partial<WorkspacePending>): WorkspacePending => ({
  key: 'k2',
  nodeId: 20,
  name: 'About',
  kind: 'move',
  targetParentId: 30,
  sortOrder: null,
  baseParentId: -1,
  baseSortOrder: 0,
  baseEventId: 5,
  ...over,
})

describe('a merge plan', () => {
  test('publishes the languages the workspace published, and takes down the ones it unpublished', () => {
    const plan = planWorkspaceMerge(
      [
        page({
          published: { base: true, mine: true, theirs: true, here: true, sharedEdited: false },
          cultures: [
            { iso: 'en-US', base: true, mine: true, theirs: true, here: true },
            { iso: 'da-DK', base: true, mine: false, theirs: true, here: false },
            { iso: 'de-DE', base: false, mine: false, theirs: false, here: false },
            // Live as begun, and not published there: the merge leaves it be.
            { iso: 'fr-FR', base: true, mine: true, theirs: false, here: false },
          ],
        }),
      ],
      [],
      new Map(),
    )
    expect(plan.pages[0]).toMatchObject({
      publish: { cultures: ['en-US'] },
      unpublish: { cultures: ['da-DK'] },
    })
  })

  test('publishing a page Main took down since is a finding to accept', () => {
    const plan = planWorkspaceMerge(
      [
        page({
          published: { base: true, mine: true, theirs: false, here: true, sharedEdited: false },
        }),
      ],
      [],
      new Map(),
    )
    expect(plan.findings.map((f) => f.id)).toEqual(['unpublished-since:k1'])
    expect(mergeBlockers(plan, [])).toHaveLength(1)
    expect(mergeBlockers(plan, ['unpublished-since:k1'])).toEqual([])
  })

  test('a move cannot go where Main moved the page, or under a parent it deleted', () => {
    const moved = planWorkspaceMerge([], [pending({})], new Map([[20, { parentId: 40, head: 5 }]]))
    expect(mergeBlockers(moved, [])).toEqual(['"About" was moved in Main since.'])
    const orphaned = planWorkspaceMerge(
      [],
      [pending({ kind: 'orphaned', targetParentId: null })],
      new Map(),
    )
    expect(orphaned.pending[0]?.conflict).toContain('Its parent was deleted in Main')
    const fine = planWorkspaceMerge([], [pending({})], new Map([[20, { parentId: -1, head: 9 }]]))
    expect(mergeBlockers(fine, [])).toEqual([])
  })

  test('a delete cannot go once Main changed the page since', () => {
    const plan = planWorkspaceMerge(
      [],
      [pending({ kind: 'delete' })],
      new Map([[20, { parentId: -1, head: 6 }]]),
    )
    expect(mergeBlockers(plan, [])).toEqual(['"About" was changed in Main since.'])
  })

  test('names fields in words', () => {
    expect(fieldWords('title||')).toBe('title')
    expect(fieldWords('title|en-US|')).toBe('title (en-US)')
    expect(fieldWords('@name:da-DK')).toBe('its name in da-DK')
    expect(fieldWords('@template')).toBe('its template')
  })
})

describe('Main’s draft of a page a merge publishes (story 817)', () => {
  const DRAFT = 'publishes-shared-draft'
  const published = { base: true, mine: true, theirs: true, here: true, sharedEdited: true }
  const drafted = (head: number) =>
    planWorkspaceMerge([page({ sharedHead: head, published })], [], new Map())

  test('is a finding only in a language the merge publishes', () => {
    const languages = (sharedEdited: boolean) =>
      planWorkspaceMerge(
        [
          page({
            published,
            cultures: [
              { iso: 'en-US', base: true, mine: true, theirs: true, here: false, sharedEdited },
              {
                iso: 'da-DK',
                base: true,
                mine: true,
                theirs: true,
                here: true,
                sharedEdited: false,
              },
            ],
          }),
        ],
        [],
        new Map(),
      ).findings.map((f) => f.id)
    expect(languages(true)).toEqual([])
    const both = planWorkspaceMerge(
      [
        page({
          published,
          cultures: [
            { iso: 'da-DK', base: true, mine: true, theirs: true, here: true, sharedEdited: true },
          ],
        }),
      ],
      [],
      new Map(),
    )
    expect(both.findings.map((f) => f.id)).toEqual([`${DRAFT}:k1`])
  })

  test('agreed to, is named by its event, and covers the draft only as it was', () => {
    const kept = draftsNamed(drafted(7), [DRAFT, 'page-deleted'])
    expect(kept).toEqual(['page-deleted', `${DRAFT}:k1@7`])
    expect(mergeBlockers(drafted(7), kept)).toEqual([])
    expect(mergeBlockers(drafted(8), kept)).toHaveLength(1)
    // One made before it named one covers any.
    expect(mergeBlockers(drafted(8), [DRAFT])).toEqual([])
    expect(draftsNamed(drafted(7), [])).toEqual([])
  })

  test('agreed to again, is agreed to as it is now', () => {
    const kept = [`${DRAFT}:k1@7`, 'page-deleted']
    expect(acceptedAgain(kept, [])).toEqual(kept)
    expect(acceptedAgain(kept, [DRAFT])).toEqual(['page-deleted', DRAFT])
    expect(acceptedAgain(kept, [`${DRAFT}:k1`])).toEqual(['page-deleted', `${DRAFT}:k1`])
    expect(acceptedAgain(kept, [`${DRAFT}:k2`])).toEqual([...kept, `${DRAFT}:k2`])
  })

  test('edited, an agreement naming none is held to the draft as it was', () => {
    expect(draftPinned([DRAFT], 'K1', 7)).toEqual([DRAFT, `${DRAFT}:k1@7`])
    expect(draftPinned([`${DRAFT}:k1@5`], 'k1', 7)).toBeUndefined()
  })

  test('moved on by one published before it, an agreement moves with it; none is not made', () => {
    expect(draftMoved([`${DRAFT}:k1@5`], 'k1', 5, 9)).toEqual([`${DRAFT}:k1@9`])
    expect(draftMoved([`${DRAFT}:k1@5`], 'k1', 6, 9)).toBeUndefined()
    expect(draftMoved([`${DRAFT}:k1`], 'k1', 5, 9)).toEqual([`${DRAFT}:k1`, `${DRAFT}:k1@9`])
    expect(draftMoved([], 'k1', 5, 9)).toBeUndefined()
  })
})
