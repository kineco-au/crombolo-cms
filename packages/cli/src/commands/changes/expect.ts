import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  bootstrapDatabase,
  cancelExpected,
  expectImport,
  extractTarball,
  readBundle,
} from '@crombolo/server'
import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { hostedOrHere } from '../../profiles/choose.ts'
import { siteConfig } from '../../support/site.ts'
import { onSite, siteFlags } from '../../support/workspace-commands.ts'

/** The id of the bundle a package directory or .tgz holds. */
async function bundleIdOf(target: string): Promise<string> {
  const path = resolve(target)
  if (!/\.(tgz|tar\.gz)$/i.test(path)) return readBundle(path, path).set.manifest.id
  const dir = mkdtempSync(join(tmpdir(), 'crombolo-expect-'))
  try {
    await extractTarball(path, dir)
    return readBundle(dir, dir).set.manifest.id
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** Story 690: an import declared before the restart onto its files, so they are its change's. */
export default class ChangesExpect extends BaseCommand {
  static override summary =
    'before restarting onto a bundle’s files, record them with the import of it to come'
  static override description = [
    'Each start-up until the bundle is imported records the files it finds in that import’s change, rather than as changed outside the back office, and the import fills the same change.',
    'It stays expected until the next import, or --cancel, which leaves what it recorded as changed outside the back office.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> changes expect site.tgz',
    '<%= config.bin %> changes expect site.tgz --profile riverside --env production',
    '<%= config.bin %> changes expect --cancel',
  ]
  static override args = {
    bundle: Args.string({ description: 'the site package to be imported: its directory or .tgz' }),
  }
  static override flags = {
    profile: siteFlags.profile,
    env: siteFlags.env,
    cancel: Flags.boolean({ summary: 'the import expected is not coming' }),
  }
  static override access = 'site' as const
  static override section = 'settings' as const
  static override adminOnly = true
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [
      { name: 'bundle', type: 'string', nullable: true },
      { name: 'change', type: 'string', nullable: true },
      { name: 'cancelled', type: 'string', nullable: true },
    ],
    errors: ['usage', 'auth', 'not_found', 'refused'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ChangesExpect)
    if (Boolean(flags.cancel) === Boolean(args.bundle))
      this.fail('usage', 'Name the bundle to expect, or --cancel, not both.')
    const bundle = args.bundle ? await bundleIdOf(args.bundle) : null
    const done = (change: string | null, cancelled: string | null) => {
      if (bundle) this.say(`  expecting ${bundle} (change ${change})`)
      else this.say(cancelled ? `  cancelled ${cancelled}` : '  nothing was expected')
      return { bundle, change, cancelled }
    }
    if (hostedOrHere(flags))
      return onSite(this, flags, undefined, async (site) => {
        if (bundle) {
          const { id } = await site.json<{ id: string }>('PUT', 'changes/expected', { bundle })
          return done(id, null)
        }
        const { cancelled } = await site.json<{ cancelled: string | null }>(
          'DELETE',
          'changes/expected',
        )
        return done(null, cancelled)
      })
    const config = await siteConfig()
    const { db } = await bootstrapDatabase(config)
    try {
      return bundle
        ? done(await expectImport(db, bundle, config.nodeId), null)
        : done(null, (await cancelExpected(db, config.nodeId)) ?? null)
    } finally {
      await db.close()
    }
  }
}
