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
async function bundleOf(target: string): Promise<{ id: string; label?: string }> {
  const named = (dir: string) => {
    const read = readBundle(dir, dir)
    const label = read.package.packageName
    return { id: read.set.manifest.id, ...(label ? { label } : {}) }
  }
  const path = resolve(target)
  if (!/\.(tgz|tar\.gz)$/i.test(path)) return named(path)
  const dir = mkdtempSync(join(tmpdir(), 'crombolo-expect-'))
  try {
    await extractTarball(path, dir)
    return named(dir)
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
    'It stays expected until the bundle is imported and published. Where its workspace is discarded, or another bundle is expected or imported, what it recorded is a change of its own; with --cancel, one made outside the back office.',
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
    const named = args.bundle ? await bundleOf(args.bundle) : null
    const bundle = named?.id ?? null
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
        ? done(await expectImport(db, bundle, config.nodeId, named?.label), null)
        : done(null, (await cancelExpected(db, config.nodeId)) ?? null)
    } finally {
      await db.close()
    }
  }
}
