/**
 * Story 489: a page's history and versions, and the recycle bin, keep to where a person
 * may work. An editor held to one branch is answered for another as if it were not there.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DEVICE_CODE_GRANT, REMOTE_CLIENT_ID } from '@crombolo/auth'
import { ContentTypeRepository, UserGroupRepository } from '@crombolo/data'
import { REMOTE_API_PATH } from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, ORIGIN, signedInServer, signInAsGroup, V1 } from './support/harness.ts'

const SECURITY = `${V1}/security/back-office`
const ENV = `${REMOTE_API_PATH}/environments/production`

const TYPE = `[content-type]
alias = "page"
name = "Page"
allow-at-root = true
components = ["page"]
default-component = "page"

[[property]]
alias = "body"
name = "Body"
type = "textarea"
`

interface History {
  versions: Array<{ id: string }>
}

/** The remote API as the command line calls it, signed in as whoever `person` is. */
async function remoteAs(person: Harness) {
  const form = (fields: Record<string, string>) =>
    person.server.fetch(
      new Request(`${ORIGIN}${SECURITY}/${fields.grant_type ? 'token' : 'device'}`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(fields).toString(),
      }),
    )
  const codes = (await (await form({ client_id: REMOTE_CLIENT_ID })).json()) as {
    device_code: string
    user_code: string
  }
  await person.post(`${SECURITY}/device/decide`, { userCode: codes.user_code, approve: true })
  const { access_token } = (await (
    await form({
      grant_type: DEVICE_CODE_GRANT,
      device_code: codes.device_code,
      client_id: REMOTE_CLIENT_ID,
    })
  ).json()) as { access_token: string }
  return (path: string, method = 'GET', body?: unknown) =>
    person.server.fetch(
      new Request(`${ORIGIN}${ENV}/${path}`, {
        method,
        headers: { authorization: `Bearer ${access_token}`, 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    )
}

describe(`history, versions and the bin for an editor held to a branch (${dialectUnderTest})`, () => {
  let root: string
  let h: Harness
  let admin: Awaited<ReturnType<typeof remoteAs>>
  let desk: Awaited<ReturnType<typeof remoteAs>>
  let news: string
  let other: string
  let binned: string
  const versionsOf = async (key: string) =>
    ((await (await admin(`content/${key}/history`)).json()) as History).versions.map((v) => v.id)

  beforeAll(async () => {
    mkdirSync(join(process.cwd(), 'output'), { recursive: true })
    root = mkdtempSync(join(process.cwd(), 'output', 'undo-access-'))
    mkdirSync(join(root, 'schema', 'content-types'), { recursive: true })
    mkdirSync(join(root, 'components'), { recursive: true })
    writeFileSync(join(root, 'schema', 'schema.toml'), '[schema]\nversion = "1.0.0"\n')
    writeFileSync(join(root, 'schema', 'content-types', 'page.toml'), TYPE)
    writeFileSync(join(root, 'components', 'page.tsx'), 'export default () => <main />\n')
    h = await signedInServer({
      config: {
        schemaDir: join(root, 'schema'),
        componentsDir: join(root, 'components'),
        remote: {
          enabled: true,
          environment: 'production',
          protected: false,
          approvals: false,
          maxUploadBytes: 1024 ** 3,
        },
      },
    })
    const type = (await new ContentTypeRepository(h.server.db).byAlias('page'))?.key
    const page = async (name: string) => {
      const body = (text: string) => ({
        template: null,
        values: [{ alias: 'body', culture: null, segment: null, value: text }],
        variants: [{ culture: null, segment: null, name }],
      })
      const created = await h.post(`${V1}/document`, {
        ...body(`${name} first`),
        documentType: { id: type },
        parent: null,
      })
      expect(created.status).toBe(201)
      const key = created.headers.get('umb-generated-resource') as string
      expect((await h.put(`${V1}/document/${key}/publish`, { publishSchedules: [] })).status).toBe(
        200,
      )
      expect((await h.put(`${V1}/document/${key}`, body(`${name} secret draft`))).status).toBe(200)
      return key
    }
    news = await page('News')
    other = await page('Other')
    binned = await page('Binned')
    expect((await h.put(`${V1}/document/${binned}/move-to-recycle-bin`, {})).status).toBe(200)

    const groups = new UserGroupRepository(h.server.db)
    const editor = await groups.byAlias('editor')
    if (!editor) throw new Error('no editor group')
    expect(
      await groups.save({
        ...editor,
        key: crypto.randomUUID(),
        alias: 'newsDesk',
        name: 'News desk',
        startNodes: { ...editor.startNodes, document: { root: false, key: news } },
      }),
    ).toBe('saved')
    admin = await remoteAs(h)
    desk = await remoteAs(await signInAsGroup(h, 'newsDesk'))
  }, 60_000)

  afterAll(async () => {
    await h?.db.close()
    rmSync(root, { recursive: true, force: true })
  })

  test('a page elsewhere, and each of its versions, is not there', async () => {
    const versions = await versionsOf(other)
    expect(versions.length).toBeGreaterThan(0)
    expect((await desk(`content/${other}/history`)).status).toBe(404)
    for (const id of versions) {
      const shown = await desk(`content/versions/${id}?diff=true`)
      expect(shown.status).toBe(404)
      expect(await shown.text()).not.toContain('secret draft')
      expect((await desk(`content/versions/${id}/keep`, 'PUT', { keep: true })).status).toBe(404)
      expect((await desk(`content/versions/${id}/rollback`, 'POST', {})).status).toBe(404)
    }
    // Answered as a version that never was is.
    expect((await desk('content/versions/999999')).status).toBe(404)
    // And nothing was rolled back.
    expect(await versionsOf(other)).toEqual(versions)
  })

  test('within the branch it is all as it was', async () => {
    const history = await desk(`content/${news}/history`)
    expect(history.status).toBe(200)
    const versions = ((await history.json()) as History).versions.map((v) => v.id)
    const first = versions.at(-1) as string
    expect((await desk(`content/versions/${first}`)).status).toBe(200)
    expect((await desk(`content/versions/${first}/keep`, 'PUT', { keep: true })).status).toBe(200)
    expect((await desk(`content/versions/${first}/rollback`, 'POST', {})).status).toBe(200)
  })

  test('the recycle bin is theirs only who starts at the root', async () => {
    const all = (await (await admin('recycle-bin')).json()) as { items: Array<{ key: string }> }
    expect(all.items.map((item) => item.key)).toContain(binned)
    expect((await desk('recycle-bin?kind=content')).status).toBe(403)
    // With no kind named they are shown what is theirs: media, where they start at the root.
    const listed = await desk('recycle-bin')
    expect(listed.status).toBe(200)
    expect(await listed.text()).not.toContain(binned)
    expect((await desk(`recycle-bin/${binned}/restore`, 'POST', {})).status).toBe(404)
    expect((await admin(`recycle-bin/${binned}/restore`, 'POST', {})).status).toBe(200)
  })
})
