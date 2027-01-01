/**
 * Stories 938, 1221 and 1259: every two things done to one public file, or to one of the site's code
 * that isn't text, in one workspace or two, each published and then undone by a change that is published too, with another file beside
 * it that is never touched.
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { dialectUnderTest } from './support/db.ts'
import { type DeployingSite, deployingSite } from './support/deploying-site.ts'
import { BACKOFFICE } from './support/harness.ts'
import { undo } from './support/undone.ts'

setDefaultTimeout(60_000)

const API = `${BACKOFFICE}/crombolo/api`
const DOES = ['add', 'replace', 'remove'] as const
type Does = (typeof DOES)[number]
/** What is there after it, or that it isn't let. */
const after = (now: string | undefined, does: Does, as: string) =>
  does === 'remove'
    ? now === undefined
      ? 'refused'
      : undefined
    : (does === 'add') === (now === undefined)
      ? as
      : 'not this one'

let site: DeployingSite
let made = 0
beforeAll(async () => {
  site = await deployingSite()
  mkdirSync(join(site.root, 'public'), { recursive: true })
})
afterAll(() => site?.close())

/** Where each kind goes, how it is asked for, and what is before its words: bytes that are no text. */
const KINDS = {
  'a public file': { folder: 'public', asks: 'public-files', named: '', end: '.txt', mark: '' },
  'a file of the site’s code that isn’t text': {
    folder: 'bundles',
    asks: 'site-files',
    named: 'bundles/',
    end: '.tgz',
    mark: '\xff\xfe',
  },
} as const
let kind: (typeof KINDS)[keyof typeof KINDS] = KINDS['a public file']

const at = (path: string) => join(site.root, kind.folder, path)
const bytes = (path: string) =>
  existsSync(at(path)) ? readFileSync(at(path), 'latin1').replace(kind.mark, '') : undefined
const write = (path: string, text: string) => {
  mkdirSync(join(site.root, kind.folder), { recursive: true })
  writeFileSync(at(path), kind.mark + text, 'latin1')
}
const opened = async () => {
  const answer = await site.h.post(`${API}/workspaces`, { name: `Pair ${++made}` })
  return ((await answer.json()) as { key: string }).key
}
const done = (key: string, does: Does, path: string, as: string) =>
  site.h.call(
    `${API}/workspaces/${key}/${kind.asks}?path=${kind.named}${path}`,
    does === 'remove'
      ? { method: 'DELETE' }
      : { method: 'PUT', body: Buffer.from(kind.mark + as, 'latin1') },
  )
const published = async (key: string) => {
  const { status, says } = await site.publish(key, ['file-removed'])
  expect(status, says).toBe(200)
  return (JSON.parse(says) as { changeId?: string }).changeId
}
/** Undone, with the site as it was until the change that makes is published. */
const undone = async (change: string, path: string) => {
  const before = bytes(path)
  const undoing = await undo(site.h, change)
  expect(bytes(path)).toBe(before)
  await published(undoing.change?.key as string)
}

const pairs = [undefined, 'as it was'].flatMap((began) =>
  DOES.flatMap((one) =>
    DOES.flatMap((two) => {
      const first = after(began, one, 'one')
      if (first === 'refused' || first === 'not this one') return []
      const second = after(first, two, 'two')
      return second === 'not this one' ? [] : [{ began, one, two, first, second }]
    }),
  ),
)

describe.each(Object.keys(KINDS) as Array<keyof typeof KINDS>)(
  `two things done to %s (${dialectUnderTest})`,
  (which) => {
    beforeAll(() => {
      kind = KINDS[which]
    })

    test('every one of them is tried', () => {
      expect(pairs.map(({ one, two }) => `${one}, ${two}`)).toEqual([
        'add, replace',
        'add, remove',
        'replace, replace',
        'replace, remove',
        'remove, add',
        'remove, remove',
      ])
    })

    for (const { began, one, two, first, second } of pairs) {
      const begin = () => {
        const path = `file-${++made}${KINDS[which].end}`
        if (began) write(path, began)
        write('beside.txt', 'beside')
        return path
      }

      test(`${one}, then ${two} in one workspace`, async () => {
        const path = begin()
        const key = await opened()
        await site.ok(await done(key, one, path, 'one'))
        expect((await done(key, two, path, 'two')).ok).toBe(second !== 'refused')
        expect(bytes(path)).toBe(began)
        const change = await published(key)
        const meant = second === 'refused' ? first : second
        expect(bytes(path)).toBe(meant)
        if (change && meant !== began) await undone(change, path)
        expect(bytes(path)).toBe(began)
        expect(bytes('beside.txt')).toBe('beside')
        rmSync(at(path), { force: true })
      })

      test(`${one}, then ${two} in another workspace once it is live, each undone`, async () => {
        const path = begin()
        const key = await opened()
        await site.ok(await done(key, one, path, 'one'))
        const change = (await published(key)) as string
        expect(bytes(path)).toBe(first as string | undefined)
        const next = await opened()
        const answer = await done(next, two, path, 'two')
        expect(answer.ok).toBe(second !== 'refused')
        if (answer.ok) {
          const later = (await published(next)) as string
          expect(bytes(path)).toBe(second as string | undefined)
          const covered = await site.send('POST', `${API}/changes/${change}/revert`, {})
          expect(covered.status, await covered.text()).toBe(409)
          expect(bytes(path)).toBe(second as string | undefined)
          await undone(later, path)
        }
        expect(bytes(path)).toBe(first as string | undefined)
        await undone(change, path)
        expect(bytes(path)).toBe(began)
        expect(bytes('beside.txt')).toBe('beside')
        rmSync(at(path), { force: true })
      })

      test(`${one}, then ${two} in a workspace that was open beside it, is asked about`, async () => {
        const path = begin()
        const [key, next] = [await opened(), await opened()]
        await site.ok(await done(key, one, path, 'one'))
        // There it is as Main had it, so it is done to that.
        const beside = began === undefined ? 'add' : two === 'add' ? 'replace' : two
        await site.ok(await done(next, beside, path, 'two'))
        await published(key)
        const { status } = await site.publish(next, ['file-removed'])
        const same = first === undefined && beside === 'remove'
        expect(status).toBe(same ? 200 : 409)
        expect(bytes(path)).toBe(first as string | undefined)
        if (!same) {
          await site.ok(
            await site.send('POST', `${API}/workspaces/${next}/files/resolve`, {
              path: `${kind.named ? 'site/bundles' : 'public'}/${path}`,
              side: 'mine',
            }),
          )
          await published(next)
          expect(bytes(path)).toBe(beside === 'remove' ? undefined : 'two')
        }
        rmSync(at(path), { force: true })
      })
    }
  },
)
