import { readdirSync, statSync } from 'node:fs'
import { basename, extname, join, relative, resolve } from 'node:path'
import { mayUseCultures } from '@crombolo/content'
import {
  type DocumentAggregate,
  type DocumentValue,
  type MediaVariant,
  mediaEdit,
  mediaFiles,
  normaliseUuid,
  planMediaSave,
} from '@crombolo/core'
import {
  appendCacheInstruction,
  IMAGE_ALT_TEXT_ALIAS,
  LanguageRepository,
  type NodeRow,
} from '@crombolo/data'
import {
  bootstrapDatabase,
  checkMediaDetails,
  type FocalPoint,
  languageInName,
  MediaLibraryError,
  parseFocalPoint,
} from '@crombolo/server'
import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { signedInPerson } from '../../support/acting.ts'
import { dryRun } from '../../support/flags.ts'
import { heldIn, workspaceHere } from '../../support/in-workspace.ts'
import { gateMain, kindFlags } from '../../support/kinds.ts'
import { cultureFlag, languageOf } from '../../support/media-library.ts'
import { childrenByName, mediaParent, openMedia, sha256 } from '../../support/media-tree.ts'
import { siteConfig } from '../../support/site.ts'

/** How many new items one cache instruction names. */
const IMPORT_BATCH = 500

interface Outcome {
  path: string
  action: 'created' | 'folder' | 'skipped' | 'updated' | 'differs' | 'unsupported'
  type?: string
}

/** What one file was told about itself, beyond its bytes. */
interface FileDetails {
  alt?: string
  focal?: FocalPoint
}

/**
 * A folder of files into the media library: a media folder for each directory,
 * an item for each file, typed by its extension as an upload is. A file already
 * there with the same bytes is skipped, so an import that stopped part-way runs
 * again from where it got to.
 */
export default class MediaImport extends BaseCommand {
  static override summary =
    'import a file, or a folder of files keeping its folders, into the media library'
  static override description = [
    'Each directory becomes a media folder and each file a media item, typed by its extension as an upload is. Files no media type takes are reported and left.',
    'Run it again after a stop: a file already imported with the same bytes is skipped, and one whose bytes differ is reported and left alone.',
    'For one file, --name, --alt and --focal set its name, its alternative text and the point a crop keeps. Run again with other values, they update the item.',
    'Where its media type varies by language, a file named for a language beside another, `hero.de-DE.jpg` beside `hero.jpg`, is that item’s in the language. For one file, --culture says the language: the item of that name is given the file, and one not there is made in that language.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> media import ./photos --under /Gallery --dry-run',
    '<%= config.bin %> media import ./hero.jpg --under /Gallery --alt "The harbour at dawn" --focal 0.4,0.6',
    '<%= config.bin %> media import ./hero-de.jpg --under /Gallery --name hero.jpg --culture de-DE',
  ]
  static override args = {
    path: Args.string({ required: true, description: 'the file or folder to import' }),
  }
  static override flags = {
    under: Flags.string({
      summary: 'the media folder to import into; the root when not given',
      helpValue: '<path|uuid>',
    }),
    name: Flags.string({ summary: 'one file: its name in the library', helpValue: '<name>' }),
    alt: Flags.string({ summary: 'one file: its alternative text', helpValue: '<text>' }),
    focal: Flags.string({
      summary: 'one image: the point a crop keeps, each from 0 to 1',
      helpValue: '<x,y>',
    }),
    culture: cultureFlag('one file: the language it is for'),
    'dry-run': dryRun,
    ...kindFlags,
  }
  static override audit = { category: 'media', action: 'Import', entityType: 'Media' } as const
  static override access = 'site' as const
  static override section = 'media' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'bounded',
    outputFields: [
      { name: 'created', type: 'integer' },
      { name: 'folders', type: 'integer' },
      { name: 'skipped', type: 'integer' },
      { name: 'updated', type: 'integer' },
      { name: 'differs', type: 'array', items: { type: 'string' } },
      { name: 'unsupported', type: 'array', items: { type: 'string' } },
      { name: 'changed', type: 'boolean' },
    ],
    errors: ['not_found', 'io', 'usage', 'refused'],
  } as const

  async run() {
    const { args, flags } = await this.parse(MediaImport)
    const root = resolve(args.path)
    const found = statSync(root, { throwIfNoEntry: false })
    if (!found) this.fail('not_found', `There is nothing at ${args.path}.`)
    const single = found.isFile()
    if (!single && (flags.name || flags.alt !== undefined || flags.focal || flags.culture))
      this.fail('usage', '--name, --alt, --focal and --culture are for one file, not a folder.')
    const focal = flags.focal ? parseFocalPoint(flags.focal) : undefined
    if (flags.focal && !focal)
      this.fail('usage', `--focal takes two numbers from 0 to 1, as 0.4,0.6: not ${flags.focal}.`)
    const details: FileDetails = {
      ...(flags.alt === undefined ? {} : { alt: flags.alt }),
      ...(focal ? { focal } : {}),
    }
    const config = await siteConfig()
    const { db } = await bootstrapDatabase(config)
    try {
      // Story 684: a workflow naming media holds an import into Main; --workspace makes it there.
      const workspace =
        flags.workspace === undefined ? undefined : await workspaceHere(db, config, flags.workspace)
      const recorded = workspace
        ? async () => {}
        : await gateMain(db, config, flags, [
            { kind: 'media', key: null, name: basename(args.path), does: 'make' },
          ])
      const culture = await languageOf(db, flags.culture)
      const languages = new Map(
        (await new LanguageRepository(db).all()).map((l) => [l.isoCode.toLowerCase(), l.isoCode]),
      )
      const tree = await openMedia(db, config, workspace?.id)
      const parent = await mediaParent(db, flags.under)
      const folderTypes = await tree.port.folderTypes()
      const folderType = folderTypes.find((t) => t.name === 'Folder') ?? folderTypes[0]
      if (!folderType) this.fail('refused', 'This site has no media folder type to import into.')
      const typesFor = new Map<string, Array<{ key: string; name: string; matched: boolean }>>()
      /** The type a file is made as, or that of the item it goes in, where that takes it. */
      const typeForFile = async (extension: string, own?: string) => {
        const types = typesFor.get(extension) ?? (await tree.port.typesForExtension(extension))
        typesFor.set(extension, types)
        return own
          ? types.find((t) => normaliseUuid(t.key) === normaliseUuid(own))
          : (types.find((t) => t.matched) ?? types[0])
      }
      const outcomes: Outcome[] = []
      const dry = flags['dry-run']
      // The servers drop just these items, a batch at a time (story 197).
      let batch: string[] = []
      const announce = async () => {
        if (batch.length === 0) return
        await appendCacheInstruction(db, {
          kind: 'content',
          payload: { media: batch },
          by: `cli:${config.nodeId}`,
        })
        batch = []
      }
      const created = async (key: string) => {
        batch.push(key)
        if (batch.length >= IMPORT_BATCH) await announce()
      }

      /** Refuses what this type cannot hold, naming the file. */
      const checkDetails = async (typeKey: string, typeName: string, name: string) => {
        try {
          await checkMediaDetails(db, { key: typeKey, name: typeName }, name, details, true)
        } catch (error) {
          if (error instanceof MediaLibraryError) this.fail('refused', error.message)
          throw error
        }
      }
      /** What is written of an item, each language's own where its type varies. */
      const inLanguages = async (
        typeKey: string,
        shown: string,
        input: { values: DocumentValue[]; variants: MediaVariant[] },
        before?: DocumentAggregate,
      ) => {
        const type = await tree.repo.mediaTypeLanguages({ typeKey })
        if (!type) return input
        const saved = planMediaSave(type, input, before)
        if ('refused' in saved) this.fail('refused', `${shown} was not imported. ${saved.refused}`)
        const person = signedInPerson()
        const barred = person ? saved.touched.filter((l) => !mayUseCultures(person, [l])) : []
        if (barred.length > 0)
          this.fail(
            'refused',
            `You may not edit ${barred.join(', ')}, so ${shown} was not imported.`,
          )
        return saved
      }
      /** Sets what differs on an item already here, in one language; whether anything did. */
      const updateItem = async (
        media: DocumentAggregate,
        shown: string,
        iso: string | null,
        upload?: File,
      ) => {
        const held = media.languages
          ? media.values.filter(
              (v) => v.culture === null || v.culture === (iso ?? media.languages?.default),
            )
          : media.values
        const edited: Record<string, unknown> = {}
        const alt = held.find((v) => v.alias === IMAGE_ALT_TEXT_ALIAS)?.value
        if (details.alt !== undefined && alt !== details.alt)
          edited[IMAGE_ALT_TEXT_ALIAS] = details.alt
        const file = held.find((v) => v.alias === 'umbracoFile')?.value as {
          focalPoint?: FileDetails['focal']
        } | null
        const was = file?.focalPoint
        if (upload)
          edited.umbracoFile = {
            temporaryFileId: crypto.randomUUID(),
            ...(details.focal ? { focalPoint: details.focal } : {}),
          }
        else if (
          details.focal &&
          file &&
          (was?.left !== details.focal.left || was?.top !== details.focal.top)
        )
          edited.umbracoFile = { ...file, focalPoint: details.focal }
        if (Object.keys(edited).length === 0) return false
        const saved = await inLanguages(
          media.contentTypeKey,
          shown,
          mediaEdit(media, iso, { values: edited }),
          media,
        )
        if (!dry) {
          if (upload)
            await tree.files.saveTemporary(
              (edited.umbracoFile as { temporaryFileId: string }).temporaryFileId,
              upload,
            )
          await tree.repo.update({
            key: media.key,
            contentTypeKey: media.contentTypeKey,
            componentKey: null,
            parentKey: media.parentKey,
            ...saved,
          })
        }
        this.progress(`  ${dry ? 'would update' : 'updated'} ${shown}`)
        return true
      }

      const importFile = async (
        path: string,
        name: string,
        shown: string,
        existing: Map<string, NodeRow>,
        intoKey: string | null,
        iso: string | null = null,
      ) => {
        const extension = extname(path).slice(1).toLowerCase()
        const there = existing.get(name)
        const media = there && (await tree.repo.byKey(there.key))
        const type = await typeForFile(extension, iso ? media?.contentTypeKey : undefined)
        if (!type) {
          outcomes.push({ path: shown, action: 'unsupported' })
          return
        }
        if (iso && !(await tree.repo.mediaTypeLanguages({ typeKey: type.key })))
          this.fail(
            'refused',
            `${shown} ${media ? 'is' : 'would be'} a ${type.name}, which does not vary by language.`,
          )
        await checkDetails(type.key, type.name, shown)
        const bytes = await Bun.file(path).bytes()
        if (media) {
          const src = mediaFiles(media.values).find(
            (f) => f.culture === null || f.culture === (iso ?? media.languages?.default),
          )?.src
          const stored = src ? await tree.files.open(src) : undefined
          const given = iso && !src ? new File([bytes], basename(path)) : undefined
          const same = stored ? sha256(await stored.bytes()) === sha256(bytes) : false
          const action =
            !same && !given
              ? 'differs'
              : (await updateItem(media, shown, iso, given))
                ? 'updated'
                : 'skipped'
          if (action === 'updated') await created(media.key)
          outcomes.push({ path: shown, action, type: type.name })
          return
        }
        const upload = crypto.randomUUID()
        const at = (alias: string, value: unknown): DocumentValue => ({
          alias,
          culture: iso,
          segment: null,
          value,
        })
        const input = await inLanguages(type.key, shown, {
          values: [
            at('umbracoFile', {
              temporaryFileId: upload,
              ...(details.focal ? { focalPoint: details.focal } : {}),
            }),
            ...(details.alt === undefined ? [] : [at(IMAGE_ALT_TEXT_ALIAS, details.alt)]),
          ],
          variants: [{ culture: iso, segment: null, name }],
        })
        outcomes.push({ path: shown, action: 'created', type: type.name })
        if (dry) return
        await tree.files.saveTemporary(upload, new File([bytes], basename(path)))
        const key = crypto.randomUUID()
        await tree.repo.create({
          key,
          contentTypeKey: type.key,
          componentKey: null,
          parentKey: intoKey,
          ...input,
        })
        const node = await tree.nodes.byKey(key)
        if (node) existing.set(name, node)
        await created(key)
        const made = outcomes.filter((o) => o.action === 'created').length
        if (made % 25 === 0) this.progress(`  imported ${made}`)
      }

      /** The item a file named for a language is of, where one is beside it and varies. */
      const ownerOf = async (
        name: string,
        files: readonly string[],
        existing: ReadonlyMap<string, NodeRow>,
      ) => {
        const tag = languageInName(name)
        const iso = tag && languages.get(tag.culture.toLowerCase())
        if (!tag || !iso || existing.has(name)) return undefined
        const stem = (each: string) => each.slice(0, each.length - extname(each).length)
        const beside = [...new Set([...files, ...existing.keys()])].filter((n) => n !== name)
        const owners = beside.includes(tag.base)
          ? [tag.base]
          : beside.filter((each) => stem(each) === tag.stem)
        const [owner] = owners
        if (!owner || owners.length > 1) return undefined
        const node = existing.get(owner)
        const type = node
          ? await tree.repo.mediaTypeLanguages({ key: node.key })
          : await typeForFile(extname(owner).slice(1).toLowerCase()).then(
              (found) => found && tree.repo.mediaTypeLanguages({ typeKey: found.key }),
            )
        return type ? { owner, iso } : undefined
      }

      const walk = async (dir: string, into: NodeRow | null, intoKey: string | null) => {
        const existing =
          into || !dry ? await childrenByName(tree, into) : new Map<string, NodeRow>()
        const names = readdirSync(dir)
          .filter((name) => !name.startsWith('.'))
          .sort()
        const files = names.filter((name) => !statSync(join(dir, name)).isDirectory())
        const inLanguage: Array<{ name: string; owner: string; iso: string }> = []
        for (const name of names) {
          const path = join(dir, name)
          const shown = relative(root, path)
          if (statSync(path).isDirectory()) {
            let folder = existing.get(name) ?? null
            if (!folder) {
              outcomes.push({ path: shown, action: 'folder' })
              if (!dry) {
                const key = crypto.randomUUID()
                await tree.repo.create({
                  key,
                  contentTypeKey: folderType.key,
                  componentKey: null,
                  parentKey: intoKey,
                  values: [],
                  variants: [{ culture: null, segment: null, name }],
                })
                await created(key)
                folder = (await tree.nodes.byKey(key)) ?? null
              }
            }
            await walk(path, folder, folder?.key ?? null)
            continue
          }
          const of = await ownerOf(name, files, existing)
          if (of) inLanguage.push({ name, ...of })
          else await importFile(path, name, shown, existing, intoKey)
        }
        // Each after the item it is of.
        for (const { name, owner, iso } of inLanguage) {
          const shown = relative(root, join(dir, name))
          if (dry && !existing.has(owner)) outcomes.push({ path: shown, action: 'updated' })
          else await importFile(join(dir, name), owner, shown, existing, intoKey, iso)
        }
      }
      if (single) {
        const existing = await childrenByName(tree, parent)
        const tag = culture ? languageInName(basename(root)) : undefined
        const own = tag && tag.culture.toLowerCase() === culture?.toLowerCase() ? tag.base : null
        const name = flags.name ?? own ?? basename(root)
        await importFile(root, name, name, existing, parent?.key ?? null, culture)
      } else await walk(root, parent, parent?.key ?? null)
      await announce()

      const count = (action: Outcome['action']) => outcomes.filter((o) => o.action === action)
      const verb = dry ? 'would create' : 'created'
      for (const o of outcomes.filter((o) => o.action !== 'skipped'))
        this.say(
          `  ${(o.action === 'created' ? verb : o.action === 'folder' ? `${verb} folder` : o.action).padEnd(20)} ${o.path}${o.type ? `  (${o.type})` : ''}`,
        )
      this.say(
        `\n  ${count('created').length} file(s) and ${count('folder').length} folder(s) ${dry ? 'to create' : 'created'}, ${count('skipped').length} already here` +
          `${count('updated').length > 0 ? `, ${count('updated').length} ${dry ? 'to update' : 'updated'}` : ''}` +
          `${count('differs').length > 0 ? `, ${count('differs').length} differ` : ''}${count('unsupported').length > 0 ? `, ${count('unsupported').length} no media type takes` : ''}`,
      )
      const changed =
        !dry &&
        (count('created').length > 0 || count('folder').length > 0 || count('updated').length > 0)
      if (dry) this.changedNothing = true
      if (changed) await recorded()
      if (workspace && changed) this.say(heldIn(workspace))
      return {
        created: count('created').length,
        folders: count('folder').length,
        skipped: count('skipped').length,
        updated: count('updated').length,
        differs: count('differs').map((o) => o.path),
        unsupported: count('unsupported').map((o) => o.path),
        changed,
      }
    } finally {
      await db.close()
    }
  }
}
