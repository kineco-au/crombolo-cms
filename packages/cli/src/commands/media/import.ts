import { readdirSync, statSync } from 'node:fs'
import { basename, extname, join, relative, resolve } from 'node:path'
import {
  type FileImported,
  type ImportInto,
  languageInName,
  parseFocalPoint,
} from '@crombolo/server'
import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { dryRun } from '../../support/flags.ts'
import { heldIn } from '../../support/in-workspace.ts'
import { kindFlags } from '../../support/kinds.ts'
import { type ImportSite, withMediaImport } from '../../support/media-import.ts'
import { cultureFlag } from '../../support/media-library.ts'
import { profileFlags } from '../../support/remote.ts'

interface Outcome {
  path: string
  action: FileImported['action'] | 'folder' | 'link'
  type?: string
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
    'Run it again after a stop: a file already imported with the same bytes is skipped, and one whose bytes differ is reported and left alone. Hidden files and links are left.',
    'For one file, --name, --alt and --focal set its name, its alternative text and the point a crop keeps. Run again with other values, they update the item.',
    'Where its media type varies by language, a file named for a language beside another, `hero.de-DE.jpg` beside `hero.jpg`, is that item’s in the language. For one file, --culture says the language: the item of that name is given the file, and one not there is made in that language.',
    'With --profile the files go to that site one at a time, each only where the site needs it. One larger than the site takes is named, and the rest go on.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> media import ./photos --under /Gallery --dry-run',
    '<%= config.bin %> media import ./hero.jpg --under /Gallery --alt "The harbour at dawn" --focal 0.4,0.6',
    '<%= config.bin %> media import ./hero-de.jpg --under /Gallery --name hero.jpg --culture de-DE',
    '<%= config.bin %> media import ./photos --under /Gallery --profile production',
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
    ...profileFlags,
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
      {
        name: 'tooLarge',
        type: 'array',
        items: { type: 'string' },
        description: 'files larger than the site takes',
      },
      { name: 'links', type: 'array', items: { type: 'string' }, description: 'links, left' },
      { name: 'changed', type: 'boolean' },
    ],
    errors: ['not_found', 'io', 'usage', 'refused', 'auth', 'conflict', 'unavailable'],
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
    const dry = flags['dry-run']
    const outcomes = await withMediaImport(flags, args.path, async (site) => {
      this.auditedElsewhere = site.hosted
      const { parent, culture, languages } = await site.begin({
        name: basename(root),
        ...(flags.under ? { under: flags.under } : {}),
        ...(flags.culture ? { culture: flags.culture } : {}),
      })
      const outcomes: Outcome[] = []
      if (single) {
        const tag = culture ? languageInName(basename(root)) : undefined
        const own = tag && tag.culture.toLowerCase() === culture?.toLowerCase() ? tag.base : null
        const name = flags.name ?? own ?? basename(root)
        const done = await site.file(
          {
            parent,
            name,
            fileName: basename(root),
            shown: name,
            size: found.size,
            culture,
            ...(flags.alt === undefined ? {} : { alt: flags.alt }),
            ...(focal ? { focal } : {}),
            ...(dry ? { dryRun: true } : {}),
          },
          root,
        )
        outcomes.push({ path: name, ...done })
        if (done.action === 'updated') this.sayUpdated(name, dry)
      } else await this.walk(site, root, { parent }, languages, dry, outcomes)
      const changed =
        !dry && outcomes.some((o) => ['created', 'folder', 'updated'].includes(o.action))
      if (changed) await site.recorded()
      return { list: outcomes, changed, workspace: site.workspace }
    })
    return this.report(outcomes.list, dry, outcomes.changed, outcomes.workspace)
  }

  private sayUpdated(shown: string, dry: boolean): void {
    this.progress(`  ${dry ? 'would update' : 'updated'} ${shown}`)
  }

  /** Each folder and file below `root`, a file named for a language after the item it is of. */
  private async walk(
    site: ImportSite,
    root: string,
    top: ImportInto,
    languages: readonly string[],
    dry: boolean,
    outcomes: Outcome[],
  ): Promise<void> {
    const known = new Set(languages.map((l) => l.toLowerCase()))
    const stem = (name: string) => name.slice(0, name.length - extname(name).length)
    let made = 0
    const importFile = async (
      path: string,
      into: ImportInto,
      name: string,
      culture: string | null,
    ) => {
      const shown = relative(root, path)
      const done = await site.file(
        {
          ...into,
          name,
          fileName: basename(path),
          shown,
          size: statSync(path).size,
          culture,
          ...(dry ? { dryRun: true } : {}),
        },
        path,
      )
      outcomes.push({ path: shown, ...done })
      if (done.action === 'updated') this.sayUpdated(shown, dry)
      if (done.action === 'created' && !dry && ++made % 25 === 0)
        this.progress(`  imported ${made}`)
      return done.action
    }

    const folder = async (dir: string, into: ImportInto): Promise<void> => {
      const entries = readdirSync(dir, { withFileTypes: true })
        .filter((entry) => !entry.name.startsWith('.'))
        .sort((a, b) => (a.name < b.name ? -1 : 1))
      const files = entries.filter((entry) => entry.isFile()).map((entry) => entry.name)
      const inLanguage: Array<{ name: string; owner: string; culture: string }> = []
      const came = new Map<string, Outcome['action']>()
      const ownerOf = async (name: string) => {
        const tag = languageInName(name)
        if (!tag || !known.has(tag.culture.toLowerCase())) return undefined
        const beside = files.filter(
          (each) => each !== name && (each === tag.base || stem(each) === tag.stem),
        )
        return site.owner({ ...into, name, beside })
      }
      for (const entry of entries) {
        const path = join(dir, entry.name)
        const shown = relative(root, path)
        if (entry.isSymbolicLink()) outcomes.push({ path: shown, action: 'link' })
        else if (entry.isDirectory()) {
          const { key, made } = await site.folder({
            ...into,
            name: entry.name,
            shown,
            ...(dry ? { dryRun: true } : {}),
          })
          if (made) outcomes.push({ path: shown, action: 'folder' })
          await folder(path, key === null ? { parent: into.parent, below: true } : { parent: key })
        } else if (!entry.isFile()) outcomes.push({ path: shown, action: 'unsupported' })
        else {
          const of = await ownerOf(entry.name)
          if (of) inLanguage.push({ name: entry.name, ...of })
          else came.set(entry.name, await importFile(path, into, entry.name, null))
        }
      }
      for (const { name, owner, culture } of inLanguage) {
        const path = join(dir, name)
        const its = came.get(owner)
        // Nothing holds a language of an item that was left, or is not there yet.
        if (its === 'too-large' || (dry && its === 'created'))
          outcomes.push({
            path: relative(root, path),
            action: its === 'created' ? 'updated' : 'too-large',
          })
        else await importFile(path, into, owner, culture)
      }
    }
    await folder(root, top)
  }

  private report(
    outcomes: readonly Outcome[],
    dry: boolean,
    changed: boolean,
    workspace: { name: string } | undefined,
  ) {
    const count = (action: Outcome['action']) => outcomes.filter((o) => o.action === action)
    const verb = dry ? 'would create' : 'created'
    const word = (action: Outcome['action']) =>
      action === 'created'
        ? verb
        : action === 'folder'
          ? `${verb} folder`
          : action === 'too-large'
            ? 'too large'
            : action === 'link'
              ? 'link, left'
              : action
    for (const o of outcomes.filter((o) => o.action !== 'skipped'))
      this.say(`  ${word(o.action).padEnd(20)} ${o.path}${o.type ? `  (${o.type})` : ''}`)
    const also = (action: Outcome['action'], words: string) => {
      const n = count(action).length
      return n > 0 ? `, ${n} ${words}` : ''
    }
    this.say(
      `\n  ${count('created').length} file(s) and ${count('folder').length} folder(s) ${dry ? 'to create' : 'created'}, ${count('skipped').length} already here` +
        also('updated', dry ? 'to update' : 'updated') +
        also('differs', 'differ') +
        also('unsupported', 'no media type takes') +
        also('too-large', 'larger than the site takes') +
        also('link', 'link(s) left'),
    )
    if (dry) this.changedNothing = true
    if (workspace && changed) this.say(heldIn(workspace))
    const paths = (action: Outcome['action']) => count(action).map((o) => o.path)
    return {
      created: count('created').length,
      folders: count('folder').length,
      skipped: count('skipped').length,
      updated: count('updated').length,
      differs: paths('differs'),
      unsupported: paths('unsupported'),
      tooLarge: paths('too-large'),
      links: paths('link'),
      changed,
    }
  }
}
