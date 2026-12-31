/**
 * The dry run: what importing this bundle would do here, and what it needs
 * from someone first.
 *
 * Read-only, and it runs before every import rather than only when asked
 * (`content-transfer.md`). The point is that nothing is written until the
 * conflicts are named and answered, so a transfer is never a surprise.
 *
 * Findings share the shape, table, endpoint and dashboard of the pre-upgrade
 * check, in the same three kinds:
 *
 * - **blocking** — the destination cannot honour the bundle. Deploy something,
 *   or re-root it. No resolution makes it importable as it stands.
 * - **person** — importable, but somebody has to choose. A resolution answers it.
 * - **auto** — what the import will do, reported so it is not a surprise.
 */
import {
  BLOCK_EDITORS,
  blockLanguagesLost,
  blocksCompared,
  type DocumentAggregate,
  type DocumentValue,
  editorAlias18,
  fileAddress,
  forEnvironment,
  normaliseUuid,
  ObjectTypes,
  SystemNodes,
  shopPlacementAllowed,
  threeWay as threeWayOf,
  UPLOAD_FIELD_EDITOR_ALIAS,
  validationPath,
} from '@crombolo/core'
import {
  type AppliedState,
  type Arrival,
  appliedReader,
  appliedValueKey,
  ContentAppliedRepository,
  ContentTypeRepository,
  currentSchemaState,
  DataTypeRepository,
  type Db,
  DocumentRepository,
  type Finding,
  isOrdered,
  LanguageRepository,
  type Named,
  type NodeRow,
  nameIn,
  nameTakenWords,
  SYSTEM_CONTENT_TYPES,
  systemContentTypeAggregate,
  WorkspaceRepository,
} from '@crombolo/data'
import {
  answersNamingNothing,
  type Found,
  type ItemAnswers,
  NAME_HANDLE,
  type NodeResolutions,
  PARENT_HANDLE,
  propertyHandle,
  type Resolution,
  readAnswers,
  type Side,
  WHOLE_NODE,
} from './answers.ts'
import { draftStaysWords, draftUnfinished, liveAlready, type Takes } from './go-live.ts'
import { fitSetMedia } from './media-fit.ts'
import {
  BUNDLE_FOLDERS,
  type BundleFolderKind,
  type BundleNode,
  type BundleValue,
  type ContentSet,
  isBundleFolder,
  isFromContentFiles,
} from './model.ts'
import { asShown, inBundleOrder } from './order.ts'
import {
  madeAndUndone,
  misplacedByImport,
  orderHereWords,
  orderSide,
  type PlaceSide,
  placeLeftWords,
  placeSide,
  topLevelWords,
} from './places.ts'
import { referenceCandidates } from './references.ts'
import { type RuleLeft, ruleLeftWords, rulesLeftBy, saysNoRule } from './rules-left.ts'
import { saidLive, saysWhatWasLive, type TakenDown, takenDownBy } from './take-down.ts'

/**
 * What to suggest for a finding, as a function of its code — so the table keeps
 * its stable shape and both the CLI and the dashboard render the same advice.
 */
export function resolutionsFor(code: string): readonly string[] {
  switch (code) {
    case 'local-edit':
      return [
        '--resolve <key>/<property>=take-bundle to let the bundle win for this property (@name and @parent for the name and place)',
        '--resolve <key>/<property>=keep-local to keep what is here for this property',
        '--resolve <key>=<choice> to answer the whole node, skip included',
        '--resolve-all=<choice> to answer every one the same way',
      ]
    case 'missing-parent':
      return [
        'deploy or transfer the parent first',
        '--under <path|uuid> to place it somewhere else',
      ]
    case PLACE_IN_BIN:
      return ['restore it from the recycle bin', '--under <path|uuid> to place it somewhere else']
    case PLACE_NOT_HERE:
    case PLACE_HOLDS_NONE:
      return ['--under <path|uuid> to place it somewhere else']
    case PLACE_IN_WORKSPACE:
      return ['publish that workspace first', '--under <path|uuid> to place it somewhere else']
    case 'missing-dependency':
      return ['transfer the missing node first', 'or remove the value that refers to it']
    case 'missing-content-type':
      return ['deploy schema/ to this environment first']
    case 'language-missing':
      return ['add the language first, in Settings or with `crombolo languages add <code>`']
    case 'editor-mismatch':
      return ['deploy the schema change that altered the property editor']
    case 'local-trashed':
      return ['restore the node from the recycle bin, or --resolve <key>=skip']
    case 'missing-blob':
      return [
        'crombolo media sync, once it lands',
        '--allow-missing-blobs to import the metadata anyway',
      ]
    case 'unresolved-reference':
      return [
        'transfer the node it refers to',
        '--resolve <key>=take-bundle to bring it as it is, pointing at nothing',
        '--resolve <key>=skip to leave it out',
      ]
    case 'name-collision':
      return ['rename one of them, or --resolve <key>=skip']
    case ANSWER_NAMES_NOTHING:
      return ['correct the key or the property, or take the answer away']
    case 'move-refused':
      return [
        'allow its type under the new parent in schema/, then import again',
        '--resolve <key>/@parent=keep-local to leave it where it is',
      ]
    case PLACE_LEFT:
      return ['--resolve <key>/@parent=take-bundle to move it to where the bundle has it']
    case ORDER_LEFT:
      return ['--resolve <key>=take-bundle for each of them to take the bundle’s order']
    case REPLACED_HERE:
      return [
        '--resolve <key>/<property>=keep-local to keep what is here for this property (@name and @parent for the name and place)',
        '--resolve <key>=keep-local to keep all of it as it is',
      ]
    case 'missing-template':
      return ['deploy the view, and the template attaches on the next save']
    case 'content-sealed':
      return [
        '--passphrase-env <name>, or answer the prompt, with the passphrase it was exported with',
      ]
    case 'person-conflict':
      return [
        '--resolve <key>=take-bundle to update the person here with the bundle’s details',
        '--resolve <key>=skip to leave this one out',
      ]
    case 'missing-member-type':
      return ['deploy schema/ to this environment first']
    default:
      return []
  }
}

/** One answer a finding can be given: the handle it is recorded under, and the choice. */
export interface FindingChoice {
  handle: string
  resolution: Resolution
}

const LEAVE_OUT: FindingChoice = { handle: WHOLE_NODE, resolution: 'skip' }

/**
 * The answers a finding can be given in the backoffice, as a function of its
 * code, beside `resolutionsFor`'s advice. Recorded under the finding's node,
 * they are what `--resolve` would have set; a finding with none is answered
 * by deploying something, not by choosing.
 */
export function choicesFor(finding: {
  code: string
  propertyAlias: string | null
  culture: string | null
}): readonly FindingChoice[] {
  switch (finding.code) {
    case 'local-edit': {
      if (!finding.propertyAlias) return [LEAVE_OUT]
      const handle = propertyHandle(finding.propertyAlias, finding.culture)
      return [
        { handle, resolution: 'take-bundle' },
        { handle, resolution: 'keep-local' },
        LEAVE_OUT,
      ]
    }
    case 'person-conflict':
      return [{ handle: WHOLE_NODE, resolution: 'take-bundle' }, LEAVE_OUT]
    case 'move-refused':
      return [{ handle: PARENT_HANDLE, resolution: 'keep-local' }, LEAVE_OUT]
    case 'unresolved-reference':
      return [{ handle: WHOLE_NODE, resolution: 'take-bundle' }, LEAVE_OUT]
    case 'local-trashed':
    case 'missing-blob':
    case 'name-collision':
      return [LEAVE_OUT]
    default:
      return []
  }
}

/** Story 937: what an import is told to go into is in the recycle bin. */
export const PLACE_IN_BIN = 'place-in-bin'

/** Names nothing, as it is listed for everyone: `placeNamed` does, for who may open it. */
export const placeInBin = (bundleId: string): Finding => ({
  kind: 'blocking',
  code: PLACE_IN_BIN,
  subjectType: 'bundle',
  subjectKey: bundleId,
  subjectName: bundleId,
  propertyAlias: null,
  culture: null,
  message: 'What it is imported into is in the recycle bin. Restore it, or choose another place.',
  link: null,
})

/** Story 1016: what an import straight to Main is told to go into is only in a workspace. */
export const PLACE_IN_WORKSPACE = 'place-in-workspace'

/** Story 1052: what a staged import is told to go into isn't in Main, nor in the workspace it goes into. */
export const PLACE_NOT_HERE = 'place-not-here'
export const PLACE_NOT_HERE_WORDS = 'What it is imported into isn’t here. Choose another place.'

/** Story 1024: what it is told to go into can hold none of what it brings. */
const PLACE_HOLDS_NONE = 'place-holds-none'
/** Story 1024: brought with what goes there, and of a kind the place can't hold. */
const NOT_UNDER = 'not-under'

/** Story 979: an answer given is for something the bundle doesn't have. */
const ANSWER_NAMES_NOTHING = 'answer-names-nothing'

/** Story 984: it stands elsewhere here, and no import put it there. */
const PLACE_LEFT = 'place-left'
/** Story 984: what is below one parent is in another order here, and no import put it so. */
const ORDER_LEFT = 'order-left'
/** Story 980: a staged import takes the bundle's side, with nothing remembered to compare with. */
export const REPLACED_HERE = 'replaced-here'

/** A check with the place it is refused for named. Pure. */
export function placeNamed(check: TransferCheck, name: string): TransferCheck {
  const named = (finding: Finding): Finding =>
    finding.code === PLACE_IN_BIN
      ? {
          ...finding,
          message: `"${name}", which it is imported into, is in the recycle bin. Restore it, or choose another place.`,
        }
      : finding
  return {
    ...check,
    findings: check.findings.map(named),
    outstanding: check.outstanding.map(named),
  }
}

/** Story 1024: what each kind goes in, and how a person hears of it. */
const GOES_IN: Readonly<Record<string, { holder: string; many: string; choose: string }>> = {
  document: { holder: ObjectTypes.Document, many: 'pages', choose: 'a page' },
  media: { holder: ObjectTypes.Media, many: 'media', choose: 'a media folder' },
  element: {
    holder: ObjectTypes.ElementContainer,
    many: 'Library items',
    choose: 'a Library folder',
  },
}
const CALLED: Readonly<Record<string, string>> = {
  [ObjectTypes.Document]: 'a page',
  [ObjectTypes.Media]: 'a media item',
  [ObjectTypes.Element]: 'a Library item',
  [ObjectTypes.ElementContainer]: 'a Library folder',
}
/** Why a place can't hold this kind; undefined where it can. */
const holdsNone = (place: NodeRow, kind: string): string | undefined => {
  const goes = GOES_IN[kind]
  return !goes || goes.holder === place.objectType
    ? undefined
    : `${CALLED[place.objectType ?? ''] ?? 'something else'}, and holds no ${goes.many}`
}

/** What a node of this kind was told to go under: `under`, or a page's `pagesUnder`. */
const toldUnder = (
  options: Pick<CheckOptions, 'under' | 'pagesUnder'>,
  kind: string,
): NodeRow | undefined =>
  // A blueprint is in a tree of its own, which neither of these is in (story 616).
  kind.startsWith('blueprint')
    ? undefined
    : (options.under ?? (kind === 'document' ? options.pagesUnder : undefined))

/** Where one with no parent here is placed: what it was told to go under, where that can hold it. */
export const underOf = (
  options: Pick<CheckOptions, 'under' | 'pagesUnder'>,
  kind: string,
): NodeRow | undefined => {
  const place = toldUnder(options, kind)
  return place && !holdsNone(place, kind) ? place : undefined
}

export interface CheckOptions {
  /**
   * Story 492: the site's page types as the import leaves them, by alias, where the bundle
   * brings types of its own. Where a page may go is asked of these, not of the site's now.
   */
  typesAfter?: ReadonlyMap<string, { name: string; allowAtRoot: boolean; allowChildren: string[] }>
  /** Story 651: the media types likewise, for where a media item may go. */
  mediaTypesAfter?: ReadonlyMap<
    string,
    {
      name: string
      allowAtRoot: boolean
      allowChildren: string[]
      /** Story 581: its properties that vary by language; absent for a type that does not. */
      varying?: ReadonlySet<string>
    }
  >
  /** Re-root the bundle here instead of at the parents it names. */
  under?: NodeRow | undefined
  /**
   * Story 459: where its pages with no parent here go, an extension's root page; media
   * and the Library stay where they are. `under`, when given, wins.
   */
  pagesUnder?: NodeRow | undefined
  /**
   * Story 459: nodes whose every difference takes the bundle's side, one only the site
   * made included: an extension's own pages, which its upgrade replaces.
   */
  takeBundle?: ReadonlySet<string>
  /** Decisions by node key: the node's (`"*"`) and its properties'. */
  resolutions?: Readonly<Record<string, NodeResolutions>>
  /** One decision for every node that needs one. */
  resolveAll?: Resolution | undefined
  /** Template aliases with a view on disk; absent means templates are not checked. */
  componentAliases?: ReadonlySet<string> | undefined
  /** Whether a media blob is present in this environment's store. */
  hasBlob?: ((key: string) => Promise<boolean>) | undefined
  allowMissingBlobs?: boolean
  /** For linking a finding to the document it is about. */
  backOfficePath?: string
  /**
   * A whole-site replace (story 105): a node's values become exactly the bundle's, and
   * one in the recycle bin here is taken back out of it rather than refused (story 476).
   */
  replace?: boolean
  /**
   * Story 980: it goes into a workspace. What the bundle has live is compared; where nothing is
   * remembered of an item its side is taken, and named; and an order both changed is asked.
   */
  staged?: boolean
  /** Publish what the bundle says was live at the source. Without it, everything lands as a draft. */
  publish?: boolean
  /** Story 836: take down what is live here and the file has unpublished, as a replace that publishes does. */
  takeDown?: boolean
  /**
   * Story 494: the member groups a rule here may name, where another site holds the
   * members: its groups and its address, or that it did not answer. Absent, the site's own.
   */
  memberGroups?: MemberGroupsElsewhere
}

/** The member groups of the site that holds this site's members, or why they are not known. */
export type MemberGroupsElsewhere =
  | { heldAt: string; names: readonly string[] }
  | { heldAt: string; unread: string }

/** The first few of a list, by name, and how many more. Pure. */
const firstFew = (names: readonly string[], few = 5): string => {
  const shown = names.slice(0, few).map((n) => `"${n}"`)
  const more = names.length - shown.length
  return more > 0 ? `${shown.join(', ')} and ${more} more` : shown.join(', ')
}

/** What the import would do to one node. */
export interface NodePlan {
  key: string
  name: string
  kind: BundleNode['kind']
  action: 'create' | 'update' | 'unchanged' | 'skip'
  /** Property aliases whose value would change. */
  changing: string[]
  /** The node's own answer. */
  resolution: Resolution | undefined
  /** Values kept as they are here, by property handle; the rest come from the bundle. */
  keepLocal?: string[]
  /** Cultures whose name stays as it is here (`""` for an invariant one); the rest take the bundle's. */
  keepNames?: string[]
  /** Where the node moves to, when the bundle moved it and the site did not (story 163). */
  moveTo?: string | null
  /** The bundle reordered it among its siblings and the site did not. */
  reorder?: boolean
  /** The site reordered it since the last import, and keeps its place. */
  keepOrder?: boolean
  /** Story 980: of a staged import, whose order it takes among its siblings; absent, nobody's. */
  order?: 'take' | 'keep'
  /** It is in the recycle bin here, and a replace takes it back out before writing it. */
  restore?: boolean
  /** Its names, where a page here the bundle does not carry has one of them already (story 739). */
  names?: Named[]
  /** Story 979: only what an answer takes is written: its state, rule and times stay as they are here. */
  keepsRest?: boolean
  /** Story 836: live here and unpublished in the file: taken down whole, or in these languages. */
  takeDown?: { cultures: string[] | null }
  /** Story 981: with `publish`, not published: a draft here would go live with it. */
  draftStays?: boolean
  /** Story 981: with `publish`, what the file has live is published first, and its draft put over it. */
  liveFirst?: boolean
}

/** What a plan takes down, by name. Pure. */
export const takenDownIn = (plan: readonly NodePlan[]): TakenDown[] =>
  plan.flatMap(({ key, name, kind, takeDown }) =>
    takeDown && (kind === 'document' || kind === 'element')
      ? [{ key, name, kind, cultures: takeDown.cultures }]
      : [],
  )

/** The set as it was live where it was made, which is what a staged import brings. Pure. */
const asLive = (set: ContentSet): ContentSet => ({
  ...set,
  nodes: set.nodes.map(({ live, ...node }) => (live ? { ...node, ...live } : node)),
})

const left = (node: BundleNode, name: string, resolution: Resolution | undefined): NodePlan => ({
  key: node.key,
  name,
  kind: node.kind,
  action: 'skip',
  changing: [],
  resolution,
})

/**
 * One field compared three ways (story 163): the site, the bundle, and what the
 * last import applied. Without a record of that, a difference is a question.
 * Pure.
 */
/** The three-way rule, now in core, where a workspace's merge shares it (story 380). */
export { threeWay } from '@crombolo/core'

export interface TransferCheck {
  bundleId: string
  findings: Finding[]
  /** What stops an import: every blocking finding, plus the unanswered ones. */
  outstanding: Finding[]
  plan: NodePlan[]
  counts: { create: number; update: number; unchanged: number; skip: number }
  /** Story 836: live here and left so, as the file doesn't say what was live. */
  staysLive?: TakenDown[]
  /** Story 978: with `replace`, what stays for the people it is for here, as the file doesn't say. */
  rulesLeft?: RuleLeft[]
}

const documentLink = (backOfficePath: string | undefined, key: string): string | null =>
  backOfficePath ? `${backOfficePath}/section/content/workspace/document/edit/${key}` : null

/** Storage-insensitive equality, so a value that round-tripped is not "changed". */
/**
 * The shop's built-in types (the Cart, a Product catalogue) a bundle names, which a site
 * with no shop has not got: the import adds them, so the pages arrive and work once a shop
 * is set up (story 576).
 */
export function shopTypesNamed(set: ContentSet): BuiltInShopType[] {
  return SYSTEM_CONTENT_TYPES.filter(
    (def) =>
      def.commerce &&
      set.manifest.dependencies.schema.contentTypes.some(
        (ct) => ct.key === def.key || ct.alias === def.alias,
      ),
  )
}

type BuiltInShopType = (typeof SYSTEM_CONTENT_TYPES)[number]

export async function checkBundle(
  db: Db,
  given: ContentSet,
  asked: CheckOptions = {},
): Promise<TransferCheck> {
  const place = asked.under ?? asked.pagesUnder
  // What only a workspace has is told to nobody who stages an import in another (story 1052).
  const notHere = asked.staged === true && typeof place?.workspaceId === 'number'
  const options = notHere ? { ...asked, under: undefined, pagesUnder: undefined } : asked
  const { set, findings } = await fitSetMedia(
    db,
    options.staged ? asLive(given) : given,
    options.mediaTypesAfter,
  )
  const fileNodes = new Map(given.nodes.map((node) => [node.key, node]))
  const plan: NodePlan[] = []
  const resolutions = options.resolutions ?? {}
  const link = (key: string) => documentLink(options.backOfficePath, key)

  // As with the exporter: read at the database's own state, or every as-of read
  // comes back empty and the check reports a clean import of nothing.
  const state = await currentSchemaState(db)
  const nodeState = { version: state.version, revision: state.revision }
  const docs = new DocumentRepository(db, { nodeState, mainOnly: true })
  const nodes = docs.nodes
  // Each kind reads through its own repository, as the import writes it: a
  // document repository reads an element or a media item back without values,
  // which made every one in a reinstalled bundle look edited here.
  const byKind = new Map<BundleNode['kind'], DocumentRepository>([['document', docs]])
  const repoFor = (kind: BundleNode['kind']): DocumentRepository => {
    const found = byKind.get(kind)
    if (found) return found
    const repo = new DocumentRepository(db, {
      nodeState,
      mainOnly: true,
      kind: isBundleFolder(kind) ? BUNDLE_FOLDERS[kind].holds : kind,
    })
    byKind.set(kind, repo)
    return repo
  }
  const types = new ContentTypeRepository(db)
  // Media types are a separate object type, so a repository reading document
  // types cannot see one. A bundle names its types in one flat list, without
  // saying which kind each is, so both are asked — and a media bundle stopped
  // being refused for a type the destination had all along.
  const mediaTypes = new ContentTypeRepository(db, { kind: 'media' })
  const dataTypes = new DataTypeRepository(db)

  const languages = new Set(
    (await new LanguageRepository(db).all()).map((l) => l.isoCode.toLowerCase()),
  )
  const carried = new Set(set.nodes.map((n) => n.key))

  const bundleFinding = (
    kind: Finding['kind'],
    code: string,
    message: string,
    subjectName = set.manifest.id,
  ): Finding => ({
    kind,
    code,
    subjectType: 'bundle',
    subjectKey: set.manifest.id,
    subjectName,
    propertyAlias: null,
    culture: null,
    message,
    link: null,
  })

  // Nothing can be compared while the values are sealed, and a check that
  // compared them as absent would report every one as cleared.
  if (set.sealed) {
    const sealed = bundleFinding(
      'blocking',
      'content-sealed',
      'this bundle’s content is encrypted — give the passphrase it was exported with to check or import it',
    )
    return {
      bundleId: set.manifest.id,
      findings: [sealed],
      outstanding: [sealed],
      plan,
      counts: { create: 0, update: 0, unchanged: 0, skip: 0 },
    }
  }
  if (notHere) findings.push(bundleFinding('blocking', PLACE_NOT_HERE, PLACE_NOT_HERE_WORDS))
  // Read again: it may have gone there since it was chosen.
  else if (place && (await nodes.byKey(place.key))?.trashed)
    findings.push(placeInBin(set.manifest.id))
  else if (typeof place?.workspaceId === 'number') {
    const workspace = await new WorkspaceRepository(db).byId(place.workspaceId)
    findings.push(
      bundleFinding(
        'blocking',
        PLACE_IN_WORKSPACE,
        `"${place.text}", which it is imported into, is only in the workspace "${workspace?.name}". Publish that first, or choose another place.`,
      ),
    )
  }
  const brought = new Set(set.nodes.map((node) => node.key))
  const tops = set.nodes.filter(
    ({ kind, parent }) => GOES_IN[kind] && !(parent && brought.has(parent)),
  )
  const under = options.under
  if (under && tops.every(({ kind }) => holdsNone(under, kind)))
    for (const { key, kind } of tops) {
      if (await nodes.byKey(key)) continue
      findings.push(
        bundleFinding(
          'blocking',
          PLACE_HOLDS_NONE,
          `"${under.text}" is ${holdsNone(under, kind)}. Choose ${GOES_IN[kind]?.choose}.`,
        ),
      )
      break
    }
  if (set.manifest.content === 'omitted')
    findings.push(
      bundleFinding(
        'auto',
        'content-omitted',
        'this bundle was exported without its content: pages are placed and named, and no value here changes',
      ),
    )

  // Every content type the bundle names, matched by key first and alias second:
  // keys are stable across environments because tooling writes them into the
  // schema files, and the alias is what a person reads in the message.
  type Resolved = { type: Awaited<ReturnType<typeof types.byKey>>; repo: ContentTypeRepository }
  const typeByAlias = new Map<string, Resolved>()
  const declared = new Set(set.manifest.dependencies.schema.contentTypes.map((t) => t.alias))
  const shopTypes = shopTypesNamed(set)
  const shopTypeAdded = new Set<string>()
  const typeFor = async (ct: {
    key: string
    alias: string
  }): Promise<Awaited<ReturnType<typeof types.byKey>>> => {
    const cached = typeByAlias.get(ct.alias)
    if (cached) return cached.type
    let found: Resolved = { type: undefined, repo: types }
    for (const repo of [types, mediaTypes]) {
      const type = (ct.key ? await repo.byKey(ct.key) : undefined) ?? (await repo.byAlias(ct.alias))
      if (type) {
        found = { type, repo }
        break
      }
    }
    if (!found.type) {
      const shop = shopTypes.find((def) => def.key === ct.key || def.alias === ct.alias)
      if (shop) {
        found = { type: systemContentTypeAggregate(shop), repo: types }
        shopTypeAdded.add(ct.alias)
      }
    }
    typeByAlias.set(ct.alias, found)
    return found.type
  }
  for (const wanted of set.manifest.dependencies.schema.contentTypes) {
    if (await typeFor(wanted)) {
      if (shopTypeAdded.has(wanted.alias))
        findings.push(
          bundleFinding(
            'auto',
            'shop-type-added',
            `the shop's "${typeByAlias.get(wanted.alias)?.type?.name}" type is added here, ready for when a shop is set up`,
            wanted.alias,
          ),
        )
      continue
    }
    findings.push(
      bundleFinding(
        'blocking',
        'missing-content-type',
        `no content type "${wanted.alias}" here — deploy schema/ before importing`,
        wanted.alias,
      ),
    )
  }

  for (const iso of set.manifest.dependencies.schema.languages) {
    if (!languages.has(iso.toLowerCase()))
      findings.push(
        bundleFinding(
          'blocking',
          'language-missing',
          `the bundle has ${iso} content but this environment has no ${iso} language`,
          iso,
        ),
      )
  }

  // Everything the bundle expects to find already here.
  const expectedRows = new Map(
    (await nodes.byKeys(set.manifest.dependencies.expected.map((e) => e.key))).map((r) => [
      r.key,
      r,
    ]),
  )
  for (const expected of set.manifest.dependencies.expected) {
    // A re-root answers the parent case: nothing else has to exist for it.
    const isParentOnly = expected.why.startsWith('parent of')
    if (isParentOnly && (options.under || options.pagesUnder)) continue
    const row = expectedRows.get(expected.key)
    if (row && !row.trashed) continue
    findings.push({
      kind: 'blocking',
      code: isParentOnly ? 'missing-parent' : 'missing-dependency',
      subjectType: 'bundle',
      subjectKey: expected.key,
      subjectName: expected.name || expected.key,
      propertyAlias: null,
      culture: null,
      message: row?.trashed
        ? `"${expected.name}" is in the recycle bin here, and the bundle needs it (${expected.why})`
        : `nothing here with the key ${expected.key} — the bundle needs it (${expected.why})`,
      link: link(expected.key),
    })
  }

  // The property editors each destination type actually uses, for the mismatch check.
  const editorsOf = new Map<string, Map<string, string>>()
  const editorsFor = async (alias: string): Promise<Map<string, string>> => {
    const cached = editorsOf.get(alias)
    if (cached) return cached
    const resolved = typeByAlias.get(alias)
    const editors = new Map<string, string>()
    if (resolved?.type) {
      const properties = await resolved.repo.resolveProperties(resolved.type.key)
      const byKey = new Map(
        (await dataTypes.byKeys(properties.map((p) => p.dataTypeKey))).map((d) => [
          d.key,
          d.editorAlias,
        ]),
      )
      for (const property of properties) {
        const editor = byKey.get(property.dataTypeKey)
        if (editor) editors.set(property.alias, editor)
      }
    }
    editorsOf.set(alias, editors)
    return editors
  }

  /**
   * A Library folder is made if it is missing and otherwise left alone, so it
   * takes none of the comparing a node with values does (story 283).
   */
  const carriedNodes = new Map(set.nodes.map((n) => [n.key, n]))
  /**
   * Why a page or a media item may not sit under `parentKey`, a new one or one the bundle moves
   * there (story 651). Asked of the types as the import leaves them where the bundle brings types
   * (`typesAfter`, `mediaTypesAfter`), and of the site's otherwise; its parent is the one the site
   * has, or the one the bundle brings.
   */
  const misplacedUnder = async (
    node: BundleNode,
    parentKey: string | null,
    typeKey = node.contentType.key,
  ): Promise<string | undefined> => {
    const media = node.kind === 'media'
    const kindTypes = media ? mediaTypes : types
    const carriedParent = parentKey === null ? undefined : carriedNodes.get(parentKey)
    const siteParent =
      parentKey === null || carriedParent ? undefined : await repoFor(node.kind).byKey(parentKey)
    const parent = carriedParent
      ? {
          alias: carriedParent.contentType.alias,
          key: carriedParent.contentType.key,
          name: carriedParent.variants[0]?.name ?? carriedParent.key,
          same: carriedParent.kind === node.kind,
        }
      : siteParent
        ? {
            alias: siteParent.contentTypeAlias,
            key: siteParent.contentTypeKey,
            name: siteParent.variants[0]?.name ?? siteParent.key,
            same: true,
          }
        : undefined
    if (parentKey !== null && !parent?.same) return undefined
    const after = media ? options.mediaTypesAfter : options.typesAfter
    const type = after?.get(node.contentType.alias)
    const parentType = parent ? after?.get(parent.alias) : undefined
    if (!media && shopPlacementAllowed(node.contentType.alias, parent?.alias)) return undefined
    if (after && type && (parent === undefined || parentType)) {
      if (!parent)
        return type.allowAtRoot ? undefined : `"${type.name}" isn't allowed at the top level.`
      return parentType?.allowChildren.includes(node.contentType.alias)
        ? undefined
        : `"${type.name}" isn't allowed under "${parent.name}".`
    }
    if (!parent || siteParent) return kindTypes.placementRefusal(typeKey, parentKey)
    const [mine, theirs] = [await kindTypes.byKey(typeKey), await kindTypes.byKey(parent.key)]
    if (!mine || !theirs) return undefined
    return theirs.allowedContentTypes.some((c) => c.contentTypeKey === mine.key)
      ? undefined
      : `"${mine.name}" isn't allowed under "${parent.name}".`
  }
  const checkFolder = async (
    node: BundleNode,
    kind: BundleFolderKind,
    name: string,
    existing: NodeRow | undefined,
    resolution: Resolution | undefined,
  ): Promise<NodePlan> => {
    const { objectType, name: called } = BUNDLE_FOLDERS[kind]
    const planned = (action: NodePlan['action']): NodePlan => ({
      key: node.key,
      name,
      kind: node.kind,
      action,
      changing: [],
      resolution,
    })
    const finding = (kind: Finding['kind'], code: string, message: string) =>
      findings.push({
        kind,
        code,
        subjectType: 'document',
        subjectKey: node.key,
        subjectName: name,
        propertyAlias: null,
        culture: null,
        message,
        link: null,
      })
    if (resolution === 'skip') return planned('skip')
    if (existing && existing.objectType !== objectType) {
      finding('blocking', 'folder-key-taken', `the key of the folder "${name}" is in use here`)
      return planned('skip')
    }
    const parent = node.parent ? carriedNodes.get(node.parent) : undefined
    if (parent && parent.kind !== kind) {
      finding('blocking', 'folder-parent-invalid', `"${name}" sits under something not a folder`)
      return planned('skip')
    }
    if (existing && !existing.trashed) return planned('unchanged')
    const atTop = !parent
    const under = toldUnder(options, kind)
    if (atTop && under && under.objectType !== objectType) {
      finding(
        'blocking',
        'folder-under-invalid',
        `the folder "${name}" can only be placed under another ${called}`,
      )
      return planned('skip')
    }
    if (existing) {
      finding('auto', 'folder-restored', `"${name}" comes back out of the recycle bin`)
      return planned('create')
    }
    const parentHere = atTop
      ? (under ?? (node.parent ? await nodes.byKey(node.parent) : undefined))
      : await nodes.byKey(parent.key)
    const namesakes =
      atTop && !parentHere && node.parent
        ? []
        : await nodes.childrenNamed(parentHere?.id ?? -1, [objectType], name)
    if (namesakes.length > 0)
      finding(
        'auto',
        'folder-beside-namesake',
        `a folder called "${name}" is already here; this one keeps its own key and sits beside it`,
      )
    finding('auto', 'new-node', `the folder "${name}" is new here`)
    return planned('create')
  }

  const answersTo = readAnswers(options)
  const foundAs = (row: NodeRow | undefined): Found =>
    !row ? 'nowhere' : row.trashed ? 'bin' : 'here'

  /** Whether what a node belongs under is here, or is brought. */
  const hasParent = async (key: string | null): Promise<boolean> => {
    if (key === null) return true
    const brought = carriedNodes.has(key)
    const here = await nodes.byKey(key)
    if (brought && !answersTo(key, foundAs(here)).skips) return true
    return here !== undefined && !here.trashed
  }
  const nameOf = async (key: string | null): Promise<string | null> =>
    key === null
      ? null
      : (carriedNodes.get(key)?.variants[0]?.name ?? (await nodes.byKey(key))?.text ?? key)
  const orderSides = new Map<string, PlaceSide>()

  /** What a value that is written refers to, where no answer accepts that it may be missing. */
  const needed = new Set<string>()

  findings.push(...(await answersInVain(db, set, options.resolutions ?? {})))

  const siblingNames = new Map<string, Set<string>>()
  /** Where each page that is here stands, and what it is called (story 739). */
  const standing = new Map<string, { parentKey: string | null; names: Named[] }>()
  // What earlier imports applied: the third side of every comparison below.
  const appliedBefore = await new ContentAppliedRepository(db).byKeys(set.nodes.map((n) => n.key))
  const mayBeMisplaced = new Set(
    set.nodes.flatMap((n) =>
      appliedBefore.get(n.key)?.parent === n.parent && n.parent ? [n.key] : [],
    ),
  )
  const atTop = (await nodes.byKeys([...mayBeMisplaced])).filter(
    (row) => row.parentId === SystemNodes.Root && !row.trashed,
  )
  const misplacedBefore =
    options.replace || atTop.length === 0
      ? new Set<string>()
      : await misplacedByImport(
          db,
          atTop.map((row) => row.key),
        )
  const undoneBefore = await madeAndUndone(
    db,
    set.nodes.flatMap((n) => (appliedBefore.has(n.key) ? [] : [n.key])),
  )

  for (const node of set.nodes) {
    const name = node.variants[0]?.name ?? node.key
    const existing = await nodes.byKey(node.key)
    const answers = answersTo(node.key, foundAs(existing))
    const resolution = answers.whole
    const here = existing !== undefined && !existing.trashed
    /** Whether an answer keeps a field as it is here, so nothing the bundle has of it is written. */
    const keeps = (v: BundleValue) =>
      here && answers.field(v.property, v.culture, v.environment) === 'keep-local'
    if (isBundleFolder(node.kind)) {
      plan.push(await checkFolder(node, node.kind, name, existing, resolution))
      continue
    }
    const editors = await editorsFor(node.contentType.alias)
    const typeMissing = !(await typeFor(node.contentType))

    if (answers.skips) {
      plan.push({ key: node.key, name, kind: node.kind, action: 'skip', changing: [], resolution })
      continue
    }

    // A node whose type the manifest never declared. The loop above only
    // validates what the manifest lists, so without this a bundle whose
    // manifest and nodes disagree would import part of itself and say nothing.
    if (typeMissing && !declared.has(node.contentType.alias))
      findings.push({
        kind: 'blocking',
        code: 'missing-content-type',
        subjectType: node.kind === 'media' ? 'media' : 'document',
        subjectKey: node.key,
        subjectName: name,
        propertyAlias: null,
        culture: null,
        message: `"${name}" is a "${node.contentType.alias}", which does not exist here and the bundle never declared`,
        link: null,
      })

    for (const variant of node.variants) {
      if (answers.keepsRest && !answers.takesPart) continue
      if (variant.culture && !languages.has(variant.culture.toLowerCase()))
        findings.push({
          kind: 'blocking',
          code: 'language-missing',
          subjectType: node.kind === 'media' ? 'media' : 'document',
          subjectKey: node.key,
          subjectName: name,
          propertyAlias: null,
          culture: variant.culture,
          message: `"${name}" has ${variant.culture} content and this environment has no ${variant.culture} language`,
          link: link(node.key),
        })
    }

    // Properties the destination type no longer has, and editors that changed
    // under them. A retired property is a value the import drops; a changed
    // editor is a value it would store in the wrong shape, so that one blocks.
    if (!typeMissing) {
      for (const value of node.values) {
        if (keeps(value)) continue
        const editor = editors.get(value.property)
        if (editor === undefined) {
          findings.push({
            kind: 'auto',
            code: 'missing-property',
            subjectType: node.kind === 'media' ? 'media' : 'document',
            subjectKey: node.key,
            subjectName: name,
            propertyAlias: value.property,
            culture: value.culture,
            message: `"${node.contentType.alias}" has no property "${value.property}" here, so its value is not imported`,
            link: link(node.key),
          })
          continue
        }
        // Editors Umbraco 19 split from one store the same values (story 630).
        if (value.editor && editorAlias18(editor) !== editorAlias18(value.editor))
          findings.push({
            kind: 'blocking',
            code: 'editor-mismatch',
            subjectType: node.kind === 'media' ? 'media' : 'document',
            subjectKey: node.key,
            subjectName: name,
            propertyAlias: value.property,
            culture: value.culture,
            message: `"${value.property}" was ${value.editor} where the bundle was made and is ${editor} here`,
            link: link(node.key),
          })
      }
    }

    // References inside values that resolve to nothing here and are not carried.
    const referenced = new Set<string>()
    for (const value of node.values.filter((v) => !keeps(v)))
      for (const key of value.references ?? referenceCandidates(value.value)) referenced.add(key)
    const outside = [...referenced].filter((key) => !carried.has(key))
    const accepted = resolutions[node.key]?.[WHOLE_NODE] === 'take-bundle'
    if (!accepted) for (const key of outside) needed.add(key)
    const present = new Set((await nodes.byKeys(outside)).map((r) => r.key))
    for (const key of outside) {
      if (present.has(key)) continue
      // Only report what the bundle itself said was a reference. A candidate
      // the exporter never resolved was never a reference.
      if (!set.manifest.dependencies.expected.some((e) => e.key === key)) continue
      findings.push({
        kind: accepted ? 'auto' : 'person',
        code: 'unresolved-reference',
        subjectType: node.kind === 'media' ? 'media' : 'document',
        subjectKey: node.key,
        subjectName: name,
        propertyAlias: null,
        culture: null,
        message: `a value on "${name}" refers to ${key}, which is not here and not in the bundle`,
        link: link(node.key),
      })
    }

    if (
      node.kind === 'media' &&
      options.hasBlob &&
      !options.allowMissingBlobs &&
      !(answers.keepsRest && !answers.takesPart)
    ) {
      for (const blob of set.manifest.blobs.filter((b) => b.node === node.key)) {
        if (blob.included || (await options.hasBlob(blob.key))) continue
        findings.push({
          kind: 'person',
          code: 'missing-blob',
          subjectType: 'media',
          subjectKey: node.key,
          subjectName: name,
          propertyAlias: null,
          culture: null,
          message: `the file "${blob.key}" for "${name}" is not in this environment's media store`,
          link: null,
        })
      }
    }

    if (!existing) {
      const under = underOf(options, node.kind)?.key
      const told = under ? undefined : toldUnder(options, node.kind)
      const placed = await hasParent(node.parent)
      if (told && placed && !carriedNodes.has(node.parent as string))
        findings.push({
          kind: 'auto',
          code: NOT_UNDER,
          subjectType: node.kind === 'media' ? 'media' : 'document',
          subjectKey: node.key,
          subjectName: name,
          propertyAlias: null,
          culture: null,
          message: `"${name}" goes where the file has it, as "${told.text}" is ${holdsNone(told, node.kind)?.replace(',', '')}.`,
          link: null,
        })
      // Story 984: one not brought by choice has a blocking finding of its own.
      if (!placed && !under && (told || carriedNodes.has(node.parent as string)))
        findings.push({
          kind: 'auto',
          code: 'no-parent',
          subjectType: node.kind === 'media' ? 'media' : 'document',
          subjectKey: node.key,
          subjectName: name,
          propertyAlias: null,
          culture: null,
          message: topLevelWords(name),
          link: null,
        })
      // A sibling of the same name is a URL clash, which is a person's call. A blueprint has no URL.
      const parentKey = under ?? (placed ? node.parent : null)
      const beside = `${parentKey ?? ''} ${name}`
      const siblings =
        siblingNames.get(beside) ??
        new Set(
          (
            await nodes.childrenNamed(
              parentKey ? ((await nodes.byKey(parentKey))?.id ?? 0) : -1,
              [ObjectTypes.Document, ObjectTypes.Media, ObjectTypes.Element],
              name,
            )
          ).map((r) => r.text ?? ''),
        )
      siblingNames.set(beside, siblings)
      // Story 739: a page beside one of its name takes a free one, said below. A replace keeps
      // the names its file has, as two of one name may stand side by side.
      const asks = (node.kind === 'media' || node.kind === 'element') && !options.replace
      if (asks && siblings.has(name))
        findings.push({
          kind: 'person',
          code: 'name-collision',
          subjectType: node.kind === 'media' ? 'media' : 'document',
          subjectKey: node.key,
          subjectName: name,
          propertyAlias: null,
          culture: null,
          message: `something called "${name}" is already here, so the two would share a URL`,
          link: null,
        })
      // Stories 492, 984: one placed where its type is not allowed still arrives, and is named.
      if (node.kind === 'document' || node.kind === 'media') {
        const misplaced = await misplacedUnder(node, parentKey ?? null)
        if (misplaced)
          findings.push({
            kind: 'auto',
            code: 'misplaced',
            subjectType: node.kind,
            subjectKey: node.key,
            subjectName: name,
            propertyAlias: null,
            culture: null,
            message: `${misplaced} It is placed there as the bundle has it; a change carrying it to another site names it for acceptance.`,
            link: null,
          })
      }
      plan.push({
        key: node.key,
        name,
        kind: node.kind,
        action: 'create',
        changing: node.values.map((v) => v.property),
        resolution,
        ...(options.publish && node.live ? { liveFirst: true } : {}),
      })
      findings.push({
        kind: 'auto',
        code: 'new-node',
        subjectType: node.kind === 'media' ? 'media' : 'document',
        subjectKey: node.key,
        subjectName: name,
        propertyAlias: null,
        culture: null,
        message:
          node.kind === 'media'
            ? `"${name}" is new here and media is live as soon as it lands`
            : `"${name}" is new here and arrives as a draft`,
        link: null,
      })
      continue
    }

    // A replace takes a node of the same type back out of the recycle bin (story 105).
    const revive =
      existing.trashed &&
      options.replace === true &&
      node.contentType.key !== undefined &&
      (await repoFor(node.kind).byKey(node.key))?.contentTypeKey === node.contentType.key
    if (existing.trashed && !revive) {
      findings.push({
        kind: 'blocking',
        code: 'local-trashed',
        subjectType: node.kind === 'media' ? 'media' : 'document',
        subjectKey: node.key,
        subjectName: name,
        propertyAlias: null,
        culture: null,
        message: `"${name}" is in the recycle bin here; importing over it would revive it silently`,
        link: link(node.key),
      })
      plan.push({ key: node.key, name, kind: node.kind, action: 'skip', changing: [], resolution })
      continue
    }

    const decided = await threeWayPlan(
      node,
      name,
      existing,
      appliedBefore.get(node.key),
      editors,
      answers,
    )
    findings.push(...decided.findings)
    plan.push(revive ? { ...decided.plan, restore: true } : decided.plan)
  }

  // Story 979: what only a value answered for refers to, or one left out, isn't waited for.
  {
    const written = new Set(plan.flatMap((p) => (p.action === 'skip' ? [] : [p.key])))
    const referred = new Set<string>()
    for (const node of set.nodes) {
      for (const value of node.values)
        for (const key of value.references ?? referenceCandidates(value.value)) referred.add(key)
      if (node.access && written.has(node.key))
        for (const key of [node.access.loginNode, node.access.errorNode]) needed.add(key)
    }
    for (const finding of findings.splice(0))
      if (
        finding.code !== 'missing-dependency' ||
        needed.has(finding.subjectKey as string) ||
        !referred.has(finding.subjectKey as string)
      )
        findings.push(finding)
  }

  /**
   * What the bundle would change on a node that is here, field by field, three
   * ways (story 163): taken where only the bundle changed, kept where only the
   * site did, and asked where both did — or, for a node no import has recorded,
   * wherever the two differ, as before.
   */
  async function threeWayPlan(
    node: BundleNode,
    name: string,
    existing: NodeRow,
    base: AppliedState | undefined,
    editors: ReadonlyMap<string, string>,
    answers: ItemAnswers,
  ): Promise<{ plan: NodePlan; findings: Finding[] }> {
    const out: Finding[] = []
    const { whole: resolution, keepsRest } = answers
    const subjectType = node.kind === 'media' ? 'media' : 'document'
    const current = await repoFor(node.kind).byKey(node.key)
    if (current)
      standing.set(node.key, {
        parentKey: current.parentKey,
        names: current.variants.map(({ culture, name }) => ({ culture, name })),
      })
    const currentByKey = new Map(
      (current?.values ?? []).map((v) => [
        appliedValueKey(v.alias, v.culture, v.segment, v.environment),
        v,
      ]),
    )
    // An extension's own page takes the bundle's side of every difference (story 459), and
    // so does every node in a whole-site replace, however often the file was imported before.
    const takesAll = options.replace === true || options.takeBundle?.has(node.key) === true
    // An uploaded file's address is kept by itself, or as the `src` of an object.
    const comparable = (value: unknown, editor: string | undefined) =>
      BLOCK_EDITORS.has(editor ?? '')
        ? blocksCompared(value)
        : editor === UPLOAD_FIELD_EDITOR_ALIAS
          ? (fileAddress(value) ?? value)
          : value
    /** Story 1038: said where a content file of an earlier release has one text for several languages. */
    const languagesLost = async (value: unknown, mine: unknown): Promise<string | undefined> => {
      const own = options.takeBundle?.has(node.key)
      const lost = isFromContentFiles(set.manifest) && !own ? blockLanguagesLost(value, mine) : []
      if (lost.length === 0) return undefined
      const said: string[] = []
      for (const { type, key, cultures } of lost)
        said.push(
          `the "${(await types.byKey(type))?.name ?? type}" block ${key} loses its text in ${cultures.join(', ')}`,
        )
      return `the content file, as one written before 0.117.0, doesn't say which language a block's text is in: ${said.join('; ')}. Export it again to keep it`
    }
    const threeWay: typeof threeWayOf = takesAll
      ? (mine, theirs, base) => (threeWayOf(mine, theirs, base) === 'same' ? 'same' : 'take')
      : threeWayOf
    const keepLocal: string[] = []
    const keepNames: string[] = []
    const changing = new Set<string>()
    const taken: string[] = []
    const kept: string[] = []
    /** Of a staged import, what the bundle replaces with nothing remembered to compare with. */
    const replaced: string[] = []
    const heldHere = (value: unknown) => value !== undefined && value !== null && value !== ''
    let taking = false
    /** The languages a value is taken in. */
    const takenIn = new Set<string>()
    let asked = 0
    const ask = (alias: string, culture: string | null, what: string, why?: string) => {
      asked += 1
      out.push({
        kind: 'person',
        code: 'local-edit',
        subjectType,
        subjectKey: node.key,
        subjectName: name,
        propertyAlias: alias,
        culture,
        message: why
          ? `"${name}" is already here, and ${why}`
          : `"${name}" is already here and its ${what}${culture ? ` (${culture})` : ''} differs from the bundle's${base ? ', and both changed since it was last imported' : ''}`,
        link: link(node.key),
      })
      return 'asked' as const
    }
    /** What becomes of a difference: an answer decides it, whoever changed what since the last import. */
    const decide = (said: Side | undefined, side: PlaceSide, unanswered: () => 'asked') =>
      said === 'keep-local'
        ? 'keep'
        : said === 'take-bundle'
          ? 'take'
          : side === 'ask'
            ? unanswered()
            : side

    const remembered = appliedReader(base, [
      ...(current?.values ?? []),
      ...node.values.map((v) => ({ ...v, alias: v.property })),
    ])
    for (const value of node.values) {
      if (!editors.has(value.property)) continue
      const { culture, segment, environment } = value
      const key = appliedValueKey(value.property, culture, segment, environment)
      const mine = currentByKey.get(key)?.value
      const last = remembered({ alias: value.property, culture, segment, environment })
      const editor = editors.get(value.property)
      const compared = threeWay(
        comparable(mine, editor),
        comparable(value.value, editor),
        last && { value: comparable(last.value, editor) },
      )
      if (compared === 'same') continue
      const loses =
        compared !== 'keep' && BLOCK_EDITORS.has(editor ?? '')
          ? await languagesLost(value.value, mine)
          : undefined
      const unsaid = !loses && options.staged === true && compared === 'ask' && last === undefined
      const side = loses ? 'ask' : unsaid ? 'take' : compared
      changing.add(value.property)
      const handle = propertyHandle(value.property, culture, environment)
      const answer = answers.field(value.property, culture, environment)
      const decision = decide(answer, side, () =>
        ask(
          propertyHandle(value.property, null, environment),
          culture,
          environment ? `${value.property} for ${environment}` : value.property,
          loses,
        ),
      )
      if (unsaid) {
        if (!answer && heldHere(mine))
          replaced.push(
            `${value.property}${environment ? ` for ${environment}` : ''}${culture ? ` (${culture})` : ''}`,
          )
        if (decision === 'take') {
          taking = true
          takenIn.add(culture ?? '')
        } else keepLocal.push(handle)
        continue
      }
      if (decision === 'keep') {
        keepLocal.push(handle)
        if (side === 'keep') kept.push(handle)
      } else if (decision === 'take') {
        taking = true
        takenIn.add(value.culture ?? '')
        if (side === 'take') taken.push(handle)
      }
    }
    // A replace clears what the bundle lacks, but for what an answer keeps.
    if (options.replace) {
      const carries = new Set(
        node.values.map((v) => appliedValueKey(v.property, v.culture, v.segment, v.environment)),
      )
      for (const [key, { alias, culture, environment }] of currentByKey)
        if (!carries.has(key) && answers.field(alias, culture, environment) === 'keep-local')
          keepLocal.push(propertyHandle(alias, culture, environment))
    }

    // Names: a node no import has recorded takes the bundle's, as it always has.
    if (current)
      for (const variant of node.variants) {
        const culture = variant.culture ?? ''
        const mine = current.variants.find((v) => (v.culture ?? '') === culture)?.name
        const compared = base
          ? threeWay(mine, variant.name, { value: base.names[culture] })
          : mine === variant.name
            ? 'same'
            : 'take'
        // Story 1022: what an import undone since had named is asked about, as its values are.
        const side =
          compared === 'take' &&
          !base &&
          !options.staged &&
          !takesAll &&
          mine !== undefined &&
          undoneBefore.has(node.key)
            ? 'ask'
            : compared
        if (side === 'same') continue
        // A value taken in a language it isn't in here brings its name there too.
        const said =
          mine === undefined && takenIn.has(culture) ? 'take-bundle' : answers.name(variant.culture)
        const decision = decide(said, side, () => ask(NAME_HANDLE, variant.culture, 'name'))
        if (decision === 'keep') {
          keepNames.push(culture)
          if (side === 'keep') kept.push(propertyHandle(NAME_HANDLE, variant.culture))
        } else if (decision === 'take') {
          taking = true
          if (base && side === 'take') taken.push(propertyHandle(NAME_HANDLE, variant.culture))
          else if (options.staged && !base && !said && !takesAll && heldHere(mine))
            replaced.push(`name${variant.culture ? ` (${variant.culture})` : ''}`)
        }
      }

    // Place and order follow the bundle where an import recorded them or a replace takes them,
    // and only where the bundle is placed where it says.
    let moveTo: string | null | undefined
    let keepOrder = false
    if (!toldUnder(options, node.kind)) {
      const parentNow = current?.parentKey ?? null
      const found = placeSide(parentNow, node.parent, base, misplacedBefore.has(node.key))
      const side = takesAll && found !== 'same' ? 'take' : found
      const answered = answers.place()
      const wanted =
        side === 'same'
          ? 'same'
          : side === 'unsaid' && !answered
            ? options.staged
              ? 'take'
              : 'left'
            : decide(answered, side, () => ask(PARENT_HANDLE, null, 'place in the tree'))
      const there = found === 'same' || (await hasParent(node.parent))
      // One an import placed is moved or stops it, as it always has.
      const decision =
        wanted === 'take' && !there && (takesAll || side === 'unsaid' || answered) ? 'left' : wanted
      if (decision === 'left')
        out.push({
          kind: 'auto',
          code: PLACE_LEFT,
          subjectType,
          subjectKey: node.key,
          subjectName: name,
          propertyAlias: null,
          culture: null,
          message: placeLeftWords(name, await nameOf(parentNow), await nameOf(node.parent), there),
          link: link(node.key),
        })
      if (decision === 'take') {
        // Story 980: what no import placed is named in its workspace where it isn't allowed.
        const refused =
          (node.kind === 'document' || node.kind === 'media') &&
          !(options.staged && side === 'unsaid')
            ? await misplacedUnder(
                node,
                node.parent,
                current?.contentTypeKey ?? node.contentType.key ?? '',
              )
            : undefined
        if (refused)
          out.push({
            kind: 'blocking',
            code: 'move-refused',
            subjectType,
            subjectKey: node.key,
            subjectName: name,
            propertyAlias: null,
            culture: null,
            message: `the bundle moves "${name}", but ${refused}`,
            link: link(node.key),
          })
        else {
          moveTo = node.parent
          taking = true
          if (options.staged && side === 'unsaid' && !answered) replaced.push('place')
          else taken.push(PARENT_HANDLE)
        }
      } else if (side === 'keep' && decision === 'keep') kept.push(PARENT_HANDLE)
      const parentHere = moveTo !== undefined ? moveTo : parentNow
      if (parentHere === node.parent && isOrdered(node.kind)) {
        const order = orderSide(existing.sortOrder, node.sortOrder, base)
        orderSides.set(node.key, answered === 'take-bundle' && order === 'keep' ? 'take' : order)
        keepOrder = answered
          ? answered === 'keep-local'
          : !takesAll && !options.staged && order === 'keep'
      }
    }

    if (taken.length > 0)
      out.push({
        kind: 'auto',
        code: 'bundle-changed',
        subjectType,
        subjectKey: node.key,
        subjectName: name,
        propertyAlias: null,
        culture: null,
        message: `"${name}" changed in the bundle since it was last imported, and not here: ${taken.join(', ')} will be updated`,
        link: link(node.key),
      })
    if (kept.length > 0)
      out.push({
        kind: 'auto',
        code: 'local-kept',
        subjectType,
        subjectKey: node.key,
        subjectName: name,
        propertyAlias: null,
        culture: null,
        message: `"${name}" was changed here since it was last imported, and not in the bundle: ${kept.join(', ')} stays as it is`,
        link: link(node.key),
      })

    if (replaced.length > 0)
      out.push({
        kind: 'auto',
        code: REPLACED_HERE,
        subjectType,
        subjectKey: node.key,
        subjectName: name,
        propertyAlias: null,
        culture: null,
        message: `"${name}" has the bundle's ${replaced.join(', ')} in place of what is here, as no earlier import of it is remembered`,
        link: link(node.key),
      })

    if (options.staged) {
      const stays = await staysDraft(node, current, answers, taken)
      if (stays)
        return {
          plan: { ...left(node, name, resolution), draftStays: true },
          findings: [draftFinding(node, name, stays.live)],
        }
    }

    // One kept but for a part of it is published only with that part, and where it is live.
    const goes =
      keepsRest && !(taking && current?.published)
        ? {}
        : await goesLive(node, current, (alias, culture, environment) =>
            alias === undefined
              ? !keepNames.includes(culture ?? '')
              : editors.has(alias) &&
                answers.field(alias, culture, environment) !== 'keep-local' &&
                !keepLocal.includes(propertyHandle(alias, culture, environment)),
          )
    if (goes.draftStays) out.push(draftFinding(node, name, current?.published === true))

    const changes = taking || asked > 0 || goes.liveFirst === true
    return {
      plan: {
        key: node.key,
        name,
        kind: node.kind,
        action: changes ? 'update' : 'unchanged',
        changing: [...changing],
        resolution,
        keepLocal,
        ...(keepNames.length > 0 ? { keepNames } : {}),
        ...(moveTo !== undefined ? { moveTo } : {}),
        ...(keepOrder ? { keepOrder, ...(options.staged ? { order: 'keep' as const } : {}) } : {}),
        ...(keepsRest ? { keepsRest } : {}),
        ...goes,
      },
      findings: out,
    }
  }

  function draftFinding(node: BundleNode, name: string, live: boolean): Finding {
    return {
      kind: 'auto',
      code: 'draft-stays',
      subjectType: node.kind === 'element' ? 'element' : 'document',
      subjectKey: node.key,
      subjectName: name,
      propertyAlias: null,
      culture: null,
      message: draftStaysWords(name, live),
      link: link(node.key),
    }
  }

  /** Whether an item is left out of a staged import for a draft of it here, and if so whether it is live. */
  async function staysDraft(
    node: BundleNode,
    draft: DocumentAggregate | undefined,
    answers: ItemAnswers,
    taken: readonly string[],
  ): Promise<{ live: boolean } | undefined> {
    if (options.replace || !draft || (node.kind !== 'document' && node.kind !== 'element')) return
    if (!node.variants.some((v) => v.published) || (!draft.published && !options.publish)) return
    if (answers.keepsRest && !answers.takesPart) return
    if (set.manifest.snapshot === 'drafts' && !set.manifest.saysLive) return
    if (draft.variants.every((v) => v.state === 'Published')) return
    const here = { draft, live: await repoFor(node.kind).byKeyLive(node.key) }
    const takes: Takes = (alias, culture, environment) =>
      (alias === undefined ? answers.name(culture) : answers.field(alias, culture, environment)) ===
        'take-bundle' || taken.includes(propertyHandle(alias ?? NAME_HANDLE, culture, environment))
    return draftUnfinished(fileNodes.get(node.key) ?? node, here, takes)
      ? { live: draft.published }
      : undefined
  }

  /** Story 981: how an item that is here is published, where the import publishes it. */
  async function goesLive(
    node: BundleNode,
    draft: DocumentAggregate | undefined,
    takes: Takes,
  ): Promise<Pick<NodePlan, 'draftStays' | 'liveFirst'>> {
    if (!options.publish || !draft || node.kind === 'media') return {}
    if (!node.variants.some((v) => v.published)) return {}
    const settled = draft.variants.every((v) => v.state === 'Published')
    if (settled && !node.live) return {}
    const here = { draft, live: await repoFor(node.kind).byKeyLive(node.key) }
    if (!options.replace && draftUnfinished(node, here, takes)) return { draftStays: true }
    const whole = options.replace === true
    return node.live && !liveAlready(node, here, takes, whole) ? { liveFirst: true } : {}
  }

  // Story 739: a replace keeps what the file holds, and two pages of one name in it stay so.
  if (!options.replace) {
    const planned = new Map(
      plan.filter((entry) => entry.action !== 'skip').map((entry) => [entry.key, entry]),
    )
    const arrivals: Arrival[] = []
    for (const node of set.nodes) {
      const entry = planned.get(node.key)
      if (node.kind !== 'document' || !entry) continue
      const names = node.variants.map(({ culture, name }) => ({ culture, name }))
      const here = standing.get(node.key)
      if (!here) {
        const above =
          node.parent && (planned.has(node.parent) || (await nodes.byKey(node.parent)))
            ? node.parent
            : (underOf(options, node.kind)?.key ?? null)
        arrivals.push({ key: node.key, parentKey: above, names })
        continue
      }
      const kept = (n: Named) => entry.keepNames?.includes(n.culture ?? '') === true
      arrivals.push({
        key: node.key,
        parentKey: entry.moveTo === undefined ? here.parentKey : entry.moveTo,
        names: names.map((n) =>
          kept(n) ? { ...n, name: nameIn(here.names, n.culture) ?? n.name } : n,
        ),
        ...(entry.moveTo === undefined
          ? { gave: (n: Named) => nameIn(here.names, n.culture) !== n.name }
          : {}),
      })
    }
    const { names, taken } = await repoFor('document').namesArriving(arrivals, {
      together: new Set(arrivals.map((a) => a.key)),
    })
    for (const [key, given] of names) (planned.get(key) as NodePlan).names = given
    for (const t of taken)
      findings.push({
        kind: 'auto',
        code: 'name-collision',
        subjectType: 'document',
        subjectKey: t.key,
        subjectName: t.asked,
        propertyAlias: null,
        culture: t.culture,
        message: nameTakenWords(t),
        link: null,
      })
  }

  // Story 456: what a node would hold once written is held to Umbraco's block rules
  // before anything is written, as a save through the API is; a refusal names
  // each page, property and path.
  for (const entry of plan) {
    if (entry.action !== 'create' && entry.action !== 'update') continue
    const node = set.nodes.find((n) => n.key === entry.key)
    if (!node || isBundleFolder(node.kind)) continue
    const type = await typeFor(node.contentType)
    if (!type) continue
    const keep = new Set(entry.keepLocal ?? [])
    const merged = new Map<string, DocumentValue>()
    const put = (v: DocumentValue) =>
      merged.set(appliedValueKey(v.alias, v.culture, v.segment, v.environment), v)
    if (entry.action === 'update')
      // A replace clears what the bundle lacks, but for what is kept.
      for (const v of (await repoFor(node.kind).byKey(node.key))?.values ?? [])
        if (
          !options.replace ||
          entry.keepsRest ||
          keep.has(propertyHandle(v.alias, v.culture, v.environment))
        )
          put(v)
    for (const { property, references: _, editor: __, ...v } of node.values)
      if (v.value !== undefined && !keep.has(propertyHandle(property, v.culture, v.environment)))
        put({ ...v, alias: property })
    const held = [...merged.values()]
    const problems = async (environment: string | undefined) =>
      repoFor(node.kind).validate(
        {
          contentTypeKey: type.key,
          values: forEnvironment(held, environment),
          variants: node.variants.map((v) => ({
            culture: v.culture,
            segment: v.segment,
            name: v.name,
          })),
        },
        null,
        'blocks',
      )
    const errors = await problems(undefined)
    const told = new Set(errors.map((error) => JSON.stringify(error)))
    for (const environment of new Set(held.flatMap((v) => v.environment ?? [])))
      for (const error of await problems(environment))
        if (!told.has(JSON.stringify(error)))
          errors.push({ ...error, alias: propertyHandle(error.alias, null, environment) })
    const name = node.variants[0]?.name ?? node.key
    for (const error of errors)
      findings.push({
        kind: 'blocking',
        code: 'invalid-blocks',
        subjectType: node.kind === 'media' ? 'media' : 'document',
        subjectKey: node.key,
        subjectName: name,
        propertyAlias: error.alias,
        culture: error.culture,
        message: `"${name}" would hold what a save refuses, at ${validationPath(error)}: ${error.messages.join(' ')}`,
        link: link(node.key),
      })
  }

  // The bundle's order among those it carries: a replace takes it whoever moved one (story 947),
  // and an import where it changed since the last one, and not here.
  {
    const planned = new Map(plan.map((entry) => [entry.key, entry]))
    const carried = set.nodes.filter((node) => {
      const entry = planned.get(node.key)
      return (
        isOrdered(node.kind) &&
        entry?.action !== 'skip' &&
        !entry?.keepOrder &&
        (options.replace === true || orderSides.has(node.key))
      )
    })
    const rows = new Map(
      (
        await nodes.byKeys([
          ...new Set(carried.flatMap((n) => (n.parent ? [n.key, n.parent] : [n.key]))),
        ])
      ).map((row) => [normaliseUuid(row.key), row]),
    )
    const beside = Map.groupBy(carried, (node) => `${node.kind}:${node.parent ?? ''}`)
    for (const group of beside.values()) {
      const parent = group[0]?.parent
      const parentId = parent ? rows.get(normaliseUuid(parent))?.id : SystemNodes.Root
      const here = group.flatMap((node) => {
        const row = rows.get(normaliseUuid(node.key))
        return row && !row.trashed && row.parentId === parentId ? [row] : []
      })
      const now = asShown(here)
      const sides = new Set(group.map((node) => orderSides.get(node.key)))
      const ordered = inBundleOrder(here, group)
      if (options.staged && !options.replace) {
        if (!(await stagedOrder(group, here, now, ordered, planned))) continue
      } else if (!options.replace && !sides.has('take')) {
        const changed = ordered.some((row, index) => row !== now[index])
        if (!sides.has('unsaid') || !changed) continue
        const said = group.filter((node) => !node.orderUnsaid)
        if (said.length === 0) continue
        if (!said.every((n) => answersTo(n.key, 'here').place() === 'take-bundle')) {
          const above = await nameOf(parent ?? null)
          findings.push(
            bundleFinding(
              'auto',
              ORDER_LEFT,
              `What is ${above === null ? 'at the top level' : `under "${above}"`} is in another order here than in the bundle. No import put it in order here, so it stays.`,
              above ?? undefined,
            ),
          )
          continue
        }
      }
      for (const node of group) {
        const entry = planned.get(node.key)
        if (entry?.moveTo !== undefined) entry.reorder = true
      }
      for (const [index, row] of ordered.entries()) {
        const entry = planned.get(normaliseUuid(row.key))
        if (!entry || row === now[index]) continue
        entry.reorder = true
        if (entry.action === 'unchanged') entry.action = 'update'
      }
    }
  }

  /**
   * Story 980: whether a staged import takes the bundle's order of some siblings. Each side's is
   * compared with the order it had as they were last imported, and asked of where both changed.
   */
  async function stagedOrder(
    group: readonly BundleNode[],
    here: readonly NodeRow[],
    now: readonly NodeRow[],
    ordered: readonly NodeRow[],
    planned: ReadonlyMap<string, NodePlan>,
  ): Promise<boolean> {
    if (ordered.every((row, index) => row === now[index])) return false
    if (group.every((node) => node.orderUnsaid)) return false
    const decided = (order: 'take' | 'keep') => {
      for (const node of group) {
        const entry = planned.get(node.key)
        if (entry) entry.order = order
      }
      return order === 'take'
    }
    const parent = group[0]?.parent ?? null
    const answered = new Map(group.map((node) => [node.key, answersTo(node.key, 'here').place()]))
    if (group.some((node) => options.takeBundle?.has(node.key))) return decided('take')
    const last = new Map(
      here.flatMap((row) => {
        const key = normaliseUuid(row.key)
        const state = appliedBefore.get(key)
        return state && (state.parent ?? null) === parent ? [[row, state] as const] : []
      }),
    )
    const known = now.filter((row) => last.has(row))
    const moved = (rows: readonly NodeRow[], at: 'sortOrder' | 'bundleSortOrder') =>
      [...rows]
        .sort((a, b) => (last.get(a)?.[at] ?? 0) - (last.get(b)?.[at] ?? 0))
        .some((row, index) => row !== rows[index])
    const mine = moved(known, 'sortOrder')
    const theirs = moved(
      ordered.filter((row) => last.has(row)),
      'bundleSortOrder',
    )
    const above = await nameOf(parent)
    const said = (code: string, message: string) =>
      findings.push(bundleFinding('auto', code, message, above ?? undefined))
    if ([...answered.values()].every((side) => side === 'take-bundle')) return decided('take')
    if (known.length < 2) {
      if (here.length - known.length > 1)
        said(
          REPLACED_HERE,
          `What is ${above === null ? 'at the top level' : `under "${above}"`} has the bundle's order in place of the one here, as no earlier import of it is remembered.`,
        )
      return decided('take')
    }
    if (mine && theirs) {
      const asked = ordered.filter(
        (row, index) =>
          row !== now[index] && last.has(row) && !answered.get(normaliseUuid(row.key)),
      )
      for (const row of asked) {
        const name = planned.get(normaliseUuid(row.key))?.name ?? row.text ?? row.key
        findings.push({
          kind: 'person',
          code: 'local-edit',
          subjectType: group[0]?.kind === 'media' ? 'media' : 'document',
          subjectKey: normaliseUuid(row.key),
          subjectName: name,
          propertyAlias: PARENT_HANDLE,
          culture: null,
          message: `"${name}" is already here and its order in the tree differs from the bundle's, and both changed since it was last imported`,
          link: link(row.key),
        })
      }
      return decided('take')
    }
    if (theirs) return decided('take')
    if ([...answered.values()].includes('take-bundle')) return decided('take')
    if (mine) said('local-kept', orderHereWords(above))
    return decided('keep')
  }

  const staysLive: TakenDown[] = []
  if (options.takeDown) {
    const planned = new Map(plan.map((entry) => [normaliseUuid(entry.key), entry]))
    for (const down of await takenDownBy(db, saidLive(set.nodes))) {
      const entry = planned.get(down.key)
      if (!entry || entry.action === 'skip' || entry.keepsRest) continue
      if (!saysWhatWasLive(set.manifest)) {
        staysLive.push(down)
        continue
      }
      entry.takeDown = { cultures: down.cultures }
      if (entry.action === 'unchanged') entry.action = 'update'
      findings.push({
        kind: 'auto',
        code: 'taken-down',
        subjectType: down.kind,
        subjectKey: entry.key,
        subjectName: entry.name,
        propertyAlias: null,
        culture: null,
        message: `"${entry.name}" is live here${down.cultures ? ` in ${down.cultures.join(', ')}` : ''} and unpublished in the bundle: it is taken down`,
        link: link(entry.key),
      })
    }
    if (staysLive.length > 0)
      findings.push(
        bundleFinding(
          'auto',
          'live-not-said',
          `this bundle is of drafts and doesn't say what was live, so ${firstFew(staysLive.map((page) => page.name))} may be unpublished where it was made and stay live here: export it again to take them down`,
        ),
      )
  }

  let rulesLeft: RuleLeft[] = []
  if (options.replace) {
    const written = new Set(
      plan.flatMap((p) => (p.action === 'skip' || p.keepsRest ? [] : [p.key])),
    )
    rulesLeft = await rulesLeftBy(db, saysNoRule(set.nodes.filter((node) => written.has(node.key))))
    for (const left of rulesLeft)
      findings.push({
        kind: 'auto',
        code: 'rule-left',
        subjectType: left.kind,
        subjectKey: left.key,
        subjectName: left.name,
        propertyAlias: null,
        culture: null,
        message: ruleLeftWords(left),
        link: left.kind === 'document' ? link(left.key) : null,
      })
  }

  const counts = { create: 0, update: 0, unchanged: 0, skip: 0 }
  for (const entry of plan) counts[entry.action] += 1

  // The rules a node carries: a protected page needs its login and error
  // pages, and names groups that may not exist here yet.
  const elsewhere = options.memberGroups
  const groupsHere =
    elsewhere && 'unread' in elsewhere
      ? undefined
      : new Set(
          elsewhere
            ? elsewhere.names
            : (
                await db.q
                  .selectFrom('node')
                  .select('text')
                  .where('node_object_type', '=', ObjectTypes.MemberGroup)
                  .execute()
              ).map((row) => String(row.text)),
        )
  const unchecked: string[] = []
  const skipped = new Set(plan.filter((p) => p.action === 'skip' || p.keepsRest).map((p) => p.key))
  for (const node of set.nodes) {
    if (!node.access || skipped.has(node.key)) continue
    const name = node.variants[0]?.name ?? node.key
    const pages = [node.access.loginNode, node.access.errorNode]
    const absent = pages.filter((key) => !carried.has(key))
    const found = new Set((await nodes.byKeys(absent)).map((row) => row.key))
    if (absent.some((key) => !found.has(key)))
      findings.push({
        kind: 'blocking',
        code: 'access-page-missing',
        subjectType: 'document',
        subjectKey: node.key,
        subjectName: name,
        propertyAlias: null,
        culture: null,
        message: `"${name}" is protected, and its sign-in or no-access page is neither in the bundle nor here`,
        link: link(node.key),
      })
    if (!groupsHere) {
      if (node.access.memberGroups.length > 0) unchecked.push(name)
      continue
    }
    const unknown = node.access.memberGroups.filter((group) => !groupsHere.has(group))
    if (unknown.length > 0)
      findings.push({
        kind: 'auto',
        code: 'access-group-missing',
        subjectType: 'document',
        subjectKey: node.key,
        subjectName: name,
        propertyAlias: null,
        culture: null,
        message: elsewhere
          ? `"${name}" is protected for ${unknown.join(', ')}, which there is no member group for at ${elsewhere.heldAt}, where this site's members are kept: nobody can see it until one is added there`
          : `"${name}" is protected for ${unknown.join(', ')}, which there is no member group for here yet: nobody can see it until there is`,
        link: link(node.key),
      })
  }
  if (elsewhere && 'unread' in elsewhere && unchecked.length > 0)
    findings.push(
      bundleFinding(
        'auto',
        'access-groups-unchecked',
        `${elsewhere.unread} The member groups of ${firstFew(unchecked)} could not be looked up.`,
      ),
    )

  return {
    bundleId: set.manifest.id,
    findings,
    // `auto` is what the import will do; it never holds one up.
    outstanding: findings.filter((f) => f.kind === 'blocking' || f.kind === 'person'),
    plan,
    counts,
    ...(staysLive.length > 0 ? { staysLive } : {}),
    ...(rulesLeft.length > 0 ? { rulesLeft } : {}),
  }
}

/**
 * Story 979: a finding for each answer that names nothing the bundle has, so that nothing is
 * written by an import somebody meant to hold back.
 */
export async function answersInVain(
  db: Db,
  set: ContentSet,
  resolutions: Readonly<Record<string, NodeResolutions>>,
): Promise<Finding[]> {
  return (await inVain(db, set, resolutions)).map((answer) => ({
    kind: 'blocking',
    code: ANSWER_NAMES_NOTHING,
    subjectType: 'bundle',
    subjectKey: set.manifest.id,
    subjectName: answer,
    propertyAlias: null,
    culture: null,
    message: `There is an answer for ${answer}, which names nothing in the bundle`,
    link: null,
  }))
}

/** Answers kept from an earlier check of the bundle, without those for what it no longer has. */
export async function answersInBundle(
  db: Db,
  set: ContentSet,
  resolutions: Readonly<Record<string, NodeResolutions>>,
): Promise<Record<string, NodeResolutions>> {
  const vain = new Set(await inVain(db, set, resolutions))
  return Object.fromEntries(
    Object.entries(resolutions).flatMap(([key, answers]) => {
      const left = Object.entries(answers).filter(([handle]) => !vain.has(`${key}/${handle}`))
      return vain.has(key) || left.length === 0 ? [] : [[key, Object.fromEntries(left)]]
    }),
  )
}

/** The answers that name nothing in the bundle, or in what is here of its items. */
async function inVain(
  db: Db,
  set: ContentSet,
  resolutions: Readonly<Record<string, NodeResolutions>>,
): Promise<string[]> {
  if (set.nodes.length === 0) return []
  const answered = new Set(Object.keys(resolutions).map(normaliseUuid))
  const nodes = set.nodes.filter((node) => answered.has(normaliseUuid(node.key)))
  const here = new Map<string, DocumentAggregate>()
  const { version, revision } = await currentSchemaState(db)
  for (const node of nodes) {
    if (isBundleFolder(node.kind)) continue
    const found = await new DocumentRepository(db, {
      nodeState: { version, revision },
      kind: node.kind,
      mainOnly: true,
    }).byKey(node.key)
    if (found) here.set(node.key, found)
  }
  return answersNamingNothing(
    resolutions,
    nodes.map((node) => {
      const mine = here.get(node.key)
      return {
        key: node.key,
        // What the bundle lacks and is here, a replace would clear.
        properties: new Set([
          ...node.values.flatMap((v) => [
            v.property,
            propertyHandle(v.property, null, v.environment),
          ]),
          ...(mine?.values.flatMap((v) => [
            v.alias,
            propertyHandle(v.alias, null, v.environment),
          ]) ?? []),
        ]),
        cultures: new Set(
          [...node.variants, ...node.values, ...(mine?.variants ?? []), ...(mine?.values ?? [])]
            .flatMap((v) => v.culture ?? [])
            .map((culture) => culture.toLowerCase()),
        ),
      }
    }),
  )
}
