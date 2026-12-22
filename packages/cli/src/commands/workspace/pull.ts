import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import {
  type Chosen,
  type Exchanged,
  endedNamed,
  exchange,
  LINKS,
  type Link,
  level,
  linkAt,
  linkEnded,
  linkedSite,
  sayExchanged,
  waitingRefusal,
} from '../../support/linked-workspaces.ts'
import { type WorkSite, workSite, workspaceNamed } from '../../support/work-site.ts'
import { onSite, siteFlags, whereField } from '../../support/workspace-commands.ts'

const gz = (sha: string) => ({ 'content-type': 'application/gzip', 'crombolo-sha256': sha })

export default class WorkspacePull extends BaseCommand {
  static override summary =
    'bring changes from another site: those merged there that this site lacks, or one of its workspaces to work on here'
  static override description =
    'Named a workspace, the first pull opens it here to work in and links the two. Every one after it brings what changed there since the two last agreed into the workspace here, and needs no --from. What both changed differently is left here to settle: `crombolo workspace conflicts` lists it. With no workspace named, it brings the changes merged there that this site lacks.'
  static override examples = [
    '<%= config.bin %> workspace pull --from riverside --from-env production --yes',
    '<%= config.bin %> workspace pull "Spring sale" --from riverside --from-env production --yes',
    '<%= config.bin %> workspace pull "Spring sale" --yes',
  ]
  static override args = {
    workspace: Args.string({
      description: 'a workspace there, or one here linked to one there, by its name or key',
    }),
  }
  static override flags = {
    ...siteFlags,
    from: Flags.string({
      summary: 'the site it comes from, by its profile; not needed for a workspace linked to one',
      helpValue: '<name>',
    }),
    'from-env': Flags.string({ summary: 'its environment', helpValue: '<id>' }),
    yes: Flags.boolean({ summary: 'bring it, rather than only saying what would come' }),
  }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    confirmationBypassArg: '--yes',
    outputFields: [
      whereField,
      { name: 'from', type: 'string' },
      { name: 'applied', type: 'array', items: { type: 'string' } },
      { name: 'workspace', type: 'string', nullable: true },
      { name: 'conflicts', type: 'array', items: { type: 'object' } },
      // Story 730: whether the two are linked, and what each lacks of the other's after it.
      { name: 'linked', type: 'boolean' },
      { name: 'toSend', type: 'integer', nullable: true },
      { name: 'toBring', type: 'integer', nullable: true },
    ],
    outcomes: ['conflicts_found'],
    errors: ['usage', 'auth', 'not_found', 'conflict', 'refused', 'confirmation_required'],
  } as const

  async run() {
    const { args, flags } = await this.parse(WorkspacePull)
    const given = { profile: flags.from, env: flags['from-env'] }
    return onSite(this, flags, undefined, async (here) => {
      // Story 730: a workspace here that is linked is brought up to date from its link.
      if (args.workspace) {
        const mine =
          (await workspaceNamed(here, args.workspace).catch(() => undefined)) ??
          (await endedNamed(here, args.workspace))
        const own = mine ? await linkAt(here, mine.key) : undefined
        if (mine && own?.ended?.site && own.ended.workspace) {
          const link = { site: own.ended.site, name: own.ended.name ?? mine.name }
          const other = await linkedSite('pull', mine, link, given, flags)
          try {
            return await linkEnded(
              'pull',
              here,
              mine,
              { ...other, key: own.ended.workspace, name: link.name },
              { how: own.ended.how, end: 'here' },
              flags.yes,
            )
          } finally {
            await other.site.close()
          }
        }
        if (mine && own?.link) {
          const other = await linkedSite('pull', mine, own.link, given, flags)
          try {
            return await this.#update(here, mine, own.link, other, flags)
          } finally {
            await other.site.close()
          }
        }
      }
      if (flags.from === undefined)
        this.fail(
          'usage',
          args.workspace
            ? `No workspace called "${args.workspace}" here is linked to another site.`
            : 'Name the site the changes come from.',
          'Name the site it comes from with --from <name>.',
        )
      const there = await workSite({ profile: flags.from, env: flags['from-env'] })
      try {
        if (args.workspace) {
          const chosen = await workspaceNamed(there, args.workspace)
          const theirs = (await linkAt(there, chosen.key))?.link
          const mine = theirs ? (await linkAt(here, theirs.workspace))?.link : undefined
          // Linked to one here under another name.
          if (theirs && mine?.workspace === chosen.key) {
            const own = { key: theirs.workspace, name: theirs.name }
            const other = { site: there, flags: siteFlagsOf(given) }
            return await this.#update(here, own, mine, other, flags)
          }
          return await this.#first(here, chosen, there, theirs, flags.yes)
        }
        this.say(`  ← ${there.where()}`)
        const { items } = await there.json<{
          items: Array<{ id: string; key: string; kind: string; name: string | null }>
        }>('GET', 'changes?take=500')
        const candidates = items
          .filter((c) => c.kind === 'merge' || c.kind === 'edit' || c.kind === 'approval')
          .reverse()
        const { held } = await here.json<{ held: string[] }>(
          'GET',
          `changes/held?keys=${candidates.map((c) => c.key).join(',')}`,
        )
        const missing = candidates.filter((c) => !held.includes(c.key))
        for (const c of missing) this.say(`  ${c.kind.padEnd(8)} ${c.name ?? c.key}`)
        if (missing.length === 0)
          this.say('  Nothing to bring: this site holds every change there.')
        if (!flags.yes) {
          if (missing.length > 0) this.say('  Nothing was brought: --yes brings them.')
          this.changedNothing = true
          return { from: there.where(), applied: [], workspace: null, conflicts: [], ...UNLINKED }
        }
        const applied: string[] = []
        for (const c of missing) {
          const taken = await there.call('GET', `changes/${c.id}/bundle`)
          const answer = (await (
            await here.call(
              'PUT',
              'changes',
              new Uint8Array(await taken.arrayBuffer()),
              gz(taken.headers.get('crombolo-sha256') ?? ''),
            )
          ).json()) as {
            ok: boolean
            conflicts?: Array<{ says: string }>
            workspace?: string
            notes?: Array<{ says: string }>
          }
          for (const n of answer.notes ?? []) this.say(`  note  ${n.says}`)
          if (!answer.ok) {
            // Left in a workspace here to resolve; nothing after it is brought.
            for (const x of answer.conflicts ?? []) this.say(`  conflict  ${x.says}`)
            this.outcome = 'conflicts_found'
            return {
              from: there.where(),
              applied,
              workspace: answer.workspace ?? null,
              conflicts: answer.conflicts ?? [],
              ...UNLINKED,
            }
          }
          applied.push(c.key)
        }
        this.say(`  brought ${applied.length} change(s)`)
        return { from: there.where(), applied, workspace: null, conflicts: [], ...UNLINKED }
      } finally {
        await there.close()
      }
    })
  }

  /** The first pull: a workspace opened here to work in, and the two linked where they can be. */
  async #first(
    here: WorkSite,
    chosen: Chosen,
    there: WorkSite,
    theirs: Link | null | undefined,
    yes: boolean,
  ) {
    this.say(`  ← ${there.where()}`)
    const older = [here, there].find((one) => !one.offers(LINKS))
    if (!yes) {
      this.say(`  would bring "${chosen.name}" here: --yes brings it.`)
      this.changedNothing = true
      return { from: there.where(), applied: [], workspace: null, conflicts: [], ...UNLINKED }
    }
    // One there linked to a workspace elsewhere keeps that link: this is a copy of its own.
    const linking = !older && !theirs
    const { body } = linking
      ? await exchange({ site: there, ...chosen }, { site: here }, { check: false, editable: true })
      : { body: await this.#broughtUnlinked(here, chosen, there) }
    if (body.nameTaken)
      this.fail(
        'refused',
        `A workspace called "${body.nameTaken}" is open here already, so nothing was brought.`,
        `Rename yours and pull again: crombolo workspace rename "${body.nameTaken}" <new-name>`,
      )
    for (const c of body.conflicts ?? []) this.say(`  conflict  ${c.says}`)
    for (const w of body.waiting ?? []) this.say(`  waiting  ${w.says}`)
    for (const n of body.notes ?? []) this.say(`  note  ${n.says}`)
    if ((body.conflicts ?? []).length > 0) this.outcome = 'conflicts_found'
    if (body.workspace) this.say(`  brought "${chosen.name}" into a workspace here`)
    else this.say('  nothing was brought')
    if (body.link) this.say(`  linked to "${chosen.name}" on ${there.link.name}`)
    else if (body.workspace)
      this.say(
        older
          ? `  not linked: ${older.where()} needs a newer crombolo`
          : `  not linked: "${chosen.name}" there is linked to "${theirs?.name}" on ${theirs?.site.name}`,
      )
    return {
      from: there.where(),
      applied: [],
      workspace: body.workspace,
      conflicts: body.conflicts ?? [],
      linked: body.link !== undefined,
      toSend: body.link?.toSend ?? null,
      toBring: body.link?.toBring ?? null,
    }
  }

  async #broughtUnlinked(here: WorkSite, chosen: Chosen, there: WorkSite): Promise<Exchanged> {
    const taken = await there.call('GET', `workspaces/${chosen.key}/change`)
    if (!taken.ok) {
      const said = ((await taken.json().catch(() => ({}))) as { title?: string }).title
      this.fail(
        taken.status === 404 ? 'not_found' : 'refused',
        `"${chosen.name}" could not be taken: ${said ?? taken.status}.`,
      )
    }
    const staged = await here.call(
      'PUT',
      'changes?stage=true&editable=true',
      new Uint8Array(await taken.arrayBuffer()),
      gz(taken.headers.get('crombolo-sha256') ?? ''),
    )
    return (await staged.json()) as Exchanged
  }

  /** Every pull after the first: the workspace here updated from the one it is linked to. */
  async #update(
    here: WorkSite,
    chosen: Chosen,
    link: Link,
    other: { site: WorkSite; flags: { profile?: string; env?: string } },
    flags: { profile?: string; env?: string; yes: boolean },
  ) {
    const there = other.site
    this.say(`  ← ${there.where()}`)
    const at = await level(here, chosen, link, there, 'pull')
    if ('ended' in at)
      return linkEnded(
        'pull',
        here,
        chosen,
        { ...other, key: link.workspace, name: link.name },
        { how: at.ended, end: 'there' },
        flags.yes,
      )
    const answer = { from: there.where(), applied: [], workspace: chosen.key, linked: true }
    const unsettled = () => {
      if (at.theirs.conflicts > 0)
        this.say(`  ${at.theirs.conflicts} there still to settle, which are not brought`)
    }
    if (at.theirs.toSend === 0) {
      this.say(`  Nothing to bring: "${chosen.name}" here has every change there.`)
      unsettled()
      this.changedNothing = true
      return { ...answer, conflicts: [], toSend: at.link.toSend, toBring: 0 }
    }
    const { body } = await exchange(
      { site: there, key: link.workspace, name: at.name, revision: at.theirs.revision },
      { site: here, key: chosen.key },
      { check: !flags.yes, editable: false },
    )
    if (body.sentBy) throw waitingRefusal(body.sentBy, chosen.name, 'here', 'pull', flags)
    sayExchanged(this, body)
    if (body.refused)
      this.fail('refused', `"${chosen.name}" could not take it. Nothing was brought.`, undefined, {
        conflicts: body.conflicts ?? [],
      })
    unsettled()
    if (!flags.yes) {
      this.say(`  would update "${chosen.name}" here: --yes brings it.`)
      this.changedNothing = true
    } else {
      if ((body.conflicts ?? []).length > 0) this.outcome = 'conflicts_found'
      this.say(`  brought into "${chosen.name}" here`)
    }
    return {
      ...answer,
      conflicts: body.conflicts ?? [],
      toSend: body.link?.toSend ?? at.link.toSend,
      toBring: body.link?.toBring ?? at.theirs.toSend,
    }
  }
}

const UNLINKED = { linked: false, toSend: null, toBring: null }

const siteFlagsOf = (given: { profile?: string; env?: string }) => ({
  ...(given.profile ? { profile: given.profile } : {}),
  ...(given.env ? { env: given.env } : {}),
})
