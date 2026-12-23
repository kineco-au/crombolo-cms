import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import type { ServerAction } from '@crombolo/common'
import { Ok, type Outcome } from '@crombolo/core'
import {
  ACTIONS_DIR,
  actionModules,
  isInterceptableAction,
  NotTriedError,
  type ScratchStore,
  siteToTry,
} from '@crombolo/server'
import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { siteConfig } from '../../support/site.ts'

/** What an action answered, as an island's call is told it. */
async function answerOf(result: unknown) {
  if (result instanceof Response) return { ok: result.ok, status: result.status }
  const outcome = result as Outcome
  if (typeof outcome?.isOutcome === 'function' && outcome.isOutcome())
    return outcome.isRedirect
      ? { ok: true, redirect: outcome.location }
      : {
          ok: false,
          status: outcome.status,
          message: outcome.message,
          errors: outcome.errors ?? [],
        }
  return { ok: true, value: result instanceof Ok ? result.value : result }
}

export default class ComponentsIntercept extends BaseCommand {
  static override summary =
    'try a server action as anywhere but the live site runs it, and see what was intercepted'
  static override description =
    'Runs the action here with the fields given. What it wraps in `interceptable` is intercepted and listed, and what it writes through `site()` is kept in memory: nothing intercepted is stored or sent, and what it does unwrapped really happens. An action with nothing intercepted is refused, since it would run for real. With --scratch, what one step made is there for the next. An action made with `formAction` is given the fields as its form checks them, and a function made with `onApproved` or `onRejected` an entry of them, as its type or --form checks them.'
  static override examples = [
    '<%= config.bin %> components intercept account.register email=ada@example.test name=Ada',
    '<%= config.bin %> components intercept account.register email=ada@example.test --scratch visit.json',
    '<%= config.bin %> components intercept enquiries.send --form contactUs name=Ada email=ada@example.test',
    '<%= config.bin %> components intercept enquiries.send name=Ada --given recipients=team@example.test',
    '<%= config.bin %> components intercept trade.applyApproved name=Ada email=ada@example.test',
    '<%= config.bin %> components intercept account.rename name="Ada L" --scratch visit.json --member ada@example.test',
  ]
  static override strict = false
  static override args = {
    action: Args.string({
      required: true,
      description: "the action's id, account.register, then its form's fields as field=value",
    }),
  }
  static override flags = {
    scratch: Flags.string({
      summary: 'the file the scratch store is read from and written back to; made when missing',
      helpValue: '<file>',
    }),
    form: Flags.string({
      summary: "the form it is sent from, by alias, where a form's action has several",
      helpValue: '<alias>',
    }),
    given: Flags.string({
      summary: 'a value the page would hand that form, which the action reads as entry.given',
      helpValue: '<name>=<value>',
      multiple: true,
    }),
    member: Flags.string({
      summary: "who is signed in: a member the store holds, or the site's, by e-mail or key",
      helpValue: '<e-mail>',
    }),
  }
  static override access = 'site' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [
      { name: 'action', type: 'string' },
      {
        name: 'result',
        type: 'object',
        description: 'what it answered: ok, with value or redirect; or status, message, errors',
      },
      {
        name: 'intercepted',
        type: 'array',
        items: { type: 'object' },
        description:
          'each operation intercepted, in order: does, and shows where it gives one; an e-mail has its id, from, to, subject and text',
      },
    ],
    errors: ['usage', 'auth', 'not_found', 'refused', 'io'],
  } as const

  async run() {
    const { args, argv, flags } = await this.parse(ComponentsIntercept)
    const split = (pair: string, what: string): [string, string] => {
      const at = pair.indexOf('=')
      if (at < 1) this.fail('usage', `"${pair}" is not ${what}=value.`)
      return [pair.slice(0, at), pair.slice(at + 1)]
    }
    const form = new FormData()
    for (const pair of (argv as string[]).slice(1)) form.append(...split(pair, 'field'))
    const given = flags.given && Object.fromEntries(flags.given.map((pair) => split(pair, 'name')))
    const scratch = this.#read(flags.scratch)
    const config = await siteConfig()
    const id = args.action
    const listed = actionModules(config.componentsDir)
      .modules.flatMap((module) => [...module.actions, ...module.decisions])
      .find((action) => action.id === id)
    if (!listed)
      this.fail(
        'not_found',
        `There is no action "${id}" under ${ACTIONS_DIR}/.`,
        '`crombolo components list --actions` lists them.',
      )
    const site = await siteToTry(config)
    try {
      const loaded = site.actions()
      const action =
        loaded?.byId(id) ??
        (loaded?.decisions.find((one) => one.id === id)?.run as ServerAction | undefined)
      if (!action)
        this.fail('refused', `${id} did not load.`, '`crombolo components check` says why.')
      if (listed.intercepted.rule === null && !isInterceptableAction(action))
        this.fail('refused', `${id} has nothing intercepted: it would run for real.`)
      const run = await site
        .intercept(id, action, form, { scratch, member: flags.member, form: flags.form, given })
        .catch((error: unknown) => {
          if (error instanceof NotTriedError) this.fail('refused', error.message)
          throw error
        })
      if (flags.scratch)
        writeFileSync(flags.scratch, `${JSON.stringify(run.scratch, null, 2)}\n`, { mode: 0o600 })
      const result = await answerOf(run.result)
      const width = Math.max(0, ...run.intercepted.map((op) => op.does.length)) + 4
      const texts = new Map(
        run.scratch.records.flatMap((record) =>
          record.kind === 'email' ? [[record.key, (record.data as { text?: string }).text]] : [],
        ),
      )
      const intercepted = run.intercepted.map((op) => {
        const text = op.email && texts.get(op.email.id)
        return op.email && text !== undefined ? { ...op, email: { ...op.email, text } } : op
      })
      for (const { does, shows, email } of intercepted) {
        this.say(shows === undefined ? does : `${does.padEnd(width)}${shows}`)
        if (email && 'text' in email)
          for (const line of email.text.trimEnd().split('\n')) this.say(`  ${line}`.trimEnd())
      }
      if (!result.ok) {
        this.say(['Refused', result.status, result.message].filter(Boolean).join(' '))
        for (const error of result.errors ?? []) this.say(`  ${error.field}: ${error.message}`)
      }
      this.say('Nothing intercepted is stored or sent.')
      return { action: id, result, intercepted }
    } finally {
      await site.close()
    }
  }

  #read(file: string | undefined): ScratchStore | undefined {
    if (file === undefined || !existsSync(file)) return undefined
    try {
      const store = JSON.parse(readFileSync(file, 'utf8')) as ScratchStore
      if (Array.isArray(store.records)) return store
    } catch {}
    return this.fail('io', `${file} is not a scratch store.`)
  }
}
