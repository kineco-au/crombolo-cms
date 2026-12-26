import { newContent } from '@crombolo/server/content-commands'
import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { askedHere } from '../../support/asked.ts'
import { workspaceField } from '../../support/in-workspace.ts'
import { draftNote } from '../../support/library.ts'
import { pageFlags, sayNamed, saySaved, setsOf } from '../../support/pages.ts'

/** A page made from the command line (story 253), as the back office makes one. */
export default class ContentNew extends BaseCommand {
  static override summary =
    'make a page, with its values, under the page its path names; or a Library element'
  static override description = [
    "The path's last part is the new page's name and the rest is where it goes: `/Home/Visit us` makes \"Visit us\" under Home, and `/About` makes one at the top level. The page's type has to be allowed there. Where a page there has the name already, it takes a free one, `Visit us (1)`, and says so.",
    'Values are given in the shorthand content files use: Markdown for rich text, a path for a picked page or media item, JSON for a toggle, a number or a list. The page is a draft until it is published: --publish publishes it too, through any approval its workflow asks for. One made with --workspace goes live when that is published.',
    "--blueprint starts it from a blueprint, a page's values saved as a starting point for new pages of its type: its values and its other languages come with it, and --set changes what it gives. The blueprint's type is the page's, so --type can be left out.",
    'It is made with the key a content file at that path would have, so the same command makes the same page in every environment.',
    '`library:/<folder>/<name>` makes a Library element instead, of an element type the Library offers, in a folder that is already there: `library:/Menus/Footer` makes "Footer" in the Menus folder, and `library:/Footer` at the top of the Library. An element has no view and needs no approval.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> content new "/Home/Visit us" --type contentPage --set title="Visit us" --set body="Open every day from **7am**."',
    '<%= config.bin %> content new /About --type contentPage --set-file body=about.md --publish',
    '<%= config.bin %> content new "/Home/Spring sale" --blueprint "Landing page" --set title="Spring sale"',
    '<%= config.bin %> content new "/Home/Spring sale" --type contentPage --workspace "Spring"',
    '<%= config.bin %> content new library:/Menus/Footer --type menu --set alias=footer',
  ]
  static override args = {
    path: Args.string({
      required: true,
      description: "the new page's path, ending in its name; library:/… for a Library element",
    }),
  }
  static override flags = {
    type: Flags.string({
      summary: "the page's content type; a blueprint's, when --blueprint is given",
      helpValue: '<type>',
    }),
    blueprint: Flags.string({
      summary: 'the blueprint it starts from, by name or key',
      helpValue: '<name>',
    }),
    ...pageFlags,
  }
  static override access = 'site' as const
  static override section = ['site', 'library'] as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [
      { name: 'key', type: 'string' },
      { name: 'name', type: 'string' },
      { name: 'path', type: 'string' },
      { name: 'changed', type: 'boolean' },
      { name: 'published', type: 'boolean' },
      workspaceField,
    ],
    errors: ['not_found', 'usage', 'refused'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ContentNew)
    const made = await newContent(askedHere(flags), {
      path: args.path,
      type: flags.type,
      blueprint: flags.blueprint,
      sets: setsOf(flags.set, flags['set-file']),
      culture: flags.culture,
      publish: flags.publish,
      dryRun: flags['dry-run'],
    })
    const { key, name, path, changed, published, workspace } = made
    this.say(
      `  ${changed ? 'made' : 'would make'}  ${path}  (${made.type})${made.blueprint ? `  from the blueprint "${made.blueprint}"` : ''}`,
    )
    for (const v of made.values) this.say(`    ${v.alias}${v.culture ? ` (${v.culture})` : ''}`)
    sayNamed(this, made.named)
    if (!changed) this.say('\nNothing was changed (--dry-run).')
    else if (made.library) this.say(published ? '  published' : draftNote(path))
    else saySaved(this, workspace, published)
    return { key, name, path, changed, published, ...(made.library ? {} : { workspace }) }
  }
}
