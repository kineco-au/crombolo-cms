/**
 * An import written straight into Main, as a release before 0.118.0 wrote one: what
 * `crombolo site revert` undoes, where one made now is a change that `crombolo revert` does.
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Db } from '@crombolo/data'
import { type CromboloConfig, extractTarball, installBundleContent } from '@crombolo/server'

/** Brings the folder `bundle` in, with its templates, code and files, and returns the import's run. */
export async function broughtDirectly(
  db: Db,
  config: CromboloConfig,
  bundle: string,
  more: { replace?: 'replace'; replaceFiles?: boolean } = {},
): Promise<string> {
  const done = await installBundleContent(db, config, {
    installTemplates: true,
    firstContent: true,
    bundle,
    backupTaken: true,
    ...more,
  })
  if (!done.runId)
    throw new Error([...done.problems, ...done.check.outstanding.map((f) => f.message)].join())
  return done.runId
}

/** Replaces the site with `file`, and returns the import's run. */
export async function replacedDirectly(
  db: Db,
  config: CromboloConfig,
  file: string,
): Promise<string> {
  const bundle = mkdtempSync(join(tmpdir(), 'direct-import-'))
  try {
    await extractTarball(file, bundle)
    return await broughtDirectly(db, config, bundle, { replace: 'replace' })
  } finally {
    rmSync(bundle, { recursive: true, force: true })
  }
}
