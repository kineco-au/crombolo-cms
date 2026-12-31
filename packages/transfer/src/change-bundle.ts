/**
 * A change as a bundle (story 383): one change's identity, the changes it
 * depends on, each file and each page it touched with its state before and
 * after, and the media files it added or replaced. It is a private package like
 * any site's export, its manifest typed `change`, and its one integrity hash is
 * taken over the payload and the package's identity, as every bundle's is.
 * docs/changes.md.
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import type { MediaPolicy } from '@crombolo/core'
import type { BundleAccess } from './model.ts'
import { writeBundlePackage } from './package.ts'
import { isPlainFilePath } from './paths.ts'
import {
  type BundleFile,
  blankedManifest,
  bundleIntegrity,
  MANIFEST_FILE,
  PACKAGE_FILE,
  packageIdentity,
} from './write.ts'

export const CHANGE_FILE = 'change.json'
/** 2: a page carries no template (story 505); a change of 1 is refused. */
const PLAIN_CHANGE_FORMAT = 2
/** 3: media in languages (story 581); a change of none is still written as 2. */
const CHANGE_FORMAT = 3
const MEDIA_DIR = 'media'

/** A value as a page holds it: one property, language and segment. */
export interface ChangeValue {
  alias: string
  culture: string | null
  segment: string | null
  /** The environment it is for, over the shared value (story 387). */
  environment?: string | null
  value: unknown
}

/** One page, media item or Library item as it stood. */
export interface ChangePageState {
  name: string
  values: ChangeValue[]
  /** Names per language, for a page that varies by language. */
  names?: Record<string, string>
  published: boolean
  /** Story 793: the languages it is live in, where that is some of them; absent when all or none. */
  live?: string[]
  /** Story 395: when it goes live and comes down, per language, as the change set it. */
  schedule?: PageSchedule
  /**
   * Story 460: who may see it, as the change left it: its sign-in and error pages by key,
   * the groups and members by name; `null` for none. Absent, the change did not touch it.
   */
  access?: BundleAccess | null
}

/** A page's schedule: per language, when it is published and unpublished, or none. */
export type PageSchedule = Array<{
  culture: string | null
  publishTime: string | null
  unpublishTime: string | null
}>

export interface ChangeBundlePage {
  key: string
  kind: 'document' | 'media' | 'element' | 'blueprint'
  action: 'create' | 'update' | 'delete'
  parentKey: string | null
  /** Where it was before, when the change moved it. */
  beforeParentKey?: string | null
  /** Story 411: taken out of the recycle bin by the change. */
  restored?: true
  /**
   * Story 1045: in the recycle bin where it came from; of one deleted, before that too, with
   * something it was in. Absent before 0.117.0, and out of it.
   */
  binned?: true
  /**
   * Story 425: its parent's children in order where the change made or moved it, itself
   * among them, so it takes the same place where the change is taken.
   */
  siblings?: string[]
  contentTypeKey: string
  contentTypeAlias: string
  before: ChangePageState | null
  after: ChangePageState | null
  /** The change that last touched it at the source before this one. */
  lastChange: string | null
  /**
   * Story 593: what the change left was not live at the source when it was taken, as a
   * merge waiting for approval leaves it, so it is not published where it is taken.
   */
  draft?: true
  /**
   * Story 782: the change published it, with the languages it published, null for a page in
   * none: what `before` and `after` cannot say of a page live before with a newer draft.
   * Absent when it did not, and before 0.110.0.
   */
  publishes?: { cultures: string[] | null }
  /** Story 793: it has a newer draft at the source, left there: `after` is what is live. */
  newerDraft?: true
  /**
   * Story 1076: the draft it left beside what is live, where it put back what was live before, so
   * that both are as they were. Absent otherwise, and before 0.117.0.
   */
  draftAfter?: ChangePageState
  /**
   * Story 1075: how else a site that took every change before this one may have the page: with the
   * draft that stood beside `before`, or without it. Absent where there is no other, and before 0.117.0.
   */
  foundAs?: ChangePageState[]
  /**
   * Story 1077: who may see it, for a site that has to make it, null for everyone; it changes
   * nothing of one that is there. Absent where `after.access` says it, and before 0.117.0.
   */
  rule?: BundleAccess | null
  /**
   * Who may see and change a media item by its own setting, for a site that has to make it; it
   * changes nothing of one that is there. Absent before 0.118.0, and of anything else.
   */
  mediaAccess?: { readPolicy: MediaPolicy; writePolicy: MediaPolicy }
}

/** Story 1077: who may see a page its change also takes away, before it and after. */
export interface ChangeRule {
  page: string
  before: BundleAccess | null
  after: BundleAccess | null
}

/** A folder of the Library or of blueprints (story 616): a name and a place. */
export interface ChangeFolder {
  key: string
  kind: 'element' | 'blueprint'
  name: string
  parentKey: string | null
}

export interface ChangeBundleFile {
  path: string
  kind: string
  class: string
  before: string | null
  after: string | null
  lastChange: string | null
}

/** Story 598: the keys of the pages whose publishing and unpublishing a workflow decides. */
export interface CoveredPages {
  publish: string[]
  unpublish: string[]
}

/**
 * Story 676: a workflow that let a change through where it was made: approved, its sender's
 * skip, or an administrator's merge without its approval, with who.
 */
export interface ChangeBundleApproval {
  workflow: string
  approvedBy: Array<{ key: string; name: string }>
  skippedBy?: { key: string; name: string }
  notApproved?: { by: { key: string; name: string }; reason: string }
}

export interface ChangeBundle {
  key: string
  name: string | null
  /** Where it was made: a merge, a direct edit, a workspace not yet merged, edits since a point. */
  kind: string
  madeBy: string | null
  createdAt: string
  /** The site it came from, as that site names itself. */
  source: string
  /** Changes it needs: those that made what it touches or refers to. */
  depends: string[]
  /**
   * Story 598: the pages a workflow covers where it was made, by what it covers, for a change
   * that took effect there. Absent in a workspace not yet merged, page edits and a whole
   * site, and before 0.100.1.
   */
  covered?: CoveredPages
  /**
   * Story 676: the workflows that let it through where it was made. With them, `covered` holds
   * only the pages those workflows cover. Absent for a change no workflow let through.
   */
  approvals?: ChangeBundleApproval[]
  /**
   * Story 458: changes whose effect it carries, each recorded as applied where it is
   * applied. Absent in a bundle written before 0.86.0.
   */
  includes?: string[]
  /**
   * Story 462: each extension owning an item it touches, with the version installed where it
   * was made. Absent in a bundle written before 0.86.0, which is taken as touching none.
   */
  extensions?: ChangeExtension[]
  /**
   * Story 492: files the site file behind it wrote that a change does not carry (public
   * files, the site's code, a file too large or of another kind), by the site file's
   * paths. They move with the site's files, not with this. Absent when there are none.
   */
  leftOut?: string[]
  /**
   * Story 986: edits since a time that hold what was moved, deleted and restored since too, or
   * name it. Absent before 0.117.0, which left them out unsaid, and in any other change.
   */
  places?: true
  /**
   * Story 604: pages only members see where it was made, whose rule it does not carry, as an
   * import before 0.101.0 recorded none. Absent when there are none.
   */
  openPages?: Array<{ key: string; name: string }>
  /**
   * Story 616: the folders above what it makes or changes, outermost first, for a site that
   * lacks them. Absent when there are none, and before 0.102.0.
   */
  folders?: ChangeFolder[]
  /**
   * Story 1078: the Library folders it put in the recycle bin, and those it took out of it, outermost
   * first. Absent when there are none, and before 0.118.0, which left them out unsaid.
   */
  foldersBinned?: ChangeFolder[]
  foldersRestored?: ChangeFolder[]
  files: ChangeBundleFile[]
  pages: ChangeBundlePage[]
  /** Media files it carries, by their address. */
  media: string[]
  /**
   * Story 730: in a linked workspace's change, what stands as the two sides last agreed
   * though it is not among its items: a conflict still to settle where it was made, or what
   * Main there holds already. Absent otherwise.
   */
  asAgreed?: AsAgreed[]
  /**
   * Story 411: the parents whose children it reordered, with their keys in the new
   * order and the order it found.
   */
  orders?: ChangeOrder[]
  /**
   * Story 1077: who may see each page it changed the rule of and also put in the recycle bin or
   * deleted, by itself or with what it is in. Absent when there are none, and before 0.117.0,
   * which left them out unsaid.
   */
  rules?: ChangeRule[]
}

/** Story 730: a page, one field of it, or a file that stands as two linked workspaces agreed. */
export type AsAgreed = { page: string; field?: string } | { path: string }

/** Story 462: an extension a change touches the items of, by its id, at a version. */
export interface ChangeExtension {
  id: string
  name: string
  version: string
}

/** A parent's children reordered by a change (story 411); `parentKey` null: the top level. */
export interface ChangeOrder {
  parentKey: string | null
  keys: string[]
  before: string[]
}

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`
const mediaPath = (url: string) => `${MEDIA_DIR}/${url.replace(/^\/media\//, '')}`

/** The change's files, as a private package ready to write or pack. */
export function writeChangeBundle(
  change: ChangeBundle,
  media: ReadonlyMap<string, Uint8Array>,
): BundleFile[] {
  const carried: BundleFile[] = change.media.flatMap((url) => {
    const bytes = media.get(url)
    return bytes ? [{ path: mediaPath(url), bytes }] : []
  })
  const manifest = {
    formatVersion: change.pages.some(
      (page) => page.kind === 'media' && (page.before?.names || page.after?.names),
    )
      ? CHANGE_FORMAT
      : PLAIN_CHANGE_FORMAT,
    id: change.key,
    bundleType: 'change',
    label: change.name ?? 'A change',
    createdAt: change.createdAt,
    createdBy: change.madeBy,
    integrity: '',
  }
  const payload: BundleFile[] = [
    { path: MANIFEST_FILE, text: json(manifest) },
    {
      path: CHANGE_FILE,
      text: json({ ...change, media: carried.map((f) => f.path.slice(MEDIA_DIR.length + 1)) }),
    },
    ...carried,
  ]
  return writeBundlePackage(payload, {
    name: `change-${change.key}`,
    version: '1.0.0',
    id: change.key,
    label: change.name ?? 'A change',
    private: true,
    peerRange: '*',
    bundleType: 'change',
  })
}

export class ChangeBundleError extends Error {}

function walk(dir: string, root = dir): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name)
    return statSync(full).isDirectory()
      ? walk(full, root)
      : [relative(root, full).split(sep).join('/')]
  })
}

/** A change bundle read from its directory, refused unless it is whole. */
export function readChangeBundle(dir: string): {
  change: ChangeBundle
  media: Map<string, Uint8Array>
} {
  const manifestFile = join(dir, MANIFEST_FILE)
  const changeFile = join(dir, CHANGE_FILE)
  if (!existsSync(manifestFile) || !existsSync(changeFile))
    throw new ChangeBundleError('It is not a change: it has no bundle.json and change.json.')
  const manifestText = readFileSync(manifestFile, 'utf8')
  const manifest = JSON.parse(manifestText) as {
    bundleType?: string
    integrity?: string
    formatVersion?: unknown
  }
  if (manifest.bundleType !== 'change')
    throw new ChangeBundleError(`It is a ${manifest.bundleType ?? 'untyped'} bundle, not a change.`)
  if (typeof manifest.formatVersion !== 'number' || manifest.formatVersion < PLAIN_CHANGE_FORMAT)
    throw new ChangeBundleError(
      'It was made by crombolo 0.92 or earlier, whose pages carry a template: apply it on a site running 0.92, or make it again.',
    )
  if (manifest.formatVersion > CHANGE_FORMAT)
    throw new ChangeBundleError(
      'It was made by a newer crombolo than this one: upgrade crombolo to apply it.',
    )
  const pkgFile = join(dir, PACKAGE_FILE)
  const pkg = existsSync(pkgFile)
    ? (JSON.parse(readFileSync(pkgFile, 'utf8')) as Record<string, unknown>)
    : undefined
  const read: BundleFile[] = walk(dir)
    .filter((path) => path !== MANIFEST_FILE && path !== PACKAGE_FILE)
    .map((path) =>
      path.startsWith(`${MEDIA_DIR}/`)
        ? { path, bytes: new Uint8Array(readFileSync(join(dir, path))) }
        : { path, text: readFileSync(join(dir, path), 'utf8') },
    )
  const integrity = bundleIntegrity(read, {
    manifest: blankedManifest(manifestText, manifest.integrity ?? ''),
    ...(pkg ? { packageIdentity: packageIdentity(pkg) } : {}),
  })
  if (!manifest.integrity || manifest.integrity !== integrity)
    throw new ChangeBundleError('Its files do not match its hash: it is incomplete or was edited.')
  const change = JSON.parse(readFileSync(changeFile, 'utf8')) as ChangeBundle
  if (!Array.isArray(change.files))
    throw new ChangeBundleError('Its change.json lists no files: it is not a change.')
  const misplaced = change.files.find((file) => !isPlainFilePath(file?.path))
  if (misplaced)
    throw new ChangeBundleError(
      `Its file ${JSON.stringify(misplaced?.path ?? null)} is not a path a change may carry.`,
    )
  const media = new Map<string, Uint8Array>()
  for (const file of read)
    if (file.bytes) media.set(`/media/${file.path.slice(MEDIA_DIR.length + 1)}`, file.bytes)
  change.media = [...media.keys()]
  return { change, media }
}
