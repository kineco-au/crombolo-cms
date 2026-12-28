/**
 * Story 1009: a back-office route that takes a page's id, or a version's, answers for the page as the
 * workspace it is asked in has it, or says here why it is Main's. Asked for a page only the workspace
 * has, one that ignores the workspace says what it says of a page that isn't there.
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { randomUUID } from 'node:crypto'
import { WORKSPACE_OPERATIONS, WORKSPACE_REFUSALS } from '@crombolo/api-management'
import { listOperations, loadSpec } from '@crombolo/contracts'
import { FILE_CONTENT_TYPE_KEY } from '@crombolo/core'
import { ContentTypeRepository } from '@crombolo/data'
import { CONTENT_SITE } from './support/content-site.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, V1 } from './support/harness.ts'
import { type HostedContent, hostedContent } from './support/hosted-content.ts'
import { API, WAYS } from './support/item-routes.ts'
import { ask } from './support/items-by-id.ts'

setDefaultTimeout(600_000)

type Reasons = ReadonlyArray<readonly [RegExp, string]>
const LIVE = 'tells of the live site'
const GAP = 'a known gap, in docs/workspaces.md'

const MAINS: Reasons = [
  [/^GET api\/history\/content\/:key\/changes/, 'lists what changed the page in Main'],
  [/^GET api\/history\/content\/versions\/:id$/, 'is the command line’s: not found here'],
  [/^GET api\/page-sharing\//, LIVE],
  [/^GET api\/analytics\//, LIVE],
  [/^GET api\/comments\/published$/, 'lists the comments of what was published'],
  [/^(GET|POST) api\/translation\//, 'a page is sent for translation from Main'],
  [/^POST api\/content-query$/, GAP],
  [/^GET api\/workspaces\/(publish-to-main|touched)\//, 'asks which workspaces change Main’s page'],
  [/^(GET|POST|DELETE) api\/workspaces\/:key\//, 'names its workspace in its address'],
]

/** The same, of the contract. */
const MAINS_OPERATIONS: Readonly<Record<string, string>> = {
  GetCollectionDocumentById: GAP,
  GetItemDocumentSearch: GAP,
  GetDocumentByIdAuditLog: 'the log is the site’s, and says which workspace',
  GetDocumentByIdDomains: 'hostnames are the site’s',
  GetDocumentByIdNotifications: 'notifications are the site’s',
  GetDocumentByIdPublishWithDescendantsResultByTaskId: 'names a task',
  GetDocumentByIdPublished: LIVE,
  GetDocumentUrls: LIVE,
  GetDocumentConfiguration: 'is the same for every page',
  GetRecycleBinDocumentByIdOriginalParent: 'the recycle bin is Main’s',
  GetRecycleBinDocumentChildren: 'the recycle bin is Main’s',
  GetRecycleBinDocumentReferencedBy: 'the recycle bin is Main’s',
  GetRecycleBinDocumentRoot: 'the recycle bin is Main’s',
  GetRecycleBinDocumentSiblings: 'the recycle bin is Main’s',
  GetDocumentVersion: 'Main’s versions: the History tab lists a workspace’s own beside them',
  PutDocumentVersionByIdPreventCleanup: 'only Main’s versions are cleaned up',
  GetSearchIndexesByIndexAliasDocumentByDocumentKey: 'names an entry of a search index',
  GetUserCurrentPermissionsDocument: 'the back office doesn’t ask it',
}

describe(`a page as a workspace has it (${dialectUnderTest})`, () => {
  let site: HostedContent
  let space: string
  let typeKey: string

  beforeAll(async () => {
    const page = 'components/content-types/contentPage.type.ts'
    site = await hostedContent(
      {},
      {
        files: {
          [page]: (CONTENT_SITE[page] as string).replace(
            "name: 'Title' }",
            "name: 'Title', variesByEnvironment: true }",
          ),
        },
      },
    )
    const opened = await ask(site.h, 'POST', `${BACKOFFICE}/crombolo/api/workspaces`, {
      name: 'Spring',
    })
    expect(opened.status, opened.said).toBe(201)
    space = (JSON.parse(opened.said) as { key: string }).key
    typeKey = (await new ContentTypeRepository(site.db).byAlias('contentPage'))?.key as string
  })
  afterAll(() => site?.close())

  const send = async (method: string, path: string, body?: unknown) => {
    const answer = await site.h.call(path, {
      method,
      headers: {
        'x-test-no-if-match': '1',
        'content-type': 'application/json',
        'crombolo-workspace': space,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    return { status: answer.status, said: await answer.text() }
  }
  /** A page, or a File, only the workspace has. */
  const make = async (file: boolean) => {
    const id = randomUUID()
    const name = file ? `there-${id}.md` : 'Only there'
    const made = await send('POST', `${V1}/document`, {
      id,
      documentType: { id: file ? FILE_CONTENT_TYPE_KEY : typeKey },
      parent: null,
      template: null,
      values: [{ alias: file ? 'body' : 'title', culture: null, segment: null, value: 'There' }],
      variants: [{ culture: null, segment: null, name }],
    })
    expect(made.status, made.said).toBe(201)
    return id
  }
  const versionOf = async (id: string) => {
    const { said } = await send('GET', `${BACKOFFICE}/crombolo/api/history/content/${id}/history`)
    return (JSON.parse(said) as { versions: Array<{ id: string }> }).versions[0]?.id as string
  }

  test('beside the contract, every route answers for it', async () => {
    const asked = new Set<string>()
    const heard = new Set<string>()
    const ways = WAYS.filter(({ route, kinds }) => route.startsWith(API) && kinds.includes('page'))
    expect(ways.length).toBeGreaterThan(20)
    for (const { route, method = 'GET', taken, path, body } of ways) {
      const about = async (id: string) => {
        const given = route.includes('publishing') ? { page: id } : (body?.(id) as object)
        const { status, said } = await send(
          method,
          `${BACKOFFICE}/crombolo/${path(id).replace(':key', space)}`,
          given && !route.includes('content-query') ? { ...given, workspace: space } : given,
        )
        return `${status} ${said.replaceAll(id, 'ID')}`
      }
      const version = taken === 'version'
      const page = await make(route.includes('file-item'))
      const none = await about(version ? '987654321' : randomUUID())
      asked.add(`${method} ${route}`)
      if ((await about(version ? await versionOf(page) : page)) !== none)
        heard.add(`${method} ${route}`)
    }
    const deaf = [...asked].filter((route) => !heard.has(route))
    expect(deaf.filter((route) => !MAINS.some(([at]) => at.test(route)))).toEqual([])
    // A reason nothing needs any more would hide the next route like it.
    expect(MAINS.filter(([at]) => !deaf.some((r) => at.test(r))).map(String)).toEqual([])
  })

  test('of the contract, every operation on pages is the workspace’s, or refused in one', () => {
    const elsewhere = listOperations(loadSpec())
      .filter(({ path }) => /\/document(-version)?(\/|$)/.test(path))
      .map(({ operationId }) => operationId)
      .filter((id) => !WORKSPACE_OPERATIONS.has(id) && !WORKSPACE_REFUSALS.has(id))
    expect(elsewhere.sort()).toEqual(Object.keys(MAINS_OPERATIONS).sort())
  })

  test('a page is checked against the workspace’s own type before it is saved', async () => {
    const at = `${V1}/document-type/${typeKey}`
    const type = JSON.parse((await send('GET', at)).said) as {
      properties: Array<{ alias: string; validation: object }>
    }
    const saved = await send('PUT', at, {
      ...type,
      properties: type.properties.map((p) =>
        p.alias === 'related' ? { ...p, validation: { ...p.validation, mandatory: true } } : p,
      ),
    })
    expect(saved.status, saved.said).toBe(200)
    const id = await make(false)
    const page = {
      documentType: { id: typeKey },
      parent: null,
      template: null,
      values: [],
      variants: [{ culture: null, segment: null, name: 'Only there' }],
    }
    const v11 = V1.replace(/v1$/, 'v1.1')
    for (const [method, path] of [
      ['PUT', `${v11}/document/${id}/validate`],
      ['POST', `${V1}/document/validate`],
    ] as const) {
      const said = await send(method, path, page)
      expect(said.status, `${method}: ${said.said}`).toBe(400)
      expect(said.said).toContain('related')
    }
  })
})
