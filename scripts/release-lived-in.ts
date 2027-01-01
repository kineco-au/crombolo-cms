/**
 * Upgrades a site that has been worked in to this commit's release (story 954): the site is made
 * with an earlier release's own command line, upgraded in place, and then finished: its work
 * published, its schedules kept, its changes undone. docs/packaging-and-upgrades.md, "A lived-in
 * site upgraded".
 *
 *   bun run release:lived-in --from newest
 *   bun run release:lived-in --from one-before --sqlite
 *
 * `--version <older>` names a release instead. On Postgres it needs `CROMBOLO_POSTGRES_URL`.
 */
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { DEFAULT_BACKOFFICE_PATH, managementApiPath } from '@crombolo/core'
import { compareVersions } from '@crombolo/data'
import { lastReleases, publishedReleases } from './beside-versions.ts'
import {
  freshDatabase,
  type Node,
  PASSWORD,
  type Ran,
  Release,
  serves,
} from './installed-release.ts'
import { findsLeftInBin, type LeftInBin, leaveInBin } from './left-in-bin.ts'
import {
  accepting,
  approve,
  draftOf,
  type Held,
  held,
  type Lived,
  leaveDrafts,
  leaveTimes,
  liveIn,
  lossOf,
  requestOf,
  siteFiles,
  TIMED,
  UNFINISHED,
} from './lived-in-site.ts'
import { administrator, answered, NPM, packAll, packedRegistry } from './packed-registry.ts'
import { UMBRELLA_MANIFEST } from './release-compatibility.ts'

const API = managementApiPath(DEFAULT_BACKOFFICE_PATH)
const LAST = ['newest', 'one-before'] as const

/** The exit codes of an answer: refused, a conflict, something to accept or settle first. */
const ANSWERS = new Set([6, 7, 8, 21, 22, 23])

class Trial {
  readonly faults: string[] = []
  readonly #started = Date.now()

  say(line: string): void {
    console.log(`  ${((Date.now() - this.#started) / 1000).toFixed(0).padStart(4)}s  ${line}`)
  }

  fault(what: string, detail = ''): void {
    this.faults.push(what)
    this.say(`FAULT  ${what}${detail ? `\n${detail.trim().replace(/^/gm, '           ')}` : ''}`)
  }

  /** A step whose failure is reported and doesn't stop the rest. */
  async check(what: string, does: () => Promise<unknown>): Promise<void> {
    const before = this.faults.length
    try {
      await does()
      if (this.faults.length === before) this.say(`ok  ${what}`)
    } catch (error) {
      this.fault(what, (error as Error).message)
    }
  }
}

/** What a command answered, without the lines of a server's log. */
const said = ({ code, out, err }: Ran): string =>
  `exit ${code}\n${out}${err}`
    .split('\n')
    .filter((line) => !/^\S+ (INF|WRN) /.test(line))
    .join('\n')
    .slice(0, 4000)

async function undamaged(trial: Trial, release: Release, after: string): Promise<void> {
  const ran = await release.tried('content', 'check')
  if (ran.code !== 0) trial.fault(`the damage check finds something after ${after}`, said(ran))
}

/** Whether a command did it, or answered why not; anything else is a fault. */
function didOrSaid(trial: Trial, what: string, ran: Ran): boolean {
  if (ran.code === 0) return true
  if (ANSWERS.has(ran.code) && ran.err.trim())
    trial.say(`ok  ${what}: not done, and says why\n${said(ran).replace(/^/gm, '           ')}`)
  else trial.fault(what, said(ran))
  return false
}

function differences(was: Held, is: Held): string[] {
  return (Object.keys(was) as Array<keyof Held>).flatMap((part) => {
    const [a, b] = [new Set(was[part]), new Set(is[part])]
    return [
      ...was[part].filter((one) => !b.has(one)).map((one) => `${part}: gone ${one.slice(0, 400)}`),
      ...is[part].filter((one) => !a.has(one)).map((one) => `${part}: new  ${one.slice(0, 400)}`),
    ]
  })
}

/** Story 1121: each draft is in a workspace of whoever saved it, and Main has what was live. */
async function draftsMoved(trial: Trial, release: Release): Promise<void> {
  const { out } = await release.tried('workspace', 'list', '-o', 'json')
  const { items } = JSON.parse(out) as {
    items: Array<{ name: string }>
  }
  for (const { page, who, leaves } of UNFINISHED)
    await trial.check(`the draft of ${who} is in a workspace, and is not live`, async () => {
      const names = items
        .map(({ name }) => name)
        .filter((name) => name.startsWith(leaves ? 'Drafts of people who' : `${who}'s drafts, `))
      if (names.length !== 1) throw new Error(`Its workspaces: ${names.join(', ') || 'none'}`)
      const show = ['content', 'show', page, '-o', 'json']
      const there = await release.crombolo(...show, '--workspace', names[0] as string)
      if (!there.includes(draftOf(who))) throw new Error(there)
      const main = await release.crombolo(...show)
      if (main.includes(draftOf(who)) || !main.includes('As it was')) throw new Error(main)
    })
}

/** Story 1122: each time a page had is a scheduled change, and none was made twice. */
async function timesMoved(trial: Trial, release: Release): Promise<void> {
  const listed = ['changes', '--state', 'scheduled', '--take', '100', '-o', 'json']
  const { out } = await release.tried(...listed)
  const { items } = JSON.parse(out) as {
    items: Array<{ id: string; name: string; goLive?: { at: string } }>
  }
  for (const { page, at, until } of TIMED)
    await trial.check(`the times of ${page} are a scheduled change`, async () => {
      const made = items.filter(({ name }) => name === page.split('/').at(-1))
      const [change] = made
      const first = new Date(at ?? (until as string)).toISOString()
      if (made.length !== 1 || !change || change.goLive?.at !== first)
        throw new Error(JSON.stringify(made))
      const says = await release.crombolo('changes', change.id)
      if (at && until && !says.includes(`unpublished again ${until.slice(0, 10)}`))
        throw new Error(says)
    })
}

/** What still waits is as it was, and what was due goes live. */
async function stands(trial: Trial, release: Release, server: Node, lived: Lived): Promise<void> {
  await trial.check('what was due during the upgrade goes live', () =>
    // Scheduled times are looked at every minute.
    serves(server, ...lived.due.shows, 150_000),
  )
  await trial.check('what is scheduled still is', async () => {
    const listed = await release.crombolo('workspace', 'list', '--scheduled')
    if (!listed.includes(lived.scheduled.workspace)) throw new Error(listed)
  })
  await trial.check(
    'what waits for approval still does, and what is approved still is',
    async () => {
      for (const [name, words] of [
        [lived.waiting, '"state":"waiting"'],
        [lived.approved, 'approved'],
      ] as const) {
        const { says } = await requestOf(server, name)
        if (!says.includes(words)) throw new Error(`${name}: ${says}`)
      }
    },
  )
  await trial.check('people keep their limits', async () => {
    const group = await release.crombolo('users', 'groups', 'show', 'danish', '-o', 'json')
    if (group !== lived.group) throw new Error(`${lived.group}\n${group}`)
    const call = await administrator(server.url, PASSWORD, 'dagny@example.com')
    const root = await answered(await call(`${API}/tree/document/root?skip=0&take=50`), 200)
    const { items } = (await root.json()) as {
      items: Array<{ id: string; variants: Array<{ name: string }> }>
    }
    const names = items.map(({ variants }) => variants[0]?.name)
    if (names.join() !== 'News') throw new Error(`sees ${names.join()}`)
  })
}

/** Each conflict is answered for the workspace, as whoever publishes it would. */
async function settle(trial: Trial, release: Release, name: string): Promise<void> {
  const { code, out } = await release.tried('workspace', 'conflicts', name, '-o', 'json')
  if (code !== 22) return
  const { items } = JSON.parse(out) as { items: Array<{ item: string; name: string }> }
  trial.say(`${name} conflicts with Main in ${items.map((one) => one.name).join(', ')}`)
  for (const { item } of items) {
    const ran = await release.tried('workspace', 'resolve', name, item, '--mine')
    if (ran.code !== 0) trial.fault(`${name}'s conflict over ${item} can be answered`, said(ran))
  }
}

async function publishEach(
  trial: Trial,
  release: Release,
  lived: Lived,
  start: () => Promise<Node>,
): Promise<void> {
  let server = await start()
  for (const { name, types, shows } of lived.open)
    await trial.check(`the workspace ${name}`, async () => {
      if (name === lived.scheduled.workspace)
        await release.crombolo('workspace', 'unschedule', name, '--yes')
      if (name === lived.waiting) await approve(server, name)
      else {
        await settle(trial, release, name)
        const ran = await release.tried(
          'workspace',
          'publish',
          name,
          '--yes',
          ...(await lossOf(release, name)),
        )
        if (!didOrSaid(trial, `${name} is published`, ran)) return
      }
      if (types) {
        // A server is replaced once another process has published types: until then it is read only.
        await server.stop()
        server = await start()
      }
      if (shows) await serves(server, ...shows)
      await undamaged(trial, release, `${name} was published`)
    })
}

/** Newest first, so each is held to what the site held before that change was made. */
async function undoEach(trial: Trial, release: Release, lived: Lived): Promise<void> {
  const left: RegExp[] = []
  for (const { what, id, before, imported, leaves } of [...lived.changes].reverse())
    await trial.check(`undoing ${what}`, async () => {
      const ran = imported
        ? await release.tried('site', 'revert', id)
        : await accepting(release, 'revert', id, '--yes')
      if (ran.code !== 0) throw new Error(said(ran))
      const [, change] = /changes publish ([\w-]+)/.exec(said(ran)) ?? []
      if (change) {
        const live = await accepting(release, 'changes', 'publish', change, '--yes')
        if (live.code !== 0) throw new Error(said(live))
      }
      if (leaves) left.push(leaves)
      // What an undo says it can't bring back is no fault.
      for (const [, name] of ran.out.matchAll(/live below "([^"]+)" comes back as a draft/g))
        left.push(new RegExp(`"name":"${RegExp.escape(name as string)}"}\\] (published|draft) `))
      await undamaged(trial, release, `undoing ${what}`)
      if (!before) return
      const others = differences(before, await held(release)).filter(
        (one) => !left.some((expected) => expected.test(one)),
      )
      if (others.length > 0)
        trial.fault(`undoing ${what} leaves the site otherwise`, `${ran.out}\n${others.join('\n')}`)
    })
}

const FILES = { site: '../whole-site.tgz', users: '../users.tgz' }

const EARLIER_FILES = 'content files of the earlier release'

/** 0.116 and earlier write no key for a media folder (story 983), so one made on the site is asked about. */
function onlyFoldersUnnamed(ran: Ran): boolean {
  const asked = [...said(ran).matchAll(/^\s*\[(?!auto)\w+\s*\] (.+)$/gm)].map(
    ([, text]) => text ?? '',
  )
  return (
    ANSWERS.has(ran.code) &&
    asked.length > 0 &&
    asked.every((text) => /^something called "[^".]+" is already here, so /.test(text))
  )
}

/** Each file is applied to the site it was written from, which then holds what it held. */
async function applyFiles(trial: Trial, release: Release, lived: Lived): Promise<void> {
  const apply = async (what: string, ...args: string[]) =>
    trial.check(`${what}, applied after the upgrade`, async () => {
      const ran = await accepting(release, ...args)
      if (what === EARLIER_FILES && onlyFoldersUnnamed(ran))
        return trial.say(
          `ok  ${what}: only its media folders have no key in them, and are asked about`,
        )
      if (what.startsWith('content files') && ran.code !== 0)
        return trial.fault(`${what} are refused by the site they were written from`, said(ran))
      if (!didOrSaid(trial, what, ran)) return
      const [, change] = /changes publish ([\w-]+)/.exec(said(ran)) ?? []
      if (change) {
        const live = await accepting(release, 'changes', 'publish', change, '--yes')
        if (!didOrSaid(trial, `${what}, published`, live)) return
      }
      await undamaged(trial, release, `${what} were applied`)
      const others = differences(lived.held, await held(release))
      if (others.length > 0) trial.fault(`${what} leave the site otherwise`, others.join('\n'))
    })
  await apply('its users file', 'users', 'import', FILES.users, '--update')
  await apply(EARLIER_FILES, 'site', 'apply')
  await release.crombolo('content', 'export', '--all')
  await apply('content files written again', 'site', 'apply')
  await apply('its whole-site file', 'site', 'import', FILES.site, '--replace', '--yes')
}

interface Kept {
  env: Record<string, string>
  drop(): Promise<void>
}

async function tryUpgrade(
  candidate: string,
  older: string,
  server: string | undefined,
): Promise<string[]> {
  const trial = new Trial()
  const work = mkdtempSync(join(tmpdir(), 'crombolo-lived-in-'))
  const nodes: Node[] = []
  const bases: Kept[] = []
  let packed: ReturnType<typeof packedRegistry> | undefined
  const started = async (starting: Promise<Node>) => {
    const node = await starting
    nodes.push(node)
    return node
  }
  try {
    const base = server ? await freshDatabase(server) : undefined
    if (base) bases.push(base)
    // Whoever has the server's shell runs its commands, and its types are changed on the site.
    const open = {
      CROMBOLO_CLI_ACCESS: 'open',
      CROMBOLO_SCHEMA_WRITABLE: 'true',
      CROMBOLO_BUNDLE_PASSPHRASE: PASSWORD,
    }
    const env: Record<string, string> = { ...(base?.env ?? { CROMBOLO_DB: 'sqlite' }), ...open }
    const before = new Release(work, older, NPM, env, 'site')
    await before.installCli()
    await before.crombolo('init', '--name', 'Lived in', '--template', 'basic')
    siteFiles(before.site)
    await before.crombolo('site', 'urls', '--show-top-level', '--no-apply')
    await before.crombolo('languages', 'add', 'da-DK', '--name', 'Danish')
    await before.installSite()
    trial.say(`${older} is installed from npm, with a new site`)
    const old = await started(before.start('all', '--bundle', '.', '--publish'))
    const lived = await liveIn(before, old, (what) => trial.say(what))
    await undamagedBefore(trial, before)

    await before.crombolo('site', 'export', '--with-media', '--drafts', '--out', FILES.site)
    await before.crombolo('users', 'export', '--out', FILES.users)
    cpSync(before.site, join(work, 'files'), { recursive: true, verbatimSymlinks: true })
    await new Release(work, older, NPM, env, 'files').crombolo('content', 'export', '--all')
    trial.say(`its files are written by ${older}`)

    // A release from 0.118.0 on holds no draft in Main.
    const drafts = compareVersions(older, '0.118.0') < 0
    let left: LeftInBin | undefined
    if (drafts) {
      const quiet = new Release(work, older, NPM, { ...env, CROMBOLO_JOBS: 'off' }, 'site')
      const saving = await started(quiet.start('all'))
      await leaveDrafts(quiet, saving)
      await leaveTimes(quiet)
      left = await leaveInBin(quiet, saving)
      await saving.stop()
      trial.say(
        'drafts of two people, and of one who left, pages with times of their own, and things changed in each recycle bin',
      )
    }

    packAll()
    packed = packedRegistry()
    const after = new Release(work, candidate, packed.url, env, 'site')
    for (const gone of ['node_modules', 'bun.lock'])
      rmSync(join(after.site, gone), { recursive: true, force: true })
    await after.installCli()
    await after.installSite()
    trial.say(`${candidate} is installed over it from its packed packages`)
    const check = await after.tried('upgrade', 'check')
    trial.say(`crombolo upgrade check:\n${said(check)}`)
    await trial.check('crombolo upgrade', async () => trial.say(await after.crombolo('upgrade')))
    await after.crombolo('upgrade', 'check', '--fix')
    await undamaged(trial, after, 'the upgrade')
    const same = differences(lived.held, await held(after))
    if (same.length > 0) trial.fault('the upgrade changed what the site holds', same.join('\n'))

    if (drafts) {
      await draftsMoved(trial, after)
      await timesMoved(trial, after)
    }

    // Each part is tried on a copy of its own, so none is told apart by another.
    const copyOf = async (name: string) => {
      const copied = server && base ? await freshDatabase(server, base.url) : undefined
      if (copied) bases.push(copied)
      const place = join(work, name)
      cpSync(after.site, place, { recursive: true, verbatimSymlinks: true })
      return new Release(work, candidate, packed?.url ?? NPM, { ...env, ...copied?.env }, name)
    }
    const undone = await copyOf('undone')
    const applied = await copyOf('applied')
    cpSync(join(work, 'files', 'content'), join(applied.site, 'content'), { recursive: true })
    if (left) {
      const [bins, emptied] = [await copyOf('bins'), left]
      await trial.check(
        'what was changed in the recycle bins is listed, restored and deleted',
        () => findsLeftInBin(bins, emptied),
      )
    }

    await Bun.sleep(Math.max(0, lived.due.at - Date.now()))
    let now = await started(after.start('all'))
    const starting = async () => {
      await now.stop()
      now = await started(after.start('all'))
      return now
    }
    await stands(trial, after, now, lived)
    await publishEach(trial, after, lived, starting)
    const errors = nodes
      .slice(1)
      .flatMap((node) => node.output().split('\n'))
      .filter((line) => line.includes('ERROR'))
    if (errors.length > 0) trial.fault('the server logged an error', errors.slice(0, 20).join('\n'))
    await undoEach(trial, undone, lived)
    await applyFiles(trial, applied, lived)
    trial.say('done')
  } catch (error) {
    trial.fault(
      'it could not go on',
      `${(error as Error).stack}\n${nodes.map((node) => node.output().split('\n').slice(-40).join('\n')).join('\n')}`,
    )
  } finally {
    for (const node of nodes) await node.stop()
    packed?.stop()
    for (const base of bases) await base.drop()
    rmSync(work, { recursive: true, force: true })
  }
  return trial.faults
}

/** What the earlier release's own check finds of its own making is said, and held against nobody. */
async function undamagedBefore(trial: Trial, release: Release): Promise<void> {
  const ran = await release.tried('content', 'check')
  if (ran.code !== 0) trial.say(`before the upgrade the damage check finds:\n${said(ran)}`)
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      from: { type: 'string', default: 'newest' },
      version: { type: 'string' },
      sqlite: { type: 'boolean', default: false },
    },
  })
  const which = LAST.indexOf(values.from as (typeof LAST)[number])
  if (which < 0) throw new Error(`--from is ${LAST.join(' or ')}.`)
  const server = values.sqlite ? undefined : Bun.env.CROMBOLO_POSTGRES_URL
  if (!values.sqlite && !server)
    throw new Error(
      'CROMBOLO_POSTGRES_URL names the Postgres server to try it on; --sqlite needs none.',
    )
  const { version: candidate } = JSON.parse(readFileSync(UMBRELLA_MANIFEST, 'utf8')) as {
    version: string
  }
  const older = values.version ?? lastReleases(candidate, await publishedReleases())[which]
  if (!older) {
    console.log(`There is no ${values.from} release to upgrade from.`)
    return
  }
  console.log(
    `A site lived in on ${older} is upgraded to ${candidate}, on ${server ? 'Postgres' : 'SQLite'}`,
  )
  const faults = await tryUpgrade(candidate, older, server)
  if (faults.length > 0)
    throw new Error(`\n${faults.length} fault(s):\n${faults.map((one) => `  ${one}`).join('\n')}`)
}

if (import.meta.main)
  try {
    await main()
  } catch (error) {
    console.error((error as Error).message)
    process.exit(1)
  }
