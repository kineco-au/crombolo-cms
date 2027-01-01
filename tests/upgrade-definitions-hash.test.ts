/**
 * Story 539: a 0.92 site's stored schema hash took in its types' template lines and its
 * forms' `[[workflow]]`, which 0.93 dropped and renamed. `upgrade definitions` records the
 * hash 0.92 took and the converted one in `schema.ts`, and a production upgrade takes a
 * database at the first as holding the definitions while the files hash to the second.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { currentSchemaState, updateSchemaStateHash } from '@crombolo/data'
import { hashSchemaSet, loadSchemaDirectory, setupText, storedByEarlier } from '@crombolo/schema'
import { bootstrapDatabase, syncSchemaDirectory } from '@crombolo/server'
import { planConversion } from '../packages/cli/src/support/upgrade-definitions.ts'
import { cli, localSite } from './support/local-site.ts'

/**
 * A 0.92 site with a type on two templates and a form with a workflow. `WAS` is what
 * 0.92's own `hashSchemaSet` gives it, taken by running the v0.92.0 tag on these files.
 */
const OLD_SITE: Record<string, string> = {
  'schema/schema.toml': '[schema]\nversion = "1.0.0"\n',
  'schema/languages.toml':
    '[[language]]\niso = "en-US"\nname = "English (United States)"\ndefault = true\nmandatory = true\n',
  'schema/content-types/home-page.toml':
    '[content-type]\nalias = "homePage"\nname = "Home page"\nallow-at-root = true\ncomponents = ["pages/homePage", "pages/homeAlt"]\ndefault-component = "pages/homePage"\n\n[[property]]\nalias = "heading"\nname = "Heading"\ntype = "textstring"\n',
  'schema/content-types/plain.toml':
    '[content-type]\nalias = "plain"\nname = "Plain"\n\n[[property]]\nalias = "title"\nname = "Title"\ntype = "textstring"\n',
  'schema/forms/contact-us.toml':
    '[form]\nkey = "0539a000-0000-4000-8000-000000000001"\nalias = "contactUs"\nname = "Contact us"\n\n[[page]]\n\n  [[page.group]]\n\n    [[page.group.field]]\n    alias = "email"\n    type = "email"\n    caption = "Email address"\n    mandatory = true\n\n[[workflow]]\ntype = "sendEmail"\nname = "Tell the team"\n\n  [workflow.settings]\n  to = "enquiries@example.com"\n  subject = "Contact from {email}"\n',
  'components/pages/homePage.tsx':
    'export default function Page() {\n  return <html><body>home</body></html>\n}\n',
  'components/pages/homeAlt.tsx':
    'export default function Page() {\n  return <html><body>alt</body></html>\n}\n',
}
const WAS = '11aa61db6218d64064cf69d864fbd09daa2ee53f693ee672f081450868098ad1'
/** Of the converted definitions without the form, which is no definition since 0.109.0. */
const NOW = '00436e0f7e621c7752b85f98cd001078048a11adeaeff6907b7cf3914b420f75'

/** Only the plain type: 0.92 hashed it as this release does (also taken from v0.92.0). */
const PLAIN = ['schema/schema.toml', 'schema/languages.toml', 'schema/content-types/plain.toml']
const PLAIN_HASH = 'd1070b7f468d948216af5ba3977717706f342ba3c7d4182ba64c765c9a8d4f3d'

const made: string[] = []
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function oldSite(only?: readonly string[]) {
  const local = localSite('upgrade-hash-092')
  made.push(local.dir)
  rmSync(join(local.dir, 'schema', 'schema.ts'))
  for (const [path, text] of Object.entries(OLD_SITE)) {
    if (only && !only.includes(path)) continue
    mkdirSync(dirname(join(local.dir, path)), { recursive: true })
    writeFileSync(join(local.dir, path), text)
  }
  const dirs = {
    siteDir: local.dir,
    schemaDir: join(local.dir, 'schema'),
    componentsDir: join(local.dir, 'components'),
  }
  return { local, dirs }
}

const PRODUCTION = { NODE_ENV: 'production' }

const WITHOUT_FORM = Object.keys(OLD_SITE).filter((path) => !path.startsWith('schema/forms/'))

/**
 * The site converted, and its database as 0.92 left it: synced, at the hash 0.92 took. A site with a
 * form is converted once more, which raises its version (story 751).
 */
async function convertedOn092Database() {
  const site = oldSite(WITHOUT_FORM)
  const { upgradedFrom } = planConversion(site.dirs).report
  if (!upgradedFrom) throw new Error('Nothing 0.92 hashed otherwise.')
  const converted = cli(site.local, ['upgrade', 'definitions'])
  expect(converted.code, converted.out + converted.err).toBe(0)
  const { db } = await bootstrapDatabase(site.local.config)
  try {
    await syncSchemaDirectory(db, site.local.config, { nodeId: 'test', revision: '0' })
    await updateSchemaStateHash(db, (await currentSchemaState(db)).id, upgradedFrom.hash)
  } finally {
    await db.close()
  }
  return { ...site, was: upgradedFrom.hash, now: upgradedFrom.to }
}

const storedHash = async (site: ReturnType<typeof oldSite>) => {
  const { db } = await bootstrapDatabase(site.local.config)
  try {
    return (await currentSchemaState(db)).hash
  } finally {
    await db.close()
  }
}

describe('the hash 0.92 took, recorded at conversion (story 539)', () => {
  test('is the one 0.92 took, beside the converted one, in schema.ts', () => {
    const { dirs } = oldSite()
    const plan = planConversion(dirs)
    expect(plan.report.upgradedFrom).toEqual({ hash: WAS, to: NOW })
    const settings = plan.writes.get(join(dirs.schemaDir, 'schema.ts')) ?? ''
    expect(settings).toContain(`hash: '${WAS}'`)
    expect(settings).toContain(`to: '${NOW}'`)
  })

  test('is not recorded where 0.92 hashed the definitions as this release does', () => {
    const { dirs } = oldSite(PLAIN)
    const plan = planConversion(dirs)
    expect(plan.hash.before).toBe(PLAIN_HASH)
    expect(plan.report.upgradedFrom).toBeUndefined()
    expect(plan.writes.get(join(dirs.schemaDir, 'schema.ts'))).not.toContain('upgradedFrom')
  })

  test('reads back from schema.ts, outside the hash, and a malformed one is refused', () => {
    const { local, dirs } = oldSite()
    expect(cli(local, ['upgrade', 'definitions']).code).toBe(0)
    const loaded = loadSchemaDirectory(dirs.schemaDir, { componentsDir: dirs.componentsDir })
    expect(loaded.problems).toEqual([])
    expect(loaded.set.upgradedFrom).toEqual({ hash: WAS, to: NOW })
    expect(hashSchemaSet(loaded.set)).toBe(NOW)
    expect(storedByEarlier(WAS, loaded)).toBe(true)
    expect(storedByEarlier(NOW, loaded)).toBe(false)

    const file = join(dirs.schemaDir, 'schema.ts')
    writeFileSync(file, readFileSync(file, 'utf8').replace(WAS, 'not-a-hash'))
    const bad = loadSchemaDirectory(dirs.schemaDir, { componentsDir: dirs.componentsDir })
    expect(bad.problems.map((p) => p.message).join('\n')).toContain('is not a schema hash')
  })
})

describe('the record in schema.ts, saved over (story 539)', () => {
  test('a save at the same version keeps it, and a new version leaves it behind', () => {
    const file = '/site/schema/schema.ts'
    const places = { schemaDir: '/site/schema' }
    const upgradedFrom = { hash: WAS, to: NOW }
    const written = setupText(
      file,
      undefined,
      { kind: 'site', settings: { version: '1.0.0', upgradedFrom } },
      places,
    )
    const saved = setupText(
      file,
      written,
      { kind: 'site', settings: { version: '1.0.0', urls: { hideTopLevel: false }, upgradedFrom } },
      places,
    )
    expect(saved).toContain('hideTopLevel: false')
    expect(saved).toContain(`hash: '${WAS}'`)
    const raised = setupText(file, saved, { kind: 'site', settings: { version: '1.1.0' } }, places)
    expect(raised).toContain("version: '1.1.0'")
    expect(raised).not.toContain('upgradedFrom')
  })
})

describe('a production upgrade of a database 0.92 synced (story 539)', () => {
  test('is not refused: the check agrees, and the state takes the hash of the files', async () => {
    const site = await convertedOn092Database()
    const check = cli(site.local, ['upgrade', 'check'], PRODUCTION)
    expect(check.code, check.out + check.err).toBe(0)
    expect(check.out + check.err).not.toContain('but their version is still')

    const run = cli(site.local, ['upgrade', '--backup-taken'], PRODUCTION)
    expect(run.code, run.out + run.err).toBe(0)
    expect(await storedHash(site)).toBe(site.now)

    // And from then on, without the record as well.
    const file = join(site.dirs.schemaDir, 'schema.ts')
    writeFileSync(file, readFileSync(file, 'utf8').replace(/ {2}upgradedFrom: \{[^}]*\},\n/, ''))
    expect(readFileSync(file, 'utf8')).not.toContain('upgradedFrom')
    const again = cli(site.local, ['upgrade', '--backup-taken'], PRODUCTION)
    expect(again.code, again.out + again.err).toBe(0)
  }, 120_000)

  test('a change made after the conversion is still refused without a new version', async () => {
    const site = await convertedOn092Database()
    const file = join(site.dirs.componentsDir, 'content-types', 'plain.type.ts')
    writeFileSync(file, readFileSync(file, 'utf8').replace("name: 'Plain'", "name: 'Simple'"))
    const check = cli(site.local, ['upgrade', 'check'], PRODUCTION)
    expect(check.out + check.err).toContain('but their version is still')
    const run = cli(site.local, ['upgrade', '--backup-taken'], PRODUCTION)
    expect(run.code).not.toBe(0)
    expect(run.out + run.err).toContain('but their version is still')
    expect(await storedHash(site)).toBe(site.was)
  }, 120_000)
})
