/**
 * Story 462: the extension versions a change is made with. A change touching an item an
 * extension owns names the extension and its version; the site it comes to applies it only
 * while it runs that version, and where it was made a workspace based before an upgrade
 * says so at its merge. docs/changes.md.
 */
import { discoverBundles } from '@crombolo/backoffice-host/registry'
import type { MergeFinding } from '@crombolo/content'
import { normaliseUuid } from '@crombolo/core'
import {
  type Db,
  type ExtensionItem,
  ExtensionItemRepository,
  extensionOfSettingsFile,
  type StagedChange,
  TransferRunRepository,
  type Workspace,
  WorkspaceFileRepository,
} from '@crombolo/data'
import type { ChangeBundle, ChangeExtension } from '@crombolo/transfer'
import { typeOfSchemaFile } from './extension-root.ts'

/** An extension installed here, by its id, as its package says. */
export interface InstalledExtension {
  id: string
  name: string
  packageName: string
  version: string
}

/** The extensions installed on the site in `siteDir`, by id. */
export function installedExtensions(siteDir: string): Map<string, InstalledExtension> {
  const out = new Map<string, InstalledExtension>()
  for (const found of discoverBundles(siteDir).bundles)
    if (found.bundleType === 'extension')
      out.set(found.id, {
        id: found.id,
        name: found.name,
        packageName: found.packageName,
        version: found.version,
      })
  return out
}

/** Each item a change carries, by key, in the words a refusal names it with. */
export function itemsCarried(change: Pick<ChangeBundle, 'pages' | 'files'>): Map<string, string> {
  const out = new Map<string, string>()
  for (const page of change.pages)
    out.set(normaliseUuid(page.key), `"${page.after?.name ?? page.before?.name ?? page.key}"`)
  for (const file of change.files)
    for (const text of [file.before, file.after]) {
      const type = typeOfSchemaFile(file.path, text)
      if (type && !out.has(type.key)) out.set(type.key, `The type "${type.alias}"`)
    }
  return out
}

/** Story 544: the extensions whose settings a change carries, by id. Pure. */
export function extensionsWithSettings(change: Pick<ChangeBundle, 'files'>): string[] {
  return [
    ...new Set(change.files.flatMap((file) => extensionOfSettingsFile(file.path) ?? [])),
  ].sort()
}

/**
 * The extensions owning any of these items, or whose settings (`settingsOf`, by id) a change
 * carries, each at its version: the one whose content stood here at `at`, else the one
 * installed now. Sorted by id.
 */
export async function extensionsNamed(
  db: Db,
  installed: ReadonlyMap<string, InstalledExtension>,
  keys: Iterable<string>,
  at?: Date,
  settingsOf: Iterable<string> = [],
): Promise<ChangeExtension[]> {
  const owners = new Map<
    string,
    Pick<ExtensionItem, 'extensionId' | 'extensionName' | 'packageName'>
  >()
  for (const owner of (await new ExtensionItemRepository(db).ownersOf(keys)).values())
    if (!owners.has(owner.extensionId)) owners.set(owner.extensionId, owner)
  for (const id of settingsOf) {
    const here = installed.get(id)
    if (here && !owners.has(id))
      owners.set(id, {
        extensionId: id,
        extensionName: here.name,
        packageName: here.packageName,
      })
  }
  const runs = new TransferRunRepository(db)
  const out: ChangeExtension[] = []
  for (const owner of owners.values()) {
    const version =
      (at ? await runs.versionAt(owner.packageName, at) : undefined) ??
      installed.get(owner.extensionId)?.version
    if (version) out.push({ id: owner.extensionId, name: owner.extensionName, version })
  }
  return out.sort((a, b) => a.id.localeCompare(b.id))
}

type Standing = 'same' | 'older' | 'newer' | 'missing'

/** How the version installed here stands to the one a change was made with. */
function standing(
  named: ChangeExtension,
  installed: ReadonlyMap<string, InstalledExtension>,
): { standing: Standing; here?: string } {
  const here = installed.get(named.id)?.version
  if (here === undefined) return { standing: 'missing' }
  if (here === named.version) return { standing: 'same', here }
  let order = 0
  try {
    order = Bun.semver.order(here, named.version)
  } catch {
    order = 1
  }
  return { standing: order < 0 ? 'older' : order > 0 ? 'newer' : 'same', here }
}

/** What a change waiting for this site's upgrade says, in the staged workspace and at Apply. */
export const waitingWords = (named: ChangeExtension, here: string) =>
  `Made with ${named.name} ${named.version}; this site has ${here}. Upgrade ${named.name} to apply it.`

/** Why a change cannot apply here however long it waits. */
function refusalWords(named: ChangeExtension, at: { standing: Standing; here?: string }): string {
  if (at.standing === 'missing')
    return `Made with ${named.name} ${named.version}, which is not installed here, so it cannot apply here.`
  return `Made with ${named.name} ${named.version}; this site has ${at.here}, which is newer, so it never applies here: make it again where it came from once that site runs ${named.name} ${at.here}.`
}

export interface VersionCheck {
  /** Never applies here: an extension newer here or missing, or an item only this site's extension owns. */
  refused: Array<{ item: string; says: string }>
  /** Staged to wait for this site's upgrade. */
  waiting: Array<{ extension: ChangeExtension; here: string; says: string }>
}

/** How a change's extensions stand here. A change naming none (before 0.86.0) is taken as touching none. */
export async function checkVersions(
  db: Db,
  installedNow: () => ReadonlyMap<string, InstalledExtension>,
  change: Pick<ChangeBundle, 'extensions' | 'pages' | 'files'>,
): Promise<VersionCheck> {
  const out: VersionCheck = { refused: [], waiting: [] }
  if (!change.extensions) return out
  const installed = change.extensions.length > 0 ? installedNow() : new Map()
  for (const named of change.extensions) {
    const at = standing(named, installed)
    if (at.standing === 'same') continue
    if (at.standing === 'older')
      out.waiting.push({
        extension: named,
        here: at.here as string,
        says: waitingWords(named, at.here as string),
      })
    else out.refused.push({ item: named.name, says: refusalWords(named, at) })
  }
  const named = new Set(change.extensions.map((e) => e.id))
  const carried = itemsCarried(change)
  for (const [key, owner] of await new ExtensionItemRepository(db).ownersOf(carried.keys()))
    if (!named.has(owner.extensionId))
      out.refused.push({
        item: carried.get(key) ?? key,
        says: `${carried.get(key) ?? key} belongs to the extension ${owner.extensionName} here, but not where the change was made, so it cannot apply here.`,
      })
  return out
}

/** What stops a staged workspace's merge now: each change's extensions not at its version here. */
export function waitingIn(
  staged: readonly StagedChange[],
  installed: ReadonlyMap<string, InstalledExtension>,
): Array<{ change: string; says: string }> {
  const out: Array<{ change: string; says: string }> = []
  for (const change of staged)
    for (const named of change.extensions ?? []) {
      const at = standing(named, installed)
      if (at.standing === 'same') continue
      out.push({
        change: change.key,
        says:
          at.standing === 'older'
            ? waitingWords(named, at.here as string)
            : refusalWords(named, at),
      })
    }
  return out
}

/** What a workspace's merge plan says of each page it changed. */
interface PlannedPage {
  name: string
  page: { key: string; made: boolean; baseEvent: number | null; sharedHead: number | null }
}

/**
 * Where a change is made: each extension item a workspace changed from what Main had before
 * the extension was upgraded, as a finding its merge needs accepted. An item it changed from
 * what Main has now, as updating it from Main or settling it leaves it, is none.
 */
export async function upgradedSince(
  db: Db,
  workspace: Workspace,
  plan: { pages: readonly PlannedPage[] },
  installedNow: () => ReadonlyMap<string, InstalledExtension>,
  textNow: ((path: string) => Promise<string | null>) | undefined,
): Promise<MergeFinding[]> {
  if (workspace.stagedChanges) return []
  const moved = new Map<string, { name: string; said: string; file: boolean }>()
  for (const { name, page } of plan.pages)
    if (!page.made && page.baseEvent !== page.sharedHead)
      moved.set(normaliseUuid(page.key), { name, said: `"${name}"`, file: false })
  // Page, block and composition types are files under components/ (story 509).
  const files = new WorkspaceFileRepository(db)
  if (textNow)
    for (const file of [
      ...(await files.changes(workspace.id, 'schema/')),
      ...(await files.changes(workspace.id, 'components/')),
    ]) {
      if (file.lost) continue
      const type = typeOfSchemaFile(file.path, file.base)
      if (type && file.base !== (await textNow(file.path)))
        moved.set(type.key, { name: type.alias, said: `The type "${type.alias}"`, file: true })
    }
  if (moved.size === 0) return []
  const owners = await new ExtensionItemRepository(db).ownersOf(moved.keys())
  if (owners.size === 0) return []
  const installed = installedNow()
  const runs = new TransferRunRepository(db)
  const versions = new Map<string, { before?: string; now?: string }>()
  const out: MergeFinding[] = []
  for (const [key, owner] of owners) {
    let known = versions.get(owner.extensionId)
    if (!known) {
      known = {
        before: await runs.versionAt(owner.packageName, workspace.createdAt),
        now:
          installed.get(owner.extensionId)?.version ??
          (await runs.versionAt(owner.packageName, new Date())),
      }
      versions.set(owner.extensionId, known)
    }
    if (!known.before || !known.now || known.before === known.now) continue
    const item = moved.get(key) as { name: string; said: string; file: boolean }
    out.push({
      id: `extension-upgraded:${key}`,
      key,
      name: item.name,
      says: `${item.said}: made with ${owner.extensionName} ${known.before}; ${owner.extensionName} ${known.now} is installed now. ${item.file ? 'Update the workspace from Main' : 'Settle its conflicts with Main'}, or accept "extension-upgraded" to publish it as it is.`,
    })
  }
  return out
}
