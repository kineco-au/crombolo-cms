import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { CliError } from '../../errors.ts'
import { problemOf } from '../../remote/client.ts'
import { sendPublicFiles } from '../../support/change-public-files.ts'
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
  siteArgs,
  waitingRefusal,
} from '../../support/linked-workspaces.ts'
import { notStagedNow } from '../../support/not-staged-now.ts'
import type { Io } from '../../support/site.ts'
import { refuseOneSite, type WorkSite, workSite } from '../../support/work-site.ts'
import {
  onSite,
  sayActions,
  siteFlags,
  whereField,
  workspaceOrEnvironmentArg,
} from '../../support/workspace-commands.ts'

export default class WorkspacePush extends BaseCommand {
  static override summary =
    'send a workspace from here to its copy on another site, where it is looked at and published; it never publishes'
  static override description =
    'The first push opens a workspace there under the same name and links the two. Every one after it updates that workspace with what changed here since the two last agreed, and needs no --to. With --to naming another site it sends that one a copy, which is not linked, and leaves the link as it is. What both changed differently is left there to settle: `crombolo workspace conflicts` lists it. A workspace waiting for approval there takes nothing until it is withdrawn or decided.'
  static override examples = [
    '<%= config.bin %> workspace push "Spring sale" --to riverside --to-env production --yes',
    '<%= config.bin %> workspace push "Spring sale" --to riverside --editable --yes',
    '<%= config.bin %> workspace push "Spring sale" --yes',
  ]
  static override args = { workspace: workspaceOrEnvironmentArg }
  static override flags = {
    ...siteFlags,
    to: Flags.string({
      summary:
        'the site it goes to, by its profile; not needed once it is linked to one, and another then takes a copy',
      helpValue: '<name>',
    }),
    'to-env': Flags.string({ summary: 'its environment', helpValue: '<id>' }),
    editable: Flags.boolean({
      summary: 'land it open to work in there, rather than locked until someone opens it',
    }),
    yes: Flags.boolean({ summary: 'send it, rather than only saying what it holds' }),
  }
  static override otherSite = 'to'
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    confirmationBypassArg: '--yes',
    outputFields: [
      whereField,
      { name: 'to', type: 'string' },
      { name: 'workspace', type: 'string', nullable: true },
      // Story 729: the name it has there, and whether it landed open to work in.
      { name: 'name', type: 'string', nullable: true },
      { name: 'editable', type: 'boolean' },
      // Story 723: the action modules it carries, with their actions' ids.
      { name: 'actions', type: 'array', items: { type: 'object' } },
      { name: 'conflicts', type: 'array', items: { type: 'object' } },
      // Story 730: whether the two are linked, and what each lacks of the other's after it.
      { name: 'linked', type: 'boolean' },
      { name: 'toSend', type: 'integer', nullable: true },
      { name: 'toBring', type: 'integer', nullable: true },
    ],
    outcomes: ['conflicts_found'],
    errors: [
      'usage',
      'auth',
      'not_found',
      'conflict',
      'refused',
      'unavailable',
      'confirmation_required',
    ],
  } as const

  async run() {
    const { args, flags } = await this.parse(WorkspacePush)
    const editable = flags.editable === true
    const given = { profile: flags.to, env: flags['to-env'] }
    return onSite(
      this,
      flags,
      args.workspace,
      async (site, found) => {
        const chosen = found as Chosen
        const own = await linkAt(site, chosen.key)
        if (own?.ended?.site && own.ended.workspace) {
          const link = {
            site: own.ended.site,
            name: own.ended.name ?? chosen.name,
            workspace: own.ended.workspace,
          }
          const other = await linkedSite('push', chosen, link, given, flags)
          try {
            refuseOneSite(site, other.site)
            // Closed here, it has nothing to send a site besides the one it was linked to.
            if (other.another)
              this.fail('refused', `"${chosen.name}" was ${own.ended.how} here. Nothing was sent.`)
            return await linkEnded(
              'push',
              site,
              chosen,
              { ...other, key: own.ended.workspace, name: link.name },
              { how: own.ended.how, end: 'here' },
              flags.yes,
            )
          } finally {
            await other.site.close()
          }
        }
        if (own?.link) {
          const other = await linkedSite('push', chosen, own.link, given, flags)
          try {
            refuseOneSite(site, other.site)
            if (other.another)
              return await this.#first(site, chosen, other.site, editable, flags, own.link)
            return await this.#update(site, chosen, own.link, other, editable, flags.yes)
          } finally {
            await other.site.close()
          }
        }
        if (flags.to === undefined)
          this.fail(
            'usage',
            `"${chosen.name}" is linked to no other site yet.`,
            'Name the site it goes to with --to <name>.',
          )
        const there = await workSite({ profile: flags.to, env: flags['to-env'] })
        try {
          refuseOneSite(site, there)
          return await this.#first(site, chosen, there, editable, flags)
        } finally {
          await there.close()
        }
      },
      endedNamed,
    )
  }

  /**
   * The first push to a site: a workspace opened there, and the two linked where that site can
   * be. One that `keeps` a link elsewhere sends a copy as it stands here, which is not linked.
   */
  async #first(
    site: WorkSite,
    chosen: Chosen,
    there: WorkSite,
    editable: boolean,
    flags: { profile?: string; env?: string; yes: boolean },
    keeps?: Link,
  ) {
    const landing = editable ? 'open to work in' : 'locked until opened to work in'
    this.say(`  → ${there.where()}`)
    // Story 729: a site that would rename it, or take a name already open there, says so first.
    if (!there.offers('changes-named'))
      this.fail(
        'refused',
        `${there.where()} needs a newer crombolo to take a workspace under its own name.`,
        `${there.site} has to be upgraded first.`,
      )
    // Story 730: an older site at either end takes it as before, and the two are not linked.
    const older = [site, there].find((one) => !one.offers(LINKS))
    const second = () => {
      if (keeps)
        this.say(
          `  not linked: this is a second site, and "${chosen.name}" stays linked to "${keeps.name}" on ${keeps.site.name}`,
        )
    }
    const answered =
      older || keeps
        ? await sentUnlinked(this, site, chosen, there, editable, flags.yes)
        : await exchange(
            { site, ...chosen },
            { site: there },
            { check: !flags.yes, editable, io: this },
          )
    const { body } = answered
    if (body.nameTaken)
      this.fail(
        'refused',
        `A workspace called "${body.nameTaken}" is open there already, so nothing was sent.`,
        `Rename yours and push again: crombolo workspace rename "${chosen.name}" <new-name>${siteArgs(flags)}`,
      )
    if (!flags.yes) {
      if (answered.status === 409) {
        for (const c of body.conflicts ?? []) this.say(`  refused  ${c.says}`)
        this.fail('refused', `${there.site} could not take it. Nothing was sent.`, undefined, {
          conflicts: body.conflicts ?? [],
        })
      }
      for (const p of body.pages ?? []) this.say(`  page  ${p.action.padEnd(7)} ${p.name}`)
      sayActions(this, body.actions)
      for (const f of body.files ?? []) this.say(`  file  ${f.path} (${f.class})`)
      for (const n of body.notes ?? []) this.say(`  note  ${n.says}`)
      const name = body.name ?? chosen.name
      this.say(`  would open "${name}" there, ${landing}`)
      second()
      this.say('  Nothing was sent: --yes sends it.')
      this.changedNothing = true
      return {
        to: there.where(),
        workspace: null,
        name,
        editable,
        actions: body.actions ?? [],
        conflicts: [],
        linked: false,
        toSend: null,
        toBring: null,
      }
    }
    sayActions(this, body.actions)
    for (const c of body.conflicts ?? []) this.say(`  conflict  ${c.says}`)
    for (const w of body.waiting ?? []) this.say(`  waiting  ${w.says}`)
    for (const n of body.notes ?? []) this.say(`  note  ${n.says}`)
    if ((body.conflicts ?? []).length > 0) this.outcome = 'conflicts_found'
    const name = body.name ?? null
    if (body.workspace)
      this.say(`  sent: "${name ?? chosen.name}" there, ${landing} (${body.workspace})`)
    else this.say('  nothing was staged there')
    if (body.link) this.say(`  linked to "${name}" on ${there.link.name}`)
    else if (keeps) second()
    else if (older && body.workspace)
      this.say(`  not linked: ${older.where()} needs a newer crombolo`)
    return {
      to: there.where(),
      workspace: body.workspace,
      name,
      editable: editable && body.workspace !== null,
      actions: body.actions ?? [],
      conflicts: body.conflicts ?? [],
      linked: body.link !== undefined,
      toSend: body.link?.toBring ?? null,
      toBring: body.link?.toSend ?? null,
    }
  }

  /** Every push after the first: the workspace it is linked to, updated. */
  async #update(
    site: WorkSite,
    chosen: Chosen,
    link: Link,
    other: { site: WorkSite; flags: { profile?: string; env?: string } },
    editable: boolean,
    yes: boolean,
  ) {
    const there = other.site
    this.say(`  → ${there.where()}`)
    const at = await level(site, chosen, link, there, 'push')
    if ('ended' in at)
      return linkEnded(
        'push',
        site,
        chosen,
        { ...other, key: link.workspace, name: link.name },
        { how: at.ended, end: 'there' },
        yes,
      )
    const answer = {
      to: there.where(),
      workspace: link.workspace,
      name: at.name,
      editable,
      linked: true,
    }
    const bring = (count: number) => {
      if (count > 0)
        this.say(`  ${count} there to bring in: crombolo workspace pull "${chosen.name}"`)
    }
    if (at.link.toSend === 0 && !editable) {
      this.say(`  Nothing to send: "${at.name}" there has every change here.`)
      bring(at.theirs.toSend)
      this.changedNothing = true
      return { ...answer, actions: [], conflicts: [], toSend: 0, toBring: at.theirs.toSend }
    }
    const { body } = await exchange(
      { site, ...chosen, revision: at.link.revision },
      { site: there, key: link.workspace },
      { check: !yes, editable, io: this },
    )
    if (body.sentBy)
      throw waitingRefusal(body.sentBy, at.name, `on ${there.link.name}`, 'push', other.flags)
    sayActions(this, body.actions)
    sayExchanged(this, body)
    if (body.refused)
      this.fail('refused', `"${at.name}" there could not take it. Nothing was sent.`, undefined, {
        conflicts: body.conflicts ?? [],
      })
    if (!yes) {
      this.say(`  would update "${at.name}" there`)
      this.say('  Nothing was sent: --yes sends it.')
      this.changedNothing = true
    } else {
      if ((body.conflicts ?? []).length > 0) this.outcome = 'conflicts_found'
      this.say(`  sent: "${at.name}" there is updated (${link.workspace})`)
      bring(body.link?.toSend ?? 0)
    }
    return {
      ...answer,
      actions: body.actions ?? [],
      conflicts: body.conflicts ?? [],
      toSend: body.link?.toBring ?? at.link.toSend,
      toBring: body.link?.toSend ?? at.theirs.toSend,
    }
  }
}

/** Story 729's push: to or from a site that links no workspaces, or besides the one linked. */
async function sentUnlinked(
  io: Pick<Io, 'say'>,
  site: WorkSite,
  chosen: Chosen,
  there: WorkSite,
  editable: boolean,
  yes: boolean,
): Promise<{ status: number; body: Exchanged }> {
  const taken = await site.call('GET', `workspaces/${chosen.key}/change`)
  if (!taken.ok)
    throw new CliError(
      'refused',
      `The workspace could not be taken: ${(await problemOf(taken)).message}`,
    )
  const bytes = new Uint8Array(await taken.arrayBuffer())
  await sendPublicFiles(io, { site, workspace: chosen.key }, there, bytes, { check: !yes })
  const answered = await there.call(
    'PUT',
    yes ? `changes?stage=true${editable ? '&editable=true' : ''}` : 'changes?check=true',
    bytes,
    {
      'content-type': 'application/gzip',
      'crombolo-sha256': taken.headers.get('crombolo-sha256') ?? '',
    },
  )
  if (answered.ok || answered.status === 409)
    return { status: answered.status, body: (await answered.json()) as Exchanged }
  const problem = await problemOf(answered)
  const unavailable = notStagedNow(problem)
  if (unavailable) throw unavailable
  throw new CliError(answered.status === 403 ? 'auth' : 'refused', problem.message)
}
