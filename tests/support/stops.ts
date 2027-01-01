/** Sites whose server is killed at a named point, in a process of its own, and started again (story 952). */
import { expect } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { StopPoint } from '@crombolo/core'
import { connect, type Db } from '@crombolo/data'
import type { CromboloConfig, installBundleContent } from '@crombolo/server'
import { contentSite } from './content-site.ts'
import { type Harness, signedInServer } from './harness.ts'
import type { Cleanup } from './one-language-sites.ts'
import { expectUndamaged } from './undamaged.ts'

/** How often a server that is to be killed says that it is at a job: one is silent after six. */
export const JOB_BEAT_SECONDS = 1

export const BEGINS = 'It begins.'

export interface WhatStops {
  config: Partial<CromboloConfig>
  /** Where it dies; with none, it is killed from outside. */
  point?: StopPoint
  nth: number
  /** `file` is sent as it is, with its hash, as a token's own call. */
  requests?: Array<{
    method: string
    path: string
    body?: unknown
    workspace?: string
    file?: string
    /** Asked for as the job of this key, and waited for (story 1257). */
    job?: string
  }>
  /** Uploaded first, before it says that it begins. */
  upload?: { id: string; name: string; text: string }
  job?: { name: string; payload: unknown }
  install?: Parameters<typeof installBundleContent>[2]
}

/**
 * A site with files of its own. With `beside`, the server it was made with runs throughout, as one
 * of several; without, it is closed before another is killed.
 */
export async function stoppable(
  cleanup: Cleanup,
  beside: boolean,
  files: Record<string, string> = {},
  config: Partial<CromboloConfig> = {},
) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const folder = mkdtempSync(join(process.cwd(), 'output', 'stopped-'))
  cleanup.push(() => rmSync(folder, { recursive: true, force: true }))
  const given = {
    sqliteFile: join(folder, 'site.sqlite'),
    mediaDir: join(folder, 'media'),
    ...config,
  }
  const site = await contentSite(given, files)
  cleanup.push(site.close)
  // What one written to JSON and read again is left with.
  const kept = JSON.parse(JSON.stringify(site.h.server.config)) as CromboloConfig
  const other = { ...kept, nodeId: 'stopped' }
  let closed = false
  let answered = ''

  /**
   * Runs `what` in a server killed at the point, or so many milliseconds after it begins; false
   * where it got to its end.
   */
  const killed = async ({
    afterMs,
    ...what
  }: Omit<WhatStops, 'config' | 'nth'> & { nth?: number; afterMs?: number }) => {
    if (!beside && !closed) {
      await site.h.db.close()
      closed = true
    }
    const file = join(folder, 'what.json')
    writeFileSync(file, JSON.stringify({ nth: 1, ...what, config: other }))
    const child = Bun.spawn([process.execPath, join(import.meta.dir, 'stops-serving.ts'), file], {
      stdout: 'pipe',
      stderr: 'pipe',
      env: { ...process.env },
    })
    const said = async () => {
      let all = ''
      let waits = afterMs !== undefined
      for await (const piece of child.stdout.pipeThrough(new TextDecoderStream())) {
        all += piece
        if (!waits || !all.includes(BEGINS)) continue
        waits = false
        setTimeout(() => child.kill('SIGKILL'), afterMs)
      }
      return all
    }
    const [out, err] = await Promise.all([said(), new Response(child.stderr).text()])
    await child.exited
    if (child.signalCode === 'SIGKILL') return true
    expect(out, `${out}\n${err}`).toContain('It was not stopped.')
    answered = out
    return false
  }

  /** Starts the killed server again, looks for damage, and asks it and the one beside it. */
  const started = async <T>(look: (h: Harness) => Promise<T>): Promise<T> => {
    const h = await signedInServer({
      eachPublished: true,
      keepDatabase: true,
      config: { ...other },
    })
    try {
      expect((await h.call('/umbraco/')).status).toBeLessThan(500)
      await expectUndamaged(h)
      const seen = await look(h)
      if (beside) {
        await site.h.server.poll()
        expect(await look(site.h)).toEqual(seen)
      }
      return seen
    } finally {
      await h.db.close()
    }
  }

  const inDb = async <T>(work: (db: Db) => Promise<T>): Promise<T> => {
    const db = await connect({ dialect: kept.dialect, file: kept.sqliteFile })
    try {
      return await work(db)
    } finally {
      await db.close()
    }
  }

  return {
    h: site.h,
    root: site.root,
    folder,
    config: kept,
    killed,
    /** What the last that got to its end answered. */
    answered: () => answered,
    started,
    inDb,
    /** Makes the killed server's jobs as silent as they are two minutes later; before `started`. */
    silent: () =>
      inDb((db) =>
        db.q
          .updateTable('job')
          .set({ claimed_at: '1970-01-01 00:00:00' as never })
          .where('state', '=', 'running')
          .where('claimed_by', 'like', 'stopped#%')
          .execute(),
      ),
  }
}

/** Runs what is due until every job is done, whichever server takes it up; those that aren't in time. */
export async function jobsLeft(h: Harness, withinMs = 20_000) {
  const until = Date.now() + withinMs
  for (;;) {
    await h.server.backgroundJobs.runDue()
    const jobs = await h.server.db.q
      .selectFrom('job')
      .select(['name', 'state', 'last_error'])
      .execute()
    const left = jobs.filter(({ state }) => state !== 'succeeded')
    if (left.length === 0 || Date.now() > until) return left
    await Bun.sleep(100)
  }
}
