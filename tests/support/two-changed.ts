/** A site whose server may be killed, with two pages and a workspace that changes both (story 1257). */
import { expect } from 'bun:test'
import { ContentTypeRepository } from '@crombolo/data'
import { BACKOFFICE, type Harness, V1 } from './harness.ts'
import type { Cleanup } from './one-language-sites.ts'
import { stoppable } from './stops.ts'

const API = `${BACKOFFICE}/crombolo/api`

const saved = (name: string) => ({
  values: [{ alias: 'title', culture: null, segment: null, value: name }],
  variants: [{ culture: null, segment: null, name }],
})

export const openOnes = async (h: Harness) =>
  (await h.json<{ items: Array<{ name: string; state: string }> }>(`${API}/workspaces`)).items
    .filter(({ name, state }) => state === 'open' && name !== 'Main')
    .map(({ name }) => name)

/** A site with two pages, and a workspace that changes both. */
export async function twoChanged(cleanup: Cleanup, beside: boolean) {
  const s = await stoppable(cleanup, beside)
  const type = (await new ContentTypeRepository(s.h.server.db).byAlias('contentPage'))?.key
  const keys: string[] = []
  for (const name of ['Home', 'About']) {
    const made = await s.h.post(`${V1}/document`, {
      documentType: { id: type },
      parent: keys[0] ? { id: keys[0] } : null,
      ...saved(name),
    })
    expect(made.status, await made.clone().text()).toBe(201)
    keys.push(made.headers.get('umb-generated-resource') as string)
  }
  const opened = await s.h.post(`${API}/workspaces`, { name: 'Spring' })
  const { key } = (await opened.json()) as { key: string }
  for (const [at, page] of keys.entries()) {
    const edited = await s.h.call(`${V1}/document/${page}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'crombolo-workspace': key },
      body: JSON.stringify(saved(`Spring ${at}`)),
    })
    expect(edited.status, await edited.clone().text()).toBe(200)
  }
  return { s, workspace: key }
}
