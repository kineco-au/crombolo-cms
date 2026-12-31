/** Story 1120: which workspace a command works in, in a site's folder and on a hosted one. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { dialectUnderTest } from './support/db.ts'
import { WORKSPACES } from './support/workspace-operations.ts'
import { folder, WAYS, type Way } from './support/workspace-ways.ts'

const IN = (name: string) => ({ CROMBOLO_WORKSPACE: name })

for (const [where, start] of WAYS)
  describe(`the workspace a command works in, ${where} (${dialectUnderTest}, story 1120)`, () => {
    let way: Way
    let page: string
    beforeAll(async () => {
      way = await start()
      page = await way.s.make('document', 'As published')
      for (const name of ['Shop', 'News']) await way.s.opened(name)
    })
    afterAll(() => way.close())

    const names = async () =>
      (await way.s.read<{ items: Array<{ key: string; name: string }> }>(WORKSPACES)).items
    const title = async (workspace?: string) => {
      const key = workspace && (await names()).find((w) => w.name === workspace)?.key
      const { values } = await way.s.read<{ values: Array<{ alias: string; value: unknown }> }>(
        `/document/${page}`,
        key,
      )
      return values.find((v) => v.alias === 'title')?.value
    }
    const update = (to: string, ...rest: string[]) => [
      'content',
      'update',
      page,
      '--set',
      `title=${to}`,
      ...rest,
    ]

    test('the one --workspace names, over the environment’s', async () => {
      const ran = await way.run(update('By flag', '--workspace', 'Shop'), IN('News'))
      expect(ran.code, ran.err).toBe(0)
      expect(ran.out).toContain('"Shop"')
      expect(ran.out + ran.err).not.toContain('CROMBOLO_WORKSPACE')
      expect([await title('Shop'), await title('News'), await title()]).toEqual([
        'By flag',
        'As published',
        'As published',
      ])
    })

    test('the environment’s where no flag names one, and it says so', async () => {
      const ran = await way.run(update('By environment'), IN('News'))
      expect(ran.code, ran.err).toBe(0)
      expect(ran.out).toContain('In the workspace "News", from CROMBOLO_WORKSPACE.')
      expect([await title('News'), await title()]).toEqual(['By environment', 'As published'])
    })

    test('with JSON, it says so on the error stream', async () => {
      const ran = await way.run(update('As JSON', '-o', 'json'), IN('News'))
      expect(ran.code, ran.err).toBe(0)
      expect(ran.err).toContain('In the workspace "News", from CROMBOLO_WORKSPACE.')
      expect(JSON.parse(ran.out)).toMatchObject({ workspace: 'News' })
    })

    test('with neither, a change is refused with both ways to name one', async () => {
      const ran = await way.run(update('In Main'))
      expect(ran.code).toBe(2)
      expect(ran.err).toContain('--workspace')
      expect(ran.err).toContain('CROMBOLO_WORKSPACE')
      expect(ran.err).toContain(`crombolo content update ${page} --set 'title=In Main' `)
      expect(ran.err).toContain('--workspace "My changes" --new')
      expect(await title()).toBe('As published')
    })

    test('a change in main is refused, by flag and by environment', async () => {
      for (const ran of [
        await way.run(update('In Main', '--workspace', 'main')),
        await way.run(update('In Main'), IN('Main')),
      ]) {
        expect(ran.code).toBe(2)
        expect(ran.err).toContain('Main changes only when a workspace is published.')
      }
      expect(await title()).toBe('As published')
    })

    test('a read goes by the same rule, and main names Main', async () => {
      const shop = await way.run(update('Read back', '--workspace', 'Shop'))
      expect(shop.code, shop.err).toBe(0)
      const show = ['content', 'show', page, '-o', 'json']
      const there = await way.run(show, IN('Shop'))
      expect(there.code, there.err).toBe(0)
      expect(there.out).toContain('Read back')
      expect(there.err).toContain('In the workspace "Shop", from CROMBOLO_WORKSPACE.')
      const main = await way.run([...show, '--workspace', 'main'], IN('Shop'))
      expect(main.code, main.err).toBe(0)
      expect(main.out).toContain('As published')
      expect(main.err).not.toContain('CROMBOLO_WORKSPACE')
      const neither = await way.run(show)
      expect(neither.out).toContain('As published')
    })

    test('a list or a search goes by the same rule', async () => {
      const inShop = await way.run(update('Listed there', '--workspace', 'Shop'))
      expect(inShop.code, inShop.err).toBe(0)
      const shop = (await names()).find((w) => w.name === 'Shop')?.key
      const album = await way.s.make('media', 'Album there', null, shop)
      const listed = (out: string) =>
        (JSON.parse(out) as { items: Array<{ id?: string; key?: string }> }).items.map(
          (item) => item.id ?? item.key,
        )
      for (const [args, key] of [
        [['content', 'find', '--where', 'title eq Listed there'], page],
        [['media', 'list'], album],
        [['media', 'find', '--name', 'there'], album],
      ] as const) {
        const json = [...args, '-o', 'json']
        const flag = await way.run([...json, '--workspace', 'Shop'])
        expect(flag.code, flag.err).toBe(0)
        expect(listed(flag.out)).toContain(key)
        expect(flag.err).not.toContain('CROMBOLO_WORKSPACE')
        const environment = await way.run(json, IN('Shop'))
        expect(environment.code, environment.err).toBe(0)
        expect(listed(environment.out)).toContain(key)
        expect(environment.err).toContain('In the workspace "Shop", from CROMBOLO_WORKSPACE.')
        for (const main of [
          await way.run(json),
          await way.run([...json, '--workspace', 'main'], IN('Shop')),
        ]) {
          expect(main.code, main.err).toBe(0)
          expect(listed(main.out)).not.toContain(key)
        }
        const unknown = await way.run([...json, '--workspace', 'Nowhere'])
        expect(unknown.code).toBe(5)
        expect(JSON.parse(unknown.err).error.message).toBe('There is no open workspace "Nowhere".')
      }
    })

    test('one that is not there is refused and not made, and --new makes it', async () => {
      const refused = await way.run(update('Not there', '--workspace', 'Later'))
      expect(refused.code).toBe(5)
      expect(refused.err).toContain('There is no open workspace "Later".')
      expect(refused.err).toContain('--new')
      expect((await names()).map((w) => w.name)).not.toContain('Later')
      const made = await way.run(update('Made', '--workspace', 'Later', '--new'))
      expect(made.code, made.err).toBe(0)
      expect([await title('Later'), await title()]).toEqual(['Made', 'As published'])
      const again = await way.run(update('Again', '--new'), IN('Later'))
      expect(again.code, again.err).toBe(0)
      expect((await names()).filter((w) => w.name === 'Later')).toHaveLength(1)
      expect(await title('Later')).toBe('Again')
    })
  })

describe(`the site's files a workspace has, listed (${dialectUnderTest}, story 1120)`, () => {
  let way: Way
  beforeAll(async () => {
    way = await folder()
    for (const args of [
      ['components', 'new', 'Notice', '--workspace', 'Shop', '--new'],
      ['assets', 'new', 'stylesheet', 'shop.css', '--workspace', 'Shop'],
    ]) {
      const ran = await way.run(args)
      expect(ran.code, ran.out + ran.err).toBe(0)
    }
  })
  afterAll(() => way.close())

  test.each([
    ['components', /(^|\/)notice\.tsx$/i],
    ['assets', /(^|\/)shop\.css$/],
  ] as const)('%s list goes by the same rule', async (topic, file) => {
    const json = [topic, 'list', '-o', 'json']
    const paths = (out: string) =>
      (JSON.parse(out) as { items: Array<{ path: string }> }).items.map((item) => item.path)
    const main = await way.run(json)
    expect(main.code, main.err).toBe(0)
    const flag = await way.run([...json, '--workspace', 'Shop'])
    expect(flag.code, flag.err).toBe(0)
    const more = paths(flag.out).filter((path) => !paths(main.out).includes(path))
    expect(more).toEqual([expect.stringMatching(file)])
    expect(more[0]).not.toContain('..')
    expect(paths(flag.out)).toEqual(expect.arrayContaining(paths(main.out)))
    const environment = await way.run(json, IN('Shop'))
    expect(paths(environment.out)).toEqual(paths(flag.out))
    expect(environment.err).toContain('In the workspace "Shop", from CROMBOLO_WORKSPACE.')
    const named = await way.run([...json, '--workspace', 'main'], IN('Shop'))
    expect(paths(named.out)).toEqual(paths(main.out))
  })

  test('one of somebody else’s is not read by whoever is not signed in', async () => {
    const signedOut = { CROMBOLO_CLI_ACCESS: 'sign-in', CROMBOLO_TOKEN: 'nobody' }
    for (const topic of ['components', 'assets']) {
      const main = await way.run([topic, 'list'], signedOut)
      expect(main.code, main.err).toBe(0)
      const ran = await way.run([topic, 'list', '--workspace', 'Shop'], signedOut)
      expect(ran.code, ran.out).not.toBe(0)
      expect(ran.err).toContain('CROMBOLO_TOKEN')
    }
  })
})
