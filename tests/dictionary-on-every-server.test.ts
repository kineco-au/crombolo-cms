/** Story 1286: a publish that changes only the dictionary reaches every server, and any cache in front. */
import { describe, expect, setDefaultTimeout, test } from 'bun:test'
import { latestCheckpoint } from '@crombolo/data'
import type { ServerHandle } from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, ORIGIN, V1 } from './support/harness.ts'
import { inMain, publishedAsMade } from './support/in-main.ts'
import { secondServer } from './support/second-server.ts'
import { publishedAs, undone } from './support/undone.ts'
import { operationsSite } from './support/workspace-operations.ts'

setDefaultTimeout(120_000)

const TEMPLATE = `export default ({ dictionary }) => <main>{dictionary('greeting')}</main>\n`

describe(`words published in a workspace (${dialectUnderTest}, story 1286)`, () => {
  test('are shown by every server, with nothing else published, and so is their undo', async () => {
    const s = await operationsSite()
    let other: ServerHandle | undefined
    try {
      const { h } = s
      const word = crypto.randomUUID()
      const said = (translation: string) => ({
        name: 'greeting',
        translations: [{ isoCode: 'en-US', translation }],
      })
      await inMain(h, async (main) => {
        const made = [
          await main.put(`${BACKOFFICE}/crombolo/api/types/${s.pageType}/template`, {
            content: TEMPLATE,
          }),
          await main.post(`${V1}/dictionary`, { id: word, parent: null, ...said('Hello') }),
          await main.post(`${V1}/document`, {
            id: crypto.randomUUID(),
            documentType: { id: s.pageType },
            parent: null,
            values: [],
            variants: [{ culture: null, segment: null, name: 'Home' }],
          }),
        ]
        for (const answer of made) expect(answer.ok, await answer.clone().text()).toBe(true)
      })
      other = await secondServer(h.server)
      const servers = [h.server, other]
      const reads = async (server: ServerHandle) => {
        const answer = await server.fetch(new Request(`${ORIGIN}/`))
        return /<main>(.*?)<\/main>/.exec(await answer.text())?.[1] ?? ''
      }
      /** What each serves, given a moment: a visitor has the page before while it is read again. */
      const shown = async (words: string) => {
        for (const server of servers) await server.poll()
        for (let n = 0; n < 40; n++) {
          if ((await Promise.all(servers.map(reads))).every((read) => read === words)) break
          await Bun.sleep(50)
        }
        return Promise.all(servers.map(reads))
      }
      expect(await shown('Hello')).toEqual(['Hello', 'Hello'])

      const before = await latestCheckpoint(s.db)
      const workspace = await s.opened()
      const saved = await h.call(`${V1}/dictionary/${word}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json', 'crombolo-workspace': workspace },
        body: JSON.stringify(said('Good morning')),
      })
      expect(saved.ok, await saved.clone().text()).toBe(true)
      expect(await latestCheckpoint(s.db)).toBe(before)
      await publishedAsMade(h, workspace)
      expect(await shown('Good morning')).toEqual(['Good morning', 'Good morning'])
      expect(await latestCheckpoint(s.db)).toBeGreaterThan(before)

      await undone(h, await publishedAs(h, workspace))
      expect(await shown('Hello')).toEqual(['Hello', 'Hello'])
    } finally {
      await other?.close()
      await s.close()
    }
  })
})
