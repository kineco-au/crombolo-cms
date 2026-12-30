/** Pages and Library elements made and changed by a command (stories 253, 361), as the back office does. */
import { ITEM_LIVE_WITH_WORKSPACE, LIVE_WITH_WORKSPACE } from '@crombolo/content'
import { type DocumentValue, normaliseUuid, ObjectTypes } from '@crombolo/core'
import { DocumentRepository, type NameTaken, NodeRepository, namesTaken } from '@crombolo/data'
import { CommandRefusal } from '../command-refusal.ts'
import { segmentOf } from '../seed/export.ts'
import { seedKey } from '../seed/keys.ts'
import { type ContentAsked, inWorkspace } from './asked.ts'
import { findBlueprint, pageTypeNamed, withBlueprints } from './blueprints.ts'
import { libraryPath, needSection, refersToLibrary } from './library.ts'
import { newElement, updateElement } from './library-items.ts'
import { chosenKey, madeBefore, madeIn, makeOnce } from './made.ts'
import {
  findPage,
  languageNamed,
  languagesPublished,
  type PageSite,
  pagePath,
  refusedPage,
  type Sets,
  savePage,
  variantsNamed,
  withPages,
  withValuesSet,
} from './pages.ts'
import { needTop } from './reach.ts'

/** Story 793: a publish asked in a workspace, refused before one is opened for it. */
export function refusePublishThere(
  asked: Pick<ContentAsked, 'workspace'>,
  publish = false,
  library = false,
): void {
  if (!publish || !inWorkspace(asked)) return
  throw new CommandRefusal(
    'refused',
    library ? ITEM_LIVE_WITH_WORKSPACE : LIVE_WITH_WORKSPACE,
    '`crombolo content update` saves it, and `crombolo content bring-back` brings it back.',
  )
}

export interface NewContent {
  /** Its key, chosen so that asking again makes no second one (`made.ts`). */
  key?: string
  /** Its path, ending in its name; `library:/…` for a Library element. */
  path: string
  /** Its type's alias or name; a blueprint's where one is given. */
  type?: string
  blueprint?: string
  sets: Sets
  culture?: string
  publish?: boolean
  dryRun?: boolean
}

export interface ContentMade {
  /** Whether it is a Library element. */
  library: boolean
  key: string
  /** The name it has, which may not be the one asked for. */
  name: string
  path: string
  /** False for a dry run. */
  changed: boolean
  published: boolean
  workspace: string | null
  /** Its type's name. */
  type: string
  /** The blueprint it started from, by name. */
  blueprint?: string
  /** The values it was given. */
  values: Array<{ alias: string; culture: string | null }>
  /** The names it took for want of those asked for. */
  named: NameTaken[]
}

/** `content new`: a page under the page its path names, or a Library element in its folder. */
export async function newContent(asked: ContentAsked, input: NewContent): Promise<ContentMade> {
  if (libraryPath(input.path) !== undefined) {
    refusePublishThere(asked, input.publish, true)
    return newElement(asked, input)
  }
  needSection(asked.person, false)
  refusePublishThere(asked, input.publish)
  const parts = input.path
    .split('/')
    .map((p) => p.trim())
    .filter(Boolean)
  const name = parts.pop()
  if (!name)
    throw new CommandRefusal(
      'usage',
      'Give the new page a path ending in its name: /Home/Visit us.',
    )
  if (input.type === undefined && input.blueprint === undefined)
    throw new CommandRefusal('usage', 'Say what kind of page it is: --type, or --blueprint.')
  return withBlueprints(asked, async ({ site, port }) => {
    const named = input.type === undefined ? undefined : await pageTypeNamed(site, input.type)
    const from = input.blueprint
    const blueprint =
      from === undefined
        ? undefined
        : await findBlueprint(port, from, named?.key).catch((error) => {
            // Named within the type, a blueprint of another type is not found: say whose it is.
            if (!named || !(error instanceof CommandRefusal) || error.kind !== 'not_found')
              throw error
            return findBlueprint(port, from)
          })
    const type =
      named ??
      (blueprint ? await site.lookup.typeByKey('document', blueprint.contentTypeKey) : undefined)
    if (!type || type.isElement)
      throw new CommandRefusal(
        'not_found',
        'The blueprint is for a page type this site no longer has.',
      )
    if (blueprint && normaliseUuid(blueprint.contentTypeKey) !== normaliseUuid(type.key)) {
      const its = await site.lookup.typeByKey('document', blueprint.contentTypeKey)
      throw new CommandRefusal(
        'refused',
        `“${blueprint.name}” is a blueprint for ${its?.name ?? 'another type'}, not ${type.name}.`,
        '`crombolo content blueprint list --type` lists those of a type.',
      )
    }
    const start = blueprint ? await port.byKey(blueprint.key) : undefined
    if (parts.length === 0) needTop(asked.person, 'document')
    const parent = parts.length > 0 ? await findPage(site, `/${parts.join('/')}`) : null
    // The rule every page made or moved meets, wherever from.
    const misplaced = await site.lookup.repos.document.placementRefusal(
      type.key,
      parent ? parent.doc.key : null,
    )
    if (misplaced)
      throw new CommandRefusal(
        'refused',
        `Nothing was made: ${misplaced}`,
        `\`crombolo types update ${parent ? parent.type.alias : type.alias} ${parent ? `--allow-child ${type.alias}` : '--at-root'}\` allows it.`,
      )
    const nodes = new NodeRepository(site.db, { workspace: site.workspace?.id })
    const derived = seedKey(`content/${[...parts, name].map(segmentOf).join('/')}`)
    const key =
      input.key !== undefined
        ? chosenKey(input.key, derived)
        : (await nodes.byKey(derived))
          ? crypto.randomUUID()
          : derived
    const editors = await site.lookup.editorsOf('document', type)
    const values = await withValuesSet(
      site,
      { key, type, editors },
      start?.values ?? [],
      input.sets,
      [],
      input.culture ?? null,
    )
    const culture = type.variesByCulture ? (input.culture ?? site.languages[0] ?? null) : null
    // Story 739: beside one of its name it takes a free one, as the back office's does.
    const wanted = variantsOf(start?.variants ?? [], culture, name)
    const variants = await new DocumentRepository(site.db, {
      workspace: site.workspace?.id,
    }).freeNamesAt(key, parent?.doc.key ?? null, wanted)
    const answerWith = (
      variants: ReadonlyArray<Pick<(typeof wanted)[number], 'culture' | 'name'>>,
    ): ContentMade => {
      const called =
        variants.find((v) => v.culture?.toLowerCase() === culture?.toLowerCase())?.name ?? name
      return {
        library: false,
        key,
        name: called,
        path: `/${[...parts, called].join('/')}`,
        changed: false,
        published: false,
        workspace: site.place.name,
        type: type.name,
        ...(blueprint ? { blueprint: blueprint.name } : {}),
        values: values.map((v) => ({ alias: v.alias, culture: v.culture })),
        named: namesTaken(key, wanted, variants),
      }
    }
    const answer = answerWith(variants)
    const done = { changed: true, published: input.publish === true }
    const before = async () => {
      if (input.key === undefined) return undefined
      const making = {
        objectType: ObjectTypes.Document,
        contentTypeKey: type.key,
        parentKey: parent?.doc.key ?? null,
        workspace: madeIn(site.place),
      }
      if (!(await madeBefore(site.db, asked.person, key, making))) return undefined
      const made = await (await site.place.documents()).repository.byKey(key)
      return { ...answerWith(made?.variants ?? variants), ...(input.dryRun ? {} : done) }
    }
    const page = {
      key,
      contentTypeKey: type.key,
      parentKey: parent?.doc.key ?? null,
      values,
      variants,
      ...(blueprint ? { copyOf: blueprint.key } : {}),
    }
    const actor = asked.actor()
    return makeOnce(before, async () => {
      // Made and published in one step: a page that cannot be published is not left behind.
      const operations = input.dryRun ? (await site.place.tried()).documents : site.operations
      const created = input.publish
        ? await operations.createAndPublish(actor, page, null)
        : await operations.create(actor, page)
      if (!created.ok) throw refusedPage(created)
      return input.dryRun ? answer : { ...answer, ...done }
    })
  })
}

/** A new page's names: the path's in its language, and a blueprint's in its others. */
function variantsOf(
  from: ReadonlyArray<{ culture: string | null; segment: string | null; name: string }>,
  culture: string | null,
  name: string,
) {
  if (culture === null) return [{ culture, segment: null, name }]
  const others = from
    .filter((v) => v.culture !== null && v.segment === null)
    .filter((v) => v.culture?.toLowerCase() !== culture.toLowerCase())
    .map((v) => ({ culture: v.culture, segment: null, name: v.name }))
  return [{ culture, segment: null, name }, ...others]
}

export interface UpdateContent {
  /** A page's path or key, or a Library item's. */
  ref: string
  sets: Sets
  unset?: readonly string[]
  name?: string
  culture?: string
  publish?: boolean
  dryRun?: boolean
}

export interface ContentUpdated {
  library: boolean
  /** Whether it is a Library folder. */
  folder: boolean
  key: string
  /** Its path now. */
  path: string
  /** Its path before. */
  was: string
  /** The name a page was given, where one was asked for. */
  name?: string
  /** False for a dry run. */
  changed: boolean
  published: boolean
  /** The languages published; none for one the same in every language. */
  cultures: string[]
  workspace: string | null
  /** The names it took for want of those asked for. */
  named: NameTaken[]
}

/** A page and what it becomes, checked as the place it is in reads them. */
async function plannedIn(site: PageSite, asked: UpdateContent) {
  const input =
    asked.culture === undefined ? asked : { ...asked, culture: languageNamed(site, asked.culture) }
  const page = await findPage(site, input.ref)
  const { doc, type } = page
  const values = await withValuesSet(
    site,
    { key: doc.key, type, editors: page.editors },
    doc.values,
    input.sets,
    input.unset ?? [],
    input.culture ?? null,
  )
  if (input.culture && !type.variesByCulture)
    throw new CommandRefusal(
      'refused',
      `Nothing was changed: "${type.name}" pages are the same in every language.`,
    )
  const culture = type.variesByCulture ? (input.culture ?? site.languages[0] ?? null) : null
  const variants = variantsNamed(doc, culture, input.name)
  if (
    input.culture &&
    input.name === undefined &&
    input.sets.length > 0 &&
    !variants.some((v) => v.culture?.toLowerCase() === input.culture?.toLowerCase())
  )
    throw new CommandRefusal(
      'refused',
      `Nothing was changed: ${page.path} has no ${input.culture} version yet.`,
      'Give it a name in that language with --name.',
    )
  const publishes = languagesPublished(type, variants, input.culture)
  return { page, values, variants, culture, publishes }
}

/** Refused where nothing is asked for. */
export function needChange(input: UpdateContent): void {
  if (input.sets.length > 0 || input.unset?.length || input.name !== undefined || input.publish)
    return
  throw new CommandRefusal('usage', 'Say what to change: --set, --unset, --name or --publish.')
}

/** `content update`: a page's or Library element's values and name, or a Library folder's name. */
export async function updateContent(
  asked: ContentAsked,
  input: UpdateContent,
): Promise<ContentUpdated> {
  needChange(input)
  if (await refersToLibrary(asked, input.ref)) {
    refusePublishThere(asked, input.publish, true)
    return updateElement(asked, input)
  }
  needSection(asked.person, false)
  refusePublishThere(asked, input.publish)
  return withPages(asked, async (site) => {
    const { page, values, variants, culture, publishes } = await plannedIn(site, input)
    const { doc, path } = page
    const answer = {
      library: false,
      folder: false,
      key: doc.key,
      path,
      was: path,
      workspace: site.place.name,
    }
    const { key, contentTypeKey, parentKey } = doc
    const next = { key, contentTypeKey, parentKey, values, variants }
    const publish = input.publish === true
    const named = await savePage(
      asked,
      site,
      key,
      next,
      publish,
      input.culture === undefined ? [] : publishes,
      input.dryRun,
    )
    if (input.dryRun)
      return { ...answer, changed: false, published: false, cultures: [], named: [] }
    return {
      ...answer,
      ...(input.name === undefined
        ? {}
        : {
            path: await pagePath(site, key),
            name: named.find((n) => n.culture === culture)?.name ?? input.name,
          }),
      changed: true,
      published: publish,
      cultures: publish ? publishes : [],
      named,
    }
  })
}

/** What a page would become, for a request that saves it whole; nothing is changed. */
export interface PagePlanned {
  key: string
  path: string
  values: DocumentValue[]
  variants: ReturnType<typeof variantsNamed>
  /** The languages a publish of it takes live. */
  publishes: string[]
}

export async function plannedUpdate(
  asked: ContentAsked,
  input: UpdateContent,
): Promise<PagePlanned> {
  return withPages(
    asked,
    async (site) => {
      const { page, values, variants, publishes } = await plannedIn(site, input)
      return { key: page.doc.key, path: page.path, values, variants, publishes }
    },
    { reading: true },
  )
}
