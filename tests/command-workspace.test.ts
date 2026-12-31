/** Story 1120: which workspace a command works in, in a site's folder and on a hosted one. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { dialectUnderTest } from './support/db.ts'
import { WORKSPACES } from './support/workspace-operations.ts'
import { WAYS, type Way } from './support/workspace-ways.ts'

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
