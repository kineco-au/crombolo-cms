/** Story 1306: what a send makes of the workflows that changed as it was made. */
import { describe, expect, test } from 'bun:test'
import type { StoredWorkflow } from '@crombolo/data'
import { sameWorkflows, skipStillThere } from '../packages/server/src/workflows-since.ts'

const one = (alias: string, version = '1', more: { name?: string; key?: string } = {}) =>
  ({
    workflow: { alias, name: more.name ?? alias, ...(more.key ? { key: more.key } : {}) },
    version,
  }) as unknown as StoredWorkflow

const legal = one('legal', '1', { name: 'Legal review', key: 'K-1' })
const brand = one('brand')

describe('the workflows that apply, then and now', () => {
  for (const [what, then, now, same] of [
    ['none, and still none', [], [], true],
    ['the same', [legal, brand], [legal, brand], true],
    ['the same in another order', [legal, brand], [brand, legal], true],
    ['one is gone', [legal, brand], [brand], false],
    ['the only one is gone, or workflows were turned off', [legal], [], false],
    ['one was added', [legal], [legal, brand], false],
    ['one asks something else', [legal], [one('legal', '2', { key: 'K-1' })], false],
    ['one went and another came', [legal], [brand], false],
    ['one took another’s alias', [legal], [one('legal', '1', { key: 'K-2' })], false],
  ] as const)
    test(what, () => expect(sameWorkflows(then, now)).toBe(same))
})

describe('what was asked to be skipped', () => {
  for (const [what, skip, then, now, left] of [
    ['asked the first time', ['legal'], [], [legal], ['legal']],
    ['one that never covered it is left to be refused', ['other'], [legal], [legal], ['other']],
    ['one that still covers it', ['legal'], [legal], [legal, brand], ['legal']],
    ['one that went, by its alias', ['legal', 'brand'], [legal, brand], [brand], ['brand']],
    ['by its name', [' legal REVIEW '], [legal], [brand], []],
    ['by its key', ['k-1'], [legal], [brand], []],
  ] as const)
    test(what, () => expect(skipStillThere(skip, then, now)).toEqual([...left]))
})
