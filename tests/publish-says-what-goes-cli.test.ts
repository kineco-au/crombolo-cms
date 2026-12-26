/**
 * Story 913: `crombolo workspace publish` says what goes with each deletion, and asks about what is
 * in the recycle bin.
 */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from 'bun:test'
import { V1 } from './support/harness.ts'
import { type HostedContent, hostedContent } from './support/hosted-content.ts'
import { WORKSPACES } from './support/workspace-site.ts'

setDefaultTimeout(300_000)

let site: HostedContent
const keys: Record<string, string> = {}
beforeAll(async () => {
  site = await hostedContent()
  for (const path of ['/Top', '/Top/One', '/Top/One/Two', '/Autumn']) {
    const made = await site.ok('content', 'new', path, '--type', 'contentPage', '-o', 'json')
    keys[path] = (JSON.parse(made.out) as { key: string }).key
  }
  const send = async (method: string, path: string, body: unknown, workspace?: string) => {
    const answer = await site.h.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      body: JSON.stringify(body),
    })
    expect(answer.status, await answer.clone().text()).toBeLessThan(300)
    return answer
  }
  const { key } = (await (await send('POST', WORKSPACES, { name: 'Own' })).json()) as {
    key: string
  }
  const bin = (page: string, workspace?: string) =>
    send('PUT', `${V1}/document/${keys[page]}/move-to-recycle-bin`, {}, workspace)
  await bin('/Top', key)
  await site.ok('content', 'update', '/Autumn', '--set', 'title=Winter', '--workspace', 'Own')
  await bin('/Autumn')
})
afterAll(() => site.close())

test('both are listed by a dry run, refused by name, and accepted by it', async () => {
  const publish = (...more: string[]) => site.run('workspace', 'publish', 'Own', ...more)
  const tried = await publish('--dry-run', '-o', 'json')
  const { toAccept } = JSON.parse(tried.out) as {
    toAccept: Array<Record<string, unknown> & { id: string }>
  }
  const deleted = toAccept.find((one) => one.id === `page-deleted:${keys['/Top']}`)
  expect(deleted).toMatchObject({
    title: 'Top deleted',
    loses: '2 pages go with it',
    pages: 2,
    accept: `page-deleted:${keys['/Top']}@p2.m0.u0.l0`,
    losing: { total: 2, hidden: 0 },
  })
  expect(toAccept.find((one) => one.id === `in-recycle-bin:${keys['/Autumn']}`)).toMatchObject({
    title: 'Autumn is in the recycle bin',
  })
  const refused = await publish('--yes')
  expect(refused.code).not.toBe(0)
  const said = refused.out + refused.err
  expect(said).toContain('with the 2 pages below it. Accept "page-deleted" to go ahead.')
  expect(said).toContain('is in the recycle bin in Main')
  const done = await publish(
    ...['--yes', '--accept-lossy', deleted?.accept as string],
    ...['--accept-lossy', 'in-recycle-bin'],
  )
  expect(done.code, done.out + done.err).toBe(0)
})
