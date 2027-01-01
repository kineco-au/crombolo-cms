/**
 * Story 1264: a command given another site's folder acts on that site, with that site's own
 * settings, each kept in its folder's `.env`.
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { dialectUnderTest } from './support/db.ts'
import { type Settings, type Site, TwoSites } from './support/two-sites.ts'

setDefaultTimeout(120_000)

const REVIEW = `import { workflow } from '@crombolo/crombolo/schema'
import { contentPage } from '../content-types/contentPage.type.ts'

export const review = workflow({
  name: 'Review',
  appliesTo: { contentTypes: [contentPage] },
  publishersMaySkip: false,
  selfApproval: 'allowed',
  stages: [{ alias: 'admin', name: 'Admin', approvers: ['admin'], sendBack: 'editor' }],
})
`

const filesIn = (dir: string): string[] =>
  existsSync(dir)
    ? (readdirSync(dir, { recursive: true }) as string[]).filter((f) =>
        statSync(join(dir, f)).isFile(),
      )
    : []

describe('the database a command acts on is the one its site names', () => {
  let sites: TwoSites
  beforeAll(async () => {
    sites = await new TwoSites().make({ a: {}, b: {} })
    await sites.fill('a')
    await sites.fill('b')
  })
  afterAll(() => sites?.close())

  test('read: `content find` and `workspace list`, by the flag and by CROMBOLO_PROFILE', async () => {
    for (const [args, shell] of [
      [['--profile', 'b'], {}],
      [[], { CROMBOLO_PROFILE: 'b' }],
    ] as Array<[string[], Settings]>) {
      const found = await sites.run('a', ['content', 'find', ...args], shell)
      expect(found.all).toContain('Page b')
      expect(found.all).not.toContain('Page a')
      const listed = await sites.run('a', ['workspace', 'list', ...args], shell)
      expect(listed.all).toContain('Only b')
      expect(listed.all).not.toContain('Only a')
    }
  })

  test('written: a workspace and a page', async () => {
    const before = await sites.holds('a')
    await sites.ok('a', 'workspace', 'open', 'Only through', '--profile', 'b')
    await sites.page('a', 'Page through', 'Only through', '--profile', 'b')
    expect(await sites.holds('a')).toEqual(before)
    const there = await sites.holds('b')
    expect(there.workspaces).toContain('Only through')
    expect(there.pages).toContain('Page through')
  })

  test('written: a file imported, and its change found by `changes send`', async () => {
    const before = await sites.holds('a')
    const file = sites.at('a.tgz')
    await sites.ok('a', 'site', 'export', '--out', file)
    const imported = await sites.ok('a', 'site', 'import', file, '--replace', '--profile', 'b')
    expect(await sites.holds('a')).toEqual(before)
    expect((await sites.holds('b')).pages).toContain('Page a')
    const change = /changes publish ([\w-]+)/.exec(imported)?.[1] as string
    const sent = await sites.run('a', ['changes', 'send', change, '--profile', 'b'])
    expect(sent.all).toContain('No workflow covers')
    expect((await sites.run('a', ['changes', 'send', change])).code).toBe(
      ERROR_KINDS.not_found.exitCode,
    )
    await sites.ok('a', 'changes', 'discard', change, '--yes', '--profile', 'b')
  })

  test('both at once: a workspace pushed, and pulled back', async () => {
    const before = await sites.holds('a')
    await sites.ok('a', 'workspace', 'push', 'Only a', '--to', 'b', '--editable', '--yes')
    expect(await sites.holds('a')).toEqual(before)
    expect((await sites.holds('b')).workspaces).toContain('Only a')
    await sites.page('b', 'Page made there', 'Only a')
    await sites.ok('a', 'workspace', 'pull', 'Only a', '--yes')
    expect((await sites.holds('a')).pages).toContain('Page made there')
  })

  test('`workspace open --from` brings what is published there', async () => {
    const open = ['workspace', 'open', 'Only from b', '--from', 'b', '--yes']
    const waits = await sites.run('a', open)
    expect(waits.all).toContain('1 change(s) from b.example are not published here yet.')
    await sites.ok('a', ...open, '--publish')
    expect((await sites.holds('a')).pages).toContain('Page b')
    expect((await sites.holds('b')).workspaces).toContain('Only from b')
  })

  test('`site deploy` refuses a folder, and reads neither', async () => {
    writeFileSync(sites.at('a', '.gitignore'), '*\n')
    const git = (...args: string[]) => Bun.spawnSync(['git', '-C', sites.at('a'), ...args])
    git('init', '-q')
    const by = ['-c', 'user.name=Ada', '-c', 'user.email=ada@example.com']
    git(...by, 'commit', '-q', '--allow-empty', '-m', 'The site')
    const refused = await sites.run('a', ['site', 'deploy', '--profile', 'b'])
    expect(refused.code).toBe(ERROR_KINDS.usage.exitCode)
    expect(refused.all).toContain('b is a site folder, and this needs a hosted site.')
  })
})

describe('one site copied over another', () => {
  let sites: TwoSites
  beforeAll(async () => {
    sites = await new TwoSites().make({ a: {}, b: {} })
    await sites.fill('a')
    await sites.fill('b')
  })
  afterAll(() => sites?.close())

  test('`push --to` puts this site there, and leaves this one', async () => {
    const before = await sites.holds('a')
    await sites.ok('a', 'push', '--to', 'b', '--yes', '--backup-taken')
    expect(await sites.holds('a')).toEqual(before)
    expect((await sites.holds('b')).pages).toContain('Page a')
  })

  test('`pull --from` brings that site here', async () => {
    await sites.page('b', 'Page later', 'Later')
    await sites.ok('b', 'workspace', 'publish', 'Later', '--yes')
    await sites.ok('a', 'pull', '--from', 'b', '--yes', '--backup-taken')
    expect((await sites.holds('a')).pages).toContain('Page later')
  })
})

describe('two folders with one database', () => {
  test('are not copied over each other, and no workspace is sent between them', async () => {
    const sites = await new TwoSites().make({ a: {}, b: {} })
    try {
      await sites.fill('a')
      const shared = readFileSync(sites.at('a', '.env'), 'utf8')
      writeFileSync(sites.at('b', '.env'), shared)
      const before = await sites.holds('a')
      for (const args of [
        ['push', '--to', 'b', '--yes', '--backup-taken'],
        ['workspace', 'push', 'Only a', '--to', 'b', '--yes'],
        ['workspace', 'pull', 'Only a', '--from', 'b', '--yes'],
        ['workspace', 'pull', '--from', 'b', '--yes'],
        ['workspace', 'open', 'Only new', '--from', 'b', '--yes'],
      ]) {
        const refused = await sites.run('a', args)
        expect(refused.code, refused.all).toBe(ERROR_KINDS.refused.exitCode)
        expect(refused.all).toContain('keep their content in the same database')
      }
      expect(await sites.holds('a')).toEqual(before)
    } finally {
      sites.close()
    }
  })
})

describe('the other settings are the named site’s too', () => {
  let sites: TwoSites
  const mail: Array<{ to: string; url: string }> = []
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      mail.push({ to: await request.text(), url: new URL(request.url).pathname })
      return Response.json({ id: 'sent' })
    },
  })
  const settings = (site: Site): Settings => ({
    CROMBOLO_MEDIA_DIR: sites.at(site, 'its-files'),
    CROMBOLO_APPLICATION_URL: `https://${site}.example`,
    CROMBOLO_EMAIL_PROVIDER: 'custom',
    CROMBOLO_EMAIL_URL: `http://127.0.0.1:${server.port}/${site}`,
    CROMBOLO_EMAIL_API_KEY: 'key',
    CROMBOLO_EMAIL_FROM: `no-reply@${site}.example`,
  })
  beforeAll(async () => {
    sites = new TwoSites()
    await sites.make({ a: settings('a'), b: settings('b') })
    await sites.fill('a')
    await sites.fill('b')
  })
  afterAll(() => {
    server.stop(true)
    sites?.close()
  })

  test('where its media is kept', async () => {
    writeFileSync(sites.at('a', 'note.txt'), 'a note')
    const before = filesIn(sites.at('a', 'its-files'))
    const args = ['media', 'import', 'note.txt', '--workspace', 'Files', '--new']
    await sites.ok('a', ...args, '--profile', 'b')
    expect(filesIn(sites.at('a', 'its-files'))).toEqual(before)
    expect(filesIn(sites.at('b', 'its-files')).length).toBeGreaterThan(0)
  })

  test('its address', async () => {
    const args = ['users', 'invite', 'ada@example.com', '--group', 'editor', '--profile', 'b']
    const invited = await sites.ok('a', ...args)
    expect(invited).toContain('https://b.example/')
    expect(invited).not.toContain('a.example')
  })

  test('its e-mail', async () => {
    writeFileSync(
      sites.at('b', 'crombolo.config.ts'),
      "export default { siteName: 'b.example', members: { resetPasswordPage: '/set-password' } }\n",
    )
    await sites.ok('b', 'members', 'new', 'sam@example.com', '--type', 'member')
    mail.length = 0
    await sites.ok('a', 'members', 'reset-password', 'sam@example.com', '--profile', 'b')
    expect(mail.map((m) => m.url)).toEqual(['/b'])
  })

  test('its content locked, and not this one’s', async () => {
    const add = (site: Site, ...more: string[]) =>
      sites.run(site, ['workspace', 'open', 'Only where unlocked', ...more])
    try {
      sites.env('b', { ...settings('b'), CROMBOLO_CONTENT: 'locked' })
      const there = await add('b')
      expect(there.code).not.toBe(0)
      expect((await add('a', '--profile', 'b')).code).toBe(there.code)
      sites.env('b', settings('b'))
      sites.env('a', { ...settings('a'), CROMBOLO_CONTENT: 'locked' })
      expect((await add('a', '--profile', 'b')).code).toBe(0)
    } finally {
      for (const site of ['a', 'b'] as const) sites.env(site, settings(site))
    }
  })

  test('its workflows turned off, and not this one’s', async () => {
    mkdirSync(sites.at('b', 'components/workflows'), { recursive: true })
    writeFileSync(sites.at('b', 'components/workflows/review.ts'), REVIEW)
    await sites.ok('b', 'types', 'sync')
    const published = async (workspace: string) => {
      await sites.page('b', `Page ${workspace}`, workspace)
      return (await sites.run('a', ['workspace', 'publish', workspace, '--yes', '--profile', 'b']))
        .code
    }
    try {
      sites.env('b', { ...settings('b'), CROMBOLO_WORKFLOWS: 'false' })
      expect(await published('Unreviewed')).toBe(0)
      sites.env('b', settings('b'))
      sites.env('a', { ...settings('a'), CROMBOLO_WORKFLOWS: 'false' })
      expect(await published('Reviewed')).not.toBe(0)
    } finally {
      for (const site of ['a', 'b'] as const) sites.env(site, settings(site))
    }
  })
})

describe('a database or a secret that only the shell names', () => {
  const secret = 'a-secret-only-the-shell-has-and-no-folder-gives'
  const refused = ERROR_KINDS.refused.exitCode
  let sites: TwoSites
  const shellsDatabase = (): Settings =>
    dialectUnderTest === 'postgres'
      ? { CROMBOLO_POSTGRES_URL: `${sites.database('a')}_shell` }
      : { CROMBOLO_SQLITE_FILE: sites.at('shared.db') }

  beforeAll(async () => {
    sites = await new TwoSites({ named: false }).make({ a: {}, b: {} })
    await sites.fill('a')
    await sites.fill('b')
    if (dialectUnderTest === 'postgres') writeFileSync(sites.at('b', '.env'), '')
  })
  afterAll(() => sites?.close())

  test.each([
    ['workspace list', ['workspace', 'list', '--profile', 'b']],
    ['push', ['push', '--to', 'b', '--yes']],
    ['pull', ['pull', '--from', 'b', '--yes']],
    ['workspace push', ['workspace', 'push', 'Only a', '--to', 'b', '--yes']],
    ['workspace pull', ['workspace', 'pull', '--from', 'b', '--yes']],
    ['workspace open', ['workspace', 'open', 'New', '--from', 'b', '--yes']],
    ['workspace diff', ['workspace', 'diff', 'Only a', '--against', 'production', '--to', 'b']],
  ])('%s is refused where another folder is given, before either is read', async (_name, args) => {
    // This site's own file would fail as it is read, so a refusal in words came before it.
    writeFileSync(sites.at('a', 'crombolo.config.ts'), "throw new Error('a was read')\n")
    try {
      for (const shell of [shellsDatabase(), { CROMBOLO_SECRET_KEY: secret }]) {
        const ran = await sites.run('a', args, shell)
        expect(ran.code, ran.all).toBe(refused)
        expect(ran.all).toContain(`${Object.keys(shell)[0]} is set in the shell`)
        expect(ran.all).toContain(sites.at('b'))
        expect(ran.all).not.toContain(secret)
        expect(ran.all).not.toContain('was read')
      }
    } finally {
      writeFileSync(
        sites.at('a', 'crombolo.config.ts'),
        "export default { siteName: 'a.example' }\n",
      )
    }
  })

  test('by CROMBOLO_PROFILE too', async () => {
    const shell = { CROMBOLO_PROFILE: 'b', ...shellsDatabase() }
    expect((await sites.run('a', ['content', 'find'], shell)).code).toBe(refused)
  })

  test('is taken where the folder given sets the same, and where no other folder is given', async () => {
    const own = shellsDatabase()
    const here = await sites.run('a', ['workspace', 'list'], {
      ...own,
      CROMBOLO_SECRET_KEY: secret,
    })
    expect(here.all).not.toContain('is set in the shell')
    const itself = await sites.run('a', ['content', 'find', '--profile', 'a'], {
      CROMBOLO_SECRET_KEY: secret,
    })
    expect(itself.code, itself.all).toBe(0)
    sites.env('b', { CROMBOLO_SECRET_KEY: secret })
    const same = await sites.run('a', ['content', 'find', '--profile', 'b'], {
      CROMBOLO_SECRET_KEY: secret,
    })
    expect(same.all).toContain('Page b')
  })

  test('another variable of the shell’s holds for both, as before', async () => {
    sites.env('b', {})
    const ran = await sites.run('a', ['content', 'find', '--profile', 'b'], {
      CROMBOLO_PUBLIC_URL: 'https://shell.example',
    })
    expect(ran.all).toContain('Page b')
  })
})

describe('a site whose own folder doesn’t say, and nothing in the shell', () => {
  let sites: TwoSites
  beforeAll(async () => {
    sites = await new TwoSites().make({ a: { CROMBOLO_SECRET_KEY: 'x'.repeat(40) }, b: {} })
    await sites.fill('a')
  })
  afterAll(() => sites?.close())

  test('its database is the one it would find in its own folder, and never this one’s', async () => {
    writeFileSync(
      sites.at('b', '.env'),
      dialectUnderTest === 'postgres' ? 'CROMBOLO_DB=postgres\n' : '',
    )
    const there = await sites.run('b', ['content', 'find'])
    const given = await sites.run('a', ['content', 'find', '--profile', 'b'])
    expect(given.all).not.toContain('Page a')
    expect(given.code, given.all).toBe(there.code)
    if (dialectUnderTest === 'postgres') {
      expect(given.code).not.toBe(0)
      expect(given.all).toContain('no connection string')
    } else expect(existsSync(sites.at('b', 'crombolo.sqlite'))).toBe(true)
  })

  test('with no secret key, what needs one says so', async () => {
    sites.env('b', {})
    await sites.ok('b', 'types', 'sync')
    const ran = await sites.run(
      'a',
      [
        ...['webhooks', 'new', 'Hook', '--url', 'https://example.com/hook'],
        ...['--event', 'Crombolo.ContentPublish', '--secret-header', 'X-Key', '--profile', 'b'],
      ],
      {},
      'abc123\n',
    )
    expect(ran.code, ran.all).not.toBe(0)
    expect(ran.all).toContain('CROMBOLO_SECRET_KEY')
    expect(await sites.rows('b', 'SELECT headers FROM webhook')).toEqual([])
  })
})
