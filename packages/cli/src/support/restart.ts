/**
 * `crombolo restart` (story 241): a new server for a site, from the `crombolo
 * start` that supervises it, here by a signal or on a remote through the remote
 * protocol. The old server serves until the new one does, and keeps serving
 * when the new one fails; on a small instance it stops first (story 718).
 */
import { join } from 'node:path'
import { CliError } from '../errors.ts'
import type { HostedSite } from '../profiles/choose.ts'
import { problemOf } from '../remote/client.ts'
import { connectSite, needEnvironment } from './remote.ts'
import type { Io } from './site.ts'
import { RESTART_FILE, readRestart, readSupervisor } from './supervise.ts'

export interface Restarted {
  ok: boolean
  reason?: string
  /** Nothing serves now: the old server had stopped. */
  stopped?: boolean
}

/** Longer than the supervisor gives a new server to boot, so its answer is the one reported. */
const WAIT_MS = 150_000

/** Signals the site's supervisor and waits for what the restart came to. */
export async function restartLocal(io: Io, siteDir: string): Promise<Restarted> {
  const supervisor = readSupervisor(siteDir)
  if (!supervisor)
    throw new CliError('unavailable', 'No `crombolo start` is running for this site.', {
      hint: 'Start it with `crombolo start`; a site its host runs is restarted the way that host restarts it.',
    })
  const asked = Date.now()
  process.kill(supervisor.pid, 'SIGHUP')
  io.progress(`  restarting  the server on port ${supervisor.port}`)
  const deadline = asked + WAIT_MS
  while (Date.now() < deadline) {
    await Bun.sleep(250)
    const last = readRestart(siteDir)
    if (last && Date.parse(last.at) >= asked)
      return {
        ok: last.ok,
        ...(last.reason ? { reason: last.reason } : {}),
        ...(last.stopped ? { stopped: true } : {}),
      }
  }
  throw new CliError('unavailable', 'The restart did not finish in time.', {
    hint: `${join(siteDir, RESTART_FILE)} says how it ended.`,
  })
}

/** Asks a hosted site for a new server, and waits for its answer. */
export async function restartRemote(io: Io, remote: HostedSite): Promise<Restarted> {
  const { site, client, discovery, environment } = await connectSite(remote)
  const env = needEnvironment(environment, discovery)
  if (!discovery.capabilities.includes('restart'))
    throw new CliError('refused', `${site.name} cannot be restarted from here.`, {
      hint: 'It was not started with `crombolo start`, or its CROMBOLO_REMOTE_ACCESS is not all; restart it the way its host does.',
    })
  io.progress(`  restarting  ${site.name}`)
  const response = await client.api(`environments/${env}/restart`, { method: 'POST' })
  if (response.status === 502) {
    const body = (await response.json().catch(() => ({}))) as { detail?: string }
    return { ok: false, ...(body.detail ? { reason: body.detail } : {}) }
  }
  if (!response.ok) throw await problemOf(response)
  if (response.status !== 202) return { ok: true }
  // The server that answered stops for the new one, which says how it went.
  const { restarting } = (await response.json()) as { restarting: string }
  return remoteOutcome(
    () => client.api(`environments/${env}/restart`),
    Date.parse(restarting),
    WAIT_MS,
  )
}

/** Asks until a server answers that a restart since then ended, and how; none does while it is stopped. */
export async function remoteOutcome(
  ask: () => Promise<Response>,
  since: number,
  waitMs: number,
  everyMs = 500,
): Promise<Restarted> {
  const deadline = Date.now() + waitMs
  while (Date.now() < deadline) {
    await Bun.sleep(everyMs)
    const last = await ask()
      .then(async (response) =>
        response.ok
          ? (
              (await response.json()) as {
                last: { at: string; ok: boolean; reason?: string } | null
              }
            ).last
          : null,
      )
      .catch(() => null)
    if (!last || Date.parse(last.at) < since) continue
    // Whatever runs the site started it again, or nothing here could have answered.
    return last.ok ? { ok: true } : { ok: false, ...(last.reason ? { reason: last.reason } : {}) }
  }
  return { ok: false, stopped: true, reason: 'no server answered once the old one had stopped' }
}
