/**
 * Story 733: the parts of a journey that need no site. A developer's records in a store held in
 * memory where there is no visit, what an e-mail is drawn as, the card that opens one, and the
 * keys a value refers to.
 */
import { describe, expect, test } from 'bun:test'
import { interceptedCard, SCRATCH_EMAILS_PATH } from '@crombolo/common'
import { interceptable, type VisitScratch } from '@crombolo/crombolo/server'
import type { HeldScratch, ScratchPlace } from '@crombolo/data'
import { visitScratch } from '@crombolo/render'
import { interceptIn, siteInterception } from '../packages/server/src/intercepted.ts'
import { ownKey, scratchPorts } from '../packages/server/src/scratch-own.ts'
import { keysIn } from '../packages/server/src/scratch-refusals.ts'
import { emailPage, textAsHtml } from '../packages/server/src/scratch-served.ts'

const NO_DB = undefined as never
const PREVIEW = { preview: true, workspace: undefined }

/** A store in memory, as `intercept()` gives an action, over records kept between steps. */
const heldIn = (held: HeldScratch) =>
  visitScratch(
    scratchPorts(NO_DB, { here: (): ScratchPlace => ({ visit: '', workspace: '', held }) })(),
  )

describe('a developer’s records', () => {
  test('are found by kind and key, each as JSON, replaced by the same key and listed in order', async () => {
    const scratch = heldIn({ records: [] })
    const at = new Date('2026-12-22T10:00:00Z')
    expect(await scratch.put('booking', 'B-1', { at, seats: 2 })).toEqual({
      at: at.toISOString(),
      seats: 2,
    })
    await scratch.put('booking', 'b-1', { seats: 1 })
    await scratch.put('Booking', 'b-1', { seats: 9 })
    await scratch.put('booking', 'B-1', { seats: 3 })
    expect(await scratch.get<{ seats: number }>('booking', 'B-1')).toEqual({ seats: 3 })
    expect(await scratch.get('booking', 'b-2')).toBeUndefined()
    const listed = await scratch.list('booking')
    expect(new Set(listed.map((r) => r.key))).toEqual(new Set(['B-1', 'b-1']))
    expect(ownKey('a', 'b')).not.toBe(ownKey('ab', ''))
    expect(ownKey('booking', 'B-1')).toHaveLength(64)
  })

  test('have a kind and a key that are text, and never one of Crombolo’s kinds', async () => {
    const scratch = heldIn({ records: [] })
    for (const kind of ['entry', 'member', 'Page', 'order'])
      await expect(scratch.put(kind, 'k', 1)).rejects.toThrow("Crombolo's own kinds")
    await expect(scratch.get('member', 'k')).rejects.toThrow("Crombolo's own kinds")
    await expect(scratch.put('', 'k', 1)).rejects.toThrow("record's kind is text")
    await expect(scratch.put('kind', '', 1)).rejects.toThrow("record's key is text")
    await expect(scratch.put('kind', 'k'.repeat(256), 1)).rejects.toThrow('at most 255')
  })

  test('hold a file by its address, wherever in the value it is', async () => {
    const held: HeldScratch = { records: [] }
    const scratch = heldIn(held)
    const cv = new File(['hello'], 'cv.txt', { type: 'text/plain;charset=utf-8' })
    const kept = await scratch.put('application', 'a', { name: 'Ada', files: [cv] })
    expect(kept.files[0]).toMatchObject({ name: 'cv.txt', size: 5 })
    expect(kept.files[0]?.url).toMatch(/^\/crombolo\/scratch\/files\/[0-9a-f-]{36}\/cv\.txt$/)
    expect(held.records.map((r) => r.kind)).toEqual(['file', 'own'])
    const typed: string = kept.files[0]?.url ?? ''
    expect(typed).not.toBe('')
  })

  test('last as long as what is running where there is no visit, as in a job', async () => {
    const site = siteInterception(undefined)
    site.keepIn(scratchPorts(NO_DB, { here: () => undefined }))
    const once = (use: (scratch: VisitScratch) => Promise<unknown>) =>
      interceptable('Pay', () => 'performed' as unknown, {
        whenIntercepted: ({ scratch }) => use(scratch),
      })
    const job = (run: () => Promise<unknown>) => interceptIn(PREVIEW, 'the job pay', run, [], site)
    const read = await job(async () => {
      await once((scratch) => scratch.put('payment', '1', { amount: 1 }))
      return once((scratch) => scratch.get('payment', '1'))
    })
    expect(read).toEqual({ amount: 1 })
    expect(await job(() => once((scratch) => scratch.get('payment', '1')))).toBeUndefined()
  })
})

describe('an e-mail as it would look', () => {
  test('its links open in a tab of their own; a place within it does not', async () => {
    const drawn = await emailPage({
      html: '<a href="https://site.test/x" target="_self">Go</a><a href="#top">Up</a>',
    })
    expect(drawn).toContain('<a href="https://site.test/x" target="_blank" rel="noopener">')
    expect(drawn).toContain('<a href="#top">')
  })

  test('one with only text is its words, escaped, with its addresses as links', async () => {
    const html = textAsHtml('Hello <b>,\nhttps://site.test/account?token=a&b=1\nBye')
    expect(html).toContain('Hello &lt;b&gt;,')
    expect(html).toContain('<a href="https://site.test/account?token=a&amp;b=1">')
    expect(await emailPage({ text: 'https://site.test/' })).toContain('target="_blank"')
  })
})

describe('the card', () => {
  const email = { id: 'e-1', from: 'Shop <a@b.test>', to: 'ada@example.test', subject: '"Hi" <i>' }

  test('opens an e-mail with no script, held in a sandbox, everything of it escaped', () => {
    const card = interceptedCard([{ does: 'Send an email', shows: 'To ada', email }])
    expect(card).not.toContain('<script')
    expect(card).toContain('popovertarget="crombolo-intercepted-email-e-1">See the email</button>')
    expect(card).toContain('<aside popover id="crombolo-intercepted-email-e-1"')
    expect(card).toContain(`src="${SCRATCH_EMAILS_PATH}/e-1"`)
    expect(card).toContain('sandbox="allow-popups allow-popups-to-escape-sandbox"')
    expect(card).toContain('<dd>Shop &lt;a@b.test&gt;</dd>')
    expect(card).toContain('<dd>&quot;Hi&quot; &lt;i&gt;</dd>')
  })

  test('offers nothing for an operation that is no e-mail of Crombolo’s', () => {
    expect(interceptedCard([{ does: 'Send an email', shows: 'x' }])).not.toContain('See the email')
  })
})

test('the keys a value holds are found in any form, a link’s included', () => {
  const key = '0b6c1e2a-9f3d-4c5e-8a7b-1c2d3e4f0733'
  const bare = key.replaceAll('-', '')
  expect(keysIn({ a: [`umb://member/${bare}`] })).toEqual(new Set([bare]))
  expect(keysIn({ b: { deep: key.toUpperCase() } })).toEqual(new Set([bare]))
  expect(keysIn('order-1')).toEqual(new Set())
  const loop: Record<string, unknown> = {}
  loop.self = loop
  expect(keysIn(loop)).toEqual(new Set())
})
