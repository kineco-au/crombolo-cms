/**
 * Story 1119: settings an extension can't start with are named before a workspace holding them is
 * published, and as it is. The publish goes through: the settings are saved, as they are in Main.
 */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { BundlePackage } from '@crombolo/backoffice-host'
import { extensionOfSettingsFile } from '@crombolo/data'

export interface NotStarted {
  name: string
  reason: string
}

export interface ExtensionSettingsPublished {
  /** Why it would not start with the settings in a workspace's file of them. */
  tried(id: string, text: string | null): Promise<NotStarted | undefined>
  /** Why it did not start with what was published, once this server has started it again. */
  settled(id: string): Promise<NotStarted | undefined>
}

export const notStartedSays = ({ name, reason }: NotStarted): string =>
  `${name}'s settings are saved. It could not start: ${reason}`

/** The extensions whose settings some files hold, each once with its file's text. Pure. */
export function settingsWritten(
  files: ReadonlyArray<{ path: string; after: string | null }>,
): Map<string, string | null> {
  const out = new Map<string, string | null>()
  for (const { path, after } of files) {
    const id = extensionOfSettingsFile(path)
    if (id) out.set(id, after)
  }
  return out
}

/** What a publish says of the extensions whose settings it writes, or would write. */
export async function settingsSaid(
  written: ReadonlyMap<string, string | null>,
  how: (id: string, text: string | null) => Promise<NotStarted | undefined>,
): Promise<string[]> {
  const said = await Promise.all([...written].map(([id, text]) => how(id, text)))
  return said.flatMap((one) => (one ? [notStartedSays(one)] : []))
}

/** What starting an extension with some settings came to: nothing where it started. */
export type StartsWith = (home: string) => Promise<string | undefined>

/**
 * Starts an extension apart from the one running, once for the same settings of the same version:
 * a publish's check is read as often as its page is opened.
 */
export function createSettingsTrials() {
  const last = new Map<string, { with: string; reason: Promise<string | undefined> }>()
  return async (
    pkg: BundlePackage,
    settings: Record<string, unknown>,
    starts: StartsWith,
  ): Promise<NotStarted | undefined> => {
    const asked = new Bun.CryptoHasher('sha256')
      .update(JSON.stringify([pkg.version, settings]))
      .digest('hex')
    const known = last.get(pkg.id)
    const trial = known?.with === asked ? known : { with: asked, reason: apart(starts) }
    last.set(pkg.id, trial)
    const reason = await trial.reason
    return reason ? { name: pkg.name, reason } : undefined
  }
}

async function apart(starts: StartsWith): Promise<string | undefined> {
  const home = await mkdtemp(join(tmpdir(), 'crombolo-settings-'))
  try {
    return await starts(home)
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  } finally {
    await rm(home, { recursive: true, force: true })
  }
}
