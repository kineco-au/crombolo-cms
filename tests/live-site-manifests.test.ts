/**
 * Story 545: a section's side in the manifests. Members are on the live side where a live
 * site is named, and Approvals on both (story 547), and nowhere else does anything change; an extension's section carries the
 * side it declares.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import {
  type BackOfficePaths,
  collectManifests,
  extensionOf,
  LIVE_SITE_SECTIONS,
  SECTION_SIDES_MANIFEST_ID,
  sectionManifests,
  sectionProblems,
} from '@crombolo/backoffice-host'
import { stubBundlePackage } from './support/bundles.ts'
import { type Harness, signedInServer, V1 } from './support/harness.ts'

const PATHS = {
  pluginDir: '/nowhere',
  vendorDir: '/nowhere',
  pluginPath: '/umbraco/crombolo-plugin',
  assetsPath: '/umbraco/assets',
} as unknown as BackOfficePaths

const open: Harness[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
})

type Entry = { type?: string; alias?: string; forSection?: string; meta?: Record<string, unknown> }
const entries = (manifests: Array<{ extensions?: unknown[] }>) =>
  manifests.flatMap((manifest) => (manifest.extensions ?? []) as Entry[])

const section = (side?: 'here' | 'live' | 'both') =>
  sectionManifests({
    alias: 'Acme.Section.Queue',
    pathname: 'queue',
    label: 'Queue',
    places: [{ alias: 'main', label: 'Main', menu: [{ alias: 'list', label: 'List' }] }],
    ...(side ? { side } : {}),
  })[0] as Entry

describe('a section’s side', () => {
  test('is here when left out, and live or both as declared', () => {
    expect(section().meta?.cromboloSide).toBeUndefined()
    expect(section('here').meta?.cromboloSide).toBeUndefined()
    expect(section('live').meta?.cromboloSide).toBe('live')
    expect(section('both').meta?.cromboloSide).toBe('both')
  })

  test('an extension’s section carries the side it declares, and a bad one is refused', () => {
    const field = {
      bundleType: 'extension',
      id: 'queue',
      server: 'queue',
      schemaVersion: 6,
      sections: [
        {
          alias: 'Acme.Section.Queue',
          path: 'queue',
          label: 'Queue',
          side: 'live',
          places: [
            {
              alias: 'main',
              label: 'Main',
              menu: [{ alias: 'list', label: 'List', screen: 'list' }],
            },
          ],
        },
      ],
    }
    expect(sectionProblems(field)).toEqual([])
    const extension = extensionOf(
      stubBundlePackage('queue', {
        field: field as never,
        carries: { extensions: true } as never,
      }),
    )
    const declared = entries([extension?.manifest ?? { extensions: [] }]).find(
      (entry) => entry.type === 'section',
    )
    expect(declared?.meta?.cromboloSide).toBe('live')
    expect(
      sectionProblems({ ...field, sections: [{ ...field.sections[0], side: 'there' }] }),
    ).toEqual(['the section "Acme.Section.Queue" has the side "there": here, live or both'])
  })

  test('collectManifests sets a listed section’s side, and declares the rest for the back office', () => {
    const listed = {
      name: 'Acme',
      id: 'Acme',
      extensions: [section(), { type: 'dashboard', alias: 'Acme.Section.Queue' }],
    }
    const set = collectManifests(PATHS, [], {
      more: [listed],
      sides: { 'Acme.Section.Queue': 'both', ...LIVE_SITE_SECTIONS },
    })
    const all = entries(set.all)
    expect(all.find((entry) => entry.type === 'section')?.meta?.cromboloSide).toBe('both')
    expect(all.find((entry) => entry.type === 'dashboard')?.meta).toBeUndefined()
    expect(
      set.all.find((manifest) => manifest.id === SECTION_SIDES_MANIFEST_ID)?.extensions,
    ).toEqual([
      {
        type: 'cromboloSectionSide',
        alias: 'Crombolo.SectionSide.Umb.Section.Members',
        name: 'The side Umb.Section.Members is on',
        forSection: 'Umb.Section.Members',
        meta: { cromboloSide: 'live' },
      },
      // Listed by the plugin's own package on a site; not among these.
      {
        type: 'cromboloSectionSide',
        alias: 'Crombolo.SectionSide.Crombolo.Section.Approvals',
        name: 'The side Crombolo.Section.Approvals is on',
        forSection: 'Crombolo.Section.Approvals',
        meta: { cromboloSide: 'both' },
      },
      {
        type: 'cromboloSectionSide',
        alias: 'Crombolo.SectionSide.Crombolo.Section.Tables',
        name: 'The side Crombolo.Section.Tables is on',
        forSection: 'Crombolo.Section.Tables',
        meta: { cromboloSide: 'both' },
      },
    ])
    expect(collectManifests(PATHS, [], { more: [listed] }).all.map((m) => m.id)).not.toContain(
      SECTION_SIDES_MANIFEST_ID,
    )
  })
})

describe('the manifests a site serves', () => {
  const sides = async (h: Harness) =>
    entries(
      await h.json<Array<{ extensions: unknown[] }>>(`${V1}/manifest/manifest/private`),
    ).filter((entry) => entry.type === 'cromboloSectionSide')
  const sectionOf = async (h: Harness, alias: string) =>
    entries(await h.json<Array<{ extensions: unknown[] }>>(`${V1}/manifest/manifest/private`)).find(
      (entry) => entry.type === 'section' && entry.alias === alias,
    )
  const approvals = (h: Harness) => sectionOf(h, 'Crombolo.Section.Approvals')

  test('with a live site named, Members are on the live side, and Approvals on both (547)', async () => {
    const h = await signedInServer({
      config: {
        liveSite: {
          address: 'http://127.0.0.1:9',
          client: { id: 'crombolo-back-office-x', secret: 'a-secret-long-enough' },
        },
      },
    })
    open.push(h)
    expect(await sides(h)).toEqual([
      expect.objectContaining({
        forSection: 'Umb.Section.Members',
        meta: { cromboloSide: 'live' },
      }),
    ])
    expect((await approvals(h))?.meta?.cromboloSide).toBe('both')
    // Custom tables (549) too: each side its own site's tables.
    expect((await sectionOf(h, 'Crombolo.Section.Tables'))?.meta?.cromboloSide).toBe('both')
  }, 30_000)

  test('without one, nothing changes', async () => {
    const h = await signedInServer({})
    open.push(h)
    expect(await sides(h)).toEqual([])
    expect((await approvals(h))?.meta).not.toHaveProperty('cromboloSide')
    expect((await sectionOf(h, 'Crombolo.Section.Tables'))?.meta).not.toHaveProperty('cromboloSide')
  }, 30_000)
})
