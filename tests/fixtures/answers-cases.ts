/**
 * Tests run by `tests/answers.test.ts` in a process of their own, each named for how it must
 * end (story 948): what a test leaves unsaid fails it, and what it says does not.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expectServerError } from '../support/answers.ts'
import {
  createPage,
  type TreeSite,
  treeOps,
  treeSite,
  writeTreeSite,
} from '../support/content-tree.ts'
import { ORIGIN, V1 } from '../support/harness.ts'

const NOBODY = '00000000-0000-4000-8000-000000000948'
const root = writeTreeSite()
let site: TreeSite
let page: string

const visit = (path = '/') => site.h.server.fetch(new Request(`${ORIGIN}${path}`))

beforeAll(async () => {
  writeFileSync(
    join(root, 'components', 'content-types', 'contentPage.tsx'),
    `export default function Page({ model }) {
  if (model.text('title') === 'Broken') throw new Error('the oven is out')
  return <h1>{model.text('title')}</h1>
}
`,
  )
  site = await treeSite({ root })
  page = await createPage(site, 'Home')
  expect((await treeOps(site).publish(page)).status).toBe(200)
})

afterAll(async () => {
  await site.close()
  rmSync(root, { recursive: true, force: true })
})

const titled = async (title: string) => {
  expect((await treeOps(site).save(page, title, title)).status).toBe(200)
  expect((await treeOps(site).publish(page)).status).toBe(200)
}

describe('fails', () => {
  test('a delete refused and not looked at', async () => {
    await site.h.del(`${V1}/document/${NOBODY}`)
  })
  test('a save refused and not looked at', async () => {
    await treeOps(site).save(NOBODY, 'x', 'x')
  })
  test('a call that sends a change', async () => {
    await site.h.call(`${V1}/document/${NOBODY}`, { method: 'DELETE' })
  })
  test('one of several at once', async () => {
    const [first] = await Promise.all([
      site.h.del(`${V1}/document/${NOBODY}`),
      site.h.del(`${V1}/document/${NOBODY}?second`),
    ])
    expect(first?.status).toBe(404)
  })
  test('a refusal nobody waited for', () => {
    void site.h.del(`${V1}/document/${NOBODY}`)
  })
  describe('set up before each', () => {
    beforeEach(async () => {
      await site.h.del(`${V1}/document/${NOBODY}`)
    })
    test('a refusal in its set-up', () => {})
  })
  test('a page that breaks for a visitor', async () => {
    await titled('Broken')
    await visit()
  })
  test('a page that breaks, its status looked at', async () => {
    expect((await visit()).status).toBe(500)
  })
  test('a request the server throws on, which the test lets go', async () => {
    const { db } = site.h.server
    const query = db.query
    db.query = () => Promise.reject(new Error('the disk is gone'))
    await site.h.call(`${V1}/tree/document/root?skip=0&take=100`).catch(() => {})
    db.query = query
  })
  test('a server error expected that never came', () => {
    expectServerError('GET /')
  })
  test('another server error than the one expected', async () => {
    expectServerError('GET /elsewhere')
    await visit()
  })
})

describe('passes', () => {
  test('a refusal whose status is looked at', async () => {
    expect((await site.h.del(`${V1}/document/${NOBODY}`)).status).toBe(404)
  })
  test('a refusal whose words are looked at', async () => {
    const refused = await site.h.del(`${V1}/document/${NOBODY}`)
    expect(await refused.json()).toMatchObject({ status: 404 })
  })
  test('a read that finds nothing', async () => {
    await site.h.call(`${V1}/document/${NOBODY}`)
  })
  test('a server error it says it is about', async () => {
    expectServerError('GET /')
    expect((await visit()).status).toBe(500)
  })
  test('a change that is taken, not looked at', async () => {
    await treeOps(site).save(page, 'Mended', 'Mended')
  })
})
