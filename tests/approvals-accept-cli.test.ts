/**
 * Story 842 from the command line: a workspace that takes a field away is sent without
 * accepting it, and `approvals show`, `mark` and `approve --accept` list and accept it, in the
 * site's own folder and with `--profile`, in words and in JSON. Story 849: so is what is said
 * of its rejection, with `workspace comments` and `workspace comment`.
 */

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository, UserGroupRepository } from '@crombolo/data'
import { CliError, ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { itemsAccepted } from '../packages/cli/src/support/accept.ts'
import { losingLines } from '../packages/cli/src/support/losses.ts'
import type { WorkSite } from '../packages/cli/src/support/work-site.ts'
import { needsLosses } from '../packages/cli/src/support/workspace-requests.ts'
import { aboutMain } from './support/about-main.ts'
import { commandBeside } from './support/command.ts'
import { ADMIN, BACKOFFICE, type Harness, signInAsGroup, V1 } from './support/harness.ts'
import {
  keepSignIn,
  type LocalSite,
  localSite,
  serveSite,
  sessionFor,
} from './support/local-site.ts'
import { writeFiles } from './support/schema-files.ts'

const API = `${BACKOFFICE}/crombolo/api`
const LEGAL = 'legal@example.com'
const SUMMARY = 'property-retired:policy.summary'

const type = (alias: string, name: string) =>
  `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const ${alias} = pageType({
  name: '${name}',
  allowAtRoot: true,
  get allowChildren() {
    return [${alias}]
  },
  properties: {
    title: { type: textstring, name: 'Title' },
    summary: { type: textstring, name: 'Summary' },
  },
})
`

const WORKFLOW = `import { workflow } from '@crombolo/crombolo/schema'
import { policy } from '../../components/content-types/policy.type.ts'

export const policySignOff = workflow({
  name: 'Policy sign-off',
  appliesTo: { contentTypes: [policy] },
  publishersMaySkip: true,
  stages: [{ alias: 'legal', name: 'Legal', approvers: ['legal'], sendBack: 'editor' }],
})
`

describe('what a workspace takes away, from the command line (story 842)', () => {
  let here: LocalSite
  let h: Harness
  let listening: ReturnType<typeof Bun.serve>
  let pages: string[]
  let typeKey: string

  beforeAll(async () => {
    here = localSite('approvals-accept-cli')
    writeFiles(here.dir, {
      'components/content-types/policy.type.ts': type('policy', 'Policy'),
      'components/workflows/policySignOff.ts': WORKFLOW,
    })
    h = await serveSite(
      here,
      {
        workspaces: true,
        schemaWritable: true,
        remote: {
          enabled: true,
          environment: 'production',
          protected: false,
          approvals: false,
          maxUploadBytes: 1024 ** 2,
          access: 'content',
        },
      },
      { asBefore669: true },
      { eachPublished: true },
    )
    listening = Bun.serve({ port: 0, fetch: (request) => h.server.fetch(request) })
    mkdirSync(join(here.dir, 'elsewhere'))
    writeFileSync(
      join(here.dir, 'profiles'),
      `[prod]\nurl = "http://localhost:${listening.port}"\n`,
    )
    const groups = new UserGroupRepository(h.server.db)
    const writer = (await groups.byAlias('writer')) as NonNullable<
      Awaited<ReturnType<typeof groups.byAlias>>
    >
    await groups.save({
      ...writer,
      key: crypto.randomUUID(),
      alias: 'legal',
      name: 'legal',
      sections: [...writer.sections],
    })
    await signInAsGroup(h, 'legal', LEGAL)
    typeKey = (await new ContentTypeRepository(h.server.db).byAlias('policy'))?.key as string
    pages = []
    for (const name of ['One', 'Two', 'Three']) {
      if (name === 'Three') aboutMain('1123')
      const made = await h.post(`${V1}/document`, {
        documentType: { id: typeKey },
        template: null,
        parent: null,
        values: [{ alias: 'summary', culture: null, segment: null, value: name }],
        variants: [{ culture: null, segment: null, name }],
      })
      expect(made.status, await made.clone().text()).toBe(201)
      const key = made.headers.get('umb-generated-resource') as string
      pages.push(key)
      if (name === 'Three') continue
      const published = await h.put(`${V1}/document/${key}/publish`, {
        publishSchedules: [{ culture: null }],
      })
      expect(published.status, await published.clone().text()).toBe(200)
    }
  }, 60_000)
  afterAll(async () => {
    await listening?.stop(true)
    await h?.db.close()
    rmSync(here.dir, { recursive: true, force: true })
  })

  /** A workspace that changes One and takes the summary from every policy. */
  const taking = async (name: string) => {
    const opened = await h.post(`${API}/workspaces`, { name })
    const { key } = (await opened.json()) as { key: string }
    const save = async (path: string, change: (own: Record<string, unknown>) => unknown) => {
      const headers = { 'content-type': 'application/json', 'crombolo-workspace': key }
      const own = (await (await h.call(path, { method: 'GET', headers })).json()) as Record<
        string,
        unknown
      >
      const saved = await h.call(path, {
        method: 'PUT',
        headers,
        body: JSON.stringify(change(own)),
      })
      expect(saved.status, await saved.clone().text()).toBe(200)
    }
    await save(`${V1}/document/${pages[0]}`, () => ({
      template: null,
      values: [{ alias: 'title', culture: null, segment: null, value: name }],
      variants: [{ culture: null, segment: null, name: 'One' }],
    }))
    await save(`${V1}/document-type/${typeKey}`, (own) => ({
      ...own,
      properties: (own.properties as Array<{ alias: string }>).filter((p) => p.alias !== 'summary'),
    }))
  }

  // Not waited for in step: the server a profile reaches is in this process.
  const inFolder = async (login: string, ...args: string[]) => {
    await keepSignIn(here, await sessionFor(here, login))
    return commandBeside(args, {
      cwd: here.dir,
      env: here.env({ CROMBOLO_WORKSPACES: 'true', CROMBOLO_CLI_ACCESS: 'sign-in' }),
    })
  }
  const byProfile = async (login: string, ...args: string[]) =>
    commandBeside([...args, '--profile', 'prod'], {
      cwd: join(here.dir, 'elsewhere'),
      env: {
        ...process.env,
        CROMBOLO_PROFILES_FILE: join(here.dir, 'profiles'),
        CROMBOLO_TOKEN: (await sessionFor(here, login)).accessToken,
      },
    })

  for (const [where, run, name] of [
    ["in the site's own folder", inFolder, 'Tidy here'],
    ['with --profile', byProfile, 'Tidy there'],
  ] as const)
    test(`it is sent, listed, answered and accepted ${where}`, async () => {
      await taking(name)
      const json = async (login: string, ...args: string[]) => {
        const done = await run(login, ...args, '-o', 'json')
        expect(done.code, done.out + done.err).toBe(0)
        return JSON.parse(done.out)
      }
      const LOST = '3 pages lose their summary, 1 edited'
      const losing = {
        total: 3,
        hidden: 0,
        items: [
          { name: 'One', does: 'edited', was: null },
          { name: 'Two', does: null, was: null },
          { name: 'Three', does: null, was: 'never-published' },
        ],
      }

      const checked = await run(ADMIN.username, 'workspace', 'send', name, '--dry-run')
      expect(checked.code, checked.out + checked.err).toBe(0)
      expect(checked.out).toContain('For an approver to accept')
      expect(checked.out).toContain(`Summary removed from Policy  ${LOST}`)
      expect(checked.out).toContain('One  Edited')
      expect(checked.out).toContain('Three  Never published')
      const sent = await json(ADMIN.username, 'workspace', 'send', name)
      expect(sent).toMatchObject({
        state: 'waiting',
        toAccept: [{ id: SUMMARY, loses: LOST, accepted: null, losing }],
      })

      const shown = await run(LEGAL, 'approvals', 'show', name)
      expect(shown.code, shown.out + shown.err).toBe(0)
      expect(shown.out).toContain('To accept  1 still to accept')
      expect(shown.out).toContain('One  Edited')
      expect(await json(LEGAL, 'approvals', 'show', name)).toMatchObject({
        stillToAccept: 1,
        toAccept: [{ id: SUMMARY, title: 'Summary removed from Policy', losing }],
      })

      const refused = await run(LEGAL, 'approvals', 'approve', name)
      expect(refused.code).toBe(ERROR_KINDS.conflict.exitCode)
      expect(refused.err).toContain('1 still to accept')
      expect(refused.err).toContain(SUMMARY)
      const asJson = await run(LEGAL, 'approvals', 'approve', name, '-o', 'json')
      const { error } = JSON.parse(asJson.err.trim().split('\n').at(-1) as string) as {
        error: { message: string; details: string[] }
      }
      expect(error.message).toContain('1 still to accept')
      expect(error.details.join()).toContain(`Accept "${SUMMARY}"`)

      expect(await json(LEGAL, 'approvals', 'mark', name, SUMMARY, '--reject')).toMatchObject({
        rejected: 1,
        toAccept: [{ mine: 'rejected' }],
      })
      const TITLE = 'Summary removed from Policy'
      expect(await json(ADMIN.username, 'workspace', 'comments', name)).toMatchObject({
        mayReply: true,
        threads: [],
        rejected: [{ kind: 'loss', key: SUMMARY, name: TITLE }],
      })
      const none = await run(ADMIN.username, 'workspace', 'comments', name)
      expect(none.out).toContain(`${TITLE}  Rejected, no comments`)
      const never = await run(ADMIN.username, 'workspace', 'comment', name, 'One', '--text', 'x')
      expect(never.code).toBe(ERROR_KINDS.not_found.exitCode)
      expect(never.err).toContain('Nothing called "One" was rejected in this workspace.')
      const asked = await run(
        ADMIN.username,
        ...['workspace', 'comment', name, TITLE, '--text', 'Why keep it?'],
      )
      expect(asked.code, asked.err).toBe(0)
      expect(asked.out).toContain('Why keep it?')
      expect((await run(LEGAL, 'inbox')).out).toContain(`${TITLE} in ${name}`)
      await json(LEGAL, 'approvals', 'mark', name, SUMMARY, '--reject', '--note', 'It is shown')
      const { thread } = await json(
        ADMIN.username,
        ...['workspace', 'comment', name, SUMMARY, '--text', 'Not any more'],
      )
      expect(thread).toMatchObject({
        item: { kind: 'loss', key: SUMMARY, name: TITLE },
        rejection: true,
        comments: [{ text: 'Why keep it?' }, { text: 'It is shown' }, { text: 'Not any more' }],
      })
      const resolving = await run(LEGAL, 'content', 'comment', 'resolve', thread.id)
      expect(resolving.code).not.toBe(0)
      expect(resolving.err).toContain('A rejection is resolved by accepting the item.')

      const marked = await run(LEGAL, 'approvals', 'mark', name, SUMMARY, '--accept')
      expect(marked.out).toContain('Accepted by')
      expect(await json(LEGAL, 'workspace', 'comments', name, '--open')).toMatchObject({
        open: 0,
        threads: [],
      })
      if (where === 'with --profile') {
        const done = await run(LEGAL, 'approvals', 'approve', name)
        expect(done.code, done.out + done.err).toBe(0)
        expect(done.out).toContain('approved and published')
        const kept = await run(LEGAL, 'workspace', 'comments', name)
        expect(kept.out).toContain('Not any more')
        expect(await json(LEGAL, 'workspace', 'comments', name)).toMatchObject({
          mayReply: false,
          threads: [{ id: thread.id }],
        })
        return
      }
      // Taken back, and accepted as it is approved; the other test publishes the same change.
      const back = await run(LEGAL, 'approvals', 'send-back', name)
      expect(back.code, back.err).toBe(0)
      const again = await taking('Again').then(() =>
        json(ADMIN.username, 'workspace', 'send', 'Again'),
      )
      expect(again.state).toBe('waiting')
      expect(
        await json(
          LEGAL,
          'approvals',
          'approve',
          'Again',
          '--accept',
          'property-retired',
          '--hold',
        ),
      ).toMatchObject({ state: 'approved' })
    }, 120_000)

  test('a deletion is approved as it was shown, with what goes with it (story 925)', async () => {
    const add = async (name: string, parent: string | null) => {
      const made = await h.post(`${V1}/document`, {
        documentType: { id: typeKey },
        template: null,
        parent: parent ? { id: parent } : null,
        values: [],
        variants: [{ culture: null, segment: null, name }],
      })
      expect(made.status, await made.clone().text()).toBe(201)
      return made.headers.get('umb-generated-resource') as string
    }
    const top = await add('Old policies', null)
    await add('Older', top)
    const { key } = (await (await h.post(`${API}/workspaces`, { name: 'Clear out' })).json()) as {
      key: string
    }
    const gone = await h.call(`${V1}/document/${top}/move-to-recycle-bin`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'crombolo-workspace': key },
      body: '{}',
    })
    expect(gone.status, await gone.clone().text()).toBe(200)
    const sent = await h.post(`${API}/workspaces/${key}/send`, {})
    expect(sent.status, await sent.clone().text()).toBe(201)

    const GOES = 'Old policies  Deleted  1 page goes with it'
    const shown = await inFolder(LEGAL, 'approvals', 'show', 'Clear out')
    expect(shown.out).toContain(GOES)
    const none = `page-deleted:${top}@p0.m0.u0.l0`
    const refused = await inFolder(LEGAL, 'approvals', 'approve', 'Clear out', '--accept', none)
    expect(refused.code).toBe(ERROR_KINDS.conflict.exitCode)
    expect(refused.err).toContain('has changed since you looked. Now 1 page goes with it.')
    const done = await byProfile(LEGAL, 'approvals', 'approve', 'Clear out')
    expect(done.code, done.err).toBe(0)
    expect(done.out).toContain(GOES)
    expect(done.out).toContain('approved and published')
  }, 120_000)

  test('an older site, reached with --profile, is said to need a newer crombolo', async () => {
    const older = Bun.serve({
      port: 0,
      async fetch(request) {
        const answer = await h.server.fetch(request)
        const text = await answer.text()
        return new Response(text.replace('"workspace-comments",', ''), answer)
      },
    })
    try {
      const profiles = join(here.dir, 'older')
      writeFileSync(profiles, `[prod]\nurl = "http://localhost:${older.port}"\n`)
      for (const args of [
        ['comments', 'Any'],
        ['comment', 'Any', 'One', '--text', 'x'],
      ]) {
        const refused = await commandBeside(['workspace', ...args, '--profile', 'prod'], {
          cwd: join(here.dir, 'elsewhere'),
          env: {
            ...process.env,
            CROMBOLO_PROFILES_FILE: profiles,
            CROMBOLO_TOKEN: (await sessionFor(here, LEGAL)).accessToken,
          },
        })
        expect(refused.code, refused.out).toBe(ERROR_KINDS.refused.exitCode)
        expect(refused.err).toContain('This site needs a newer crombolo for comments')
      }
    } finally {
      await older.stop(true)
    }
  }, 60_000)

  test('a site that does not know it refuses, and --accept scheduled still means what it did', () => {
    expect(itemsAccepted(['scheduled', SUMMARY])).toEqual([SUMMARY])
    expect(itemsAccepted(undefined)).toEqual([])
    const site = (offers: boolean) => ({ site: 'prod', offers: () => offers }) as never as WorkSite
    expect(() => needsLosses(site(false))).toThrow(CliError)
    expect(() => needsLosses(site(true))).not.toThrow()
  })

  test('a long list is cut short, and pages that may not be opened are counted', () => {
    const items = Array.from({ length: 30 }, (_, n) => ({
      key: String(n),
      name: `Page ${n}`,
      where: ['Home', 'Menus'],
      does: n === 0 ? ('taken-down' as const) : null,
      was: n === 1 ? ('in-recycle-bin' as const) : null,
    }))
    const lines = losingLines({ total: 34, hidden: 4, items }, '')
    expect(lines).toHaveLength(22)
    expect(lines[0]).toBe('Page 0  Home › Menus  Taken down')
    expect(lines[1]).toBe('Page 1  Home › Menus  In the recycle bin')
    expect(lines.slice(-2)).toEqual(['10 more', '4 you can’t open'])
  })
})
