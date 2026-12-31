/** Story 1257: how a screen waits for a job, and what it says meanwhile. No site is needed. */
import { describe, expect, test } from 'bun:test'
import { createChangeJobs, JOB_WORDS } from '../packages/backoffice-host/plugin/change-jobs.js'

type Job = Record<string, unknown>
const refused = (status: number, body: Record<string, unknown> = {}) =>
  Object.assign(new Error('refused'), { status, body })

/** Jobs whose looks answer these in turn, on a clock that a wait moves on. */
function screen(looks: Array<Job | Error>) {
  const kept = new Map<string, string>()
  let time = 0
  const lines: string[] = []
  const looked: string[] = []
  const jobs = () =>
    createChangeJobs({
      look: async (id: string) => {
        looked.push(id)
        const next = looks.shift()
        if (next instanceof Error) throw next
        if (!next) throw new Error('Nothing more was to be asked')
        return next
      },
      storage: {
        getItem: (key: string) => kept.get(key) ?? null,
        setItem: (key: string, value: string) => void kept.set(key, value),
        removeItem: (key: string) => void kept.delete(key),
      },
      sleep: async (ms: number) => {
        time += ms
      },
      now: () => time,
      newKey: () => 'the-key',
    })
  const tell = (line: string) => {
    if (lines.at(-1) !== line) lines.push(line)
  }
  return { jobs, tell, lines, looked, kept }
}

const running = { id: 'a', key: 'the-key', state: 'running', stage: 'publishing', pollAfter: 2 }
const done = { ...running, state: 'done', stage: null, answer: { status: 200, body: { ok: 1 } } }

describe('a screen that waits for a job (story 1257)', () => {
  test('says nothing at first, a line after ten seconds, and answers as the request would', async () => {
    const s = screen([running, running, running, running, running, done])
    const sent: Array<Record<string, string>> = []
    const answer = await s.jobs().wait({
      kind: 'publish',
      place: 'spring',
      send: async (headers: Record<string, string>) => {
        sent.push(headers)
        return running
      },
      tell: s.tell,
    })
    expect(answer).toEqual({ ok: 1 })
    expect(sent).toEqual([{ prefer: 'respond-async', 'crombolo-job': 'the-key' }])
    expect(s.lines).toEqual(['', JOB_WORDS.publish, ''])
    expect(s.kept.size).toBe(0)
  })

  test('an answer at once is passed on, and so is a refusal', async () => {
    const s = screen([])
    const wait = (send: () => Promise<unknown>) =>
      s.jobs().wait({ kind: 'undo', place: 'spring', send, tell: s.tell })
    expect(await wait(async () => ({ changeId: 'b' }))).toEqual({ changeId: 'b' })
    await expect(wait(() => Promise.reject(refused(503, { message: 'Paused' })))).rejects.toThrow(
      'refused',
    )
    expect(s.looked).toEqual([])
  })

  test('a lost connection is told, and asked on through', async () => {
    const s = screen([new TypeError('Load failed'), refused(502), refused(404), done])
    let sent = 0
    const answer = await s.jobs().wait({
      kind: 'undo',
      place: 'spring',
      send: async () => {
        if (++sent === 1) throw refused(504)
        return running
      },
      tell: s.tell,
    })
    expect(answer).toEqual({ ok: 1 })
    expect(sent).toBe(2)
    expect(s.lines).toEqual([JOB_WORDS.lost, JOB_WORDS.undo, ''])
  })

  test('a job no server knows of a minute later is gone', async () => {
    const s = screen(Array.from({ length: 40 }, () => refused(404)))
    const waited = s
      .jobs()
      .wait({ kind: 'undo', place: 'spring', send: async () => running, tell: s.tell })
    await expect(waited).rejects.toThrow('refused')
    expect(s.looked.length).toBeGreaterThan(29)
    expect(s.kept.size).toBe(0)
  })

  test('how it ended is told in the site’s words', async () => {
    const ends = async (job: Job) => {
      const s = screen([job])
      return s
        .jobs()
        .wait({ kind: 'publish', place: 'spring', send: async () => running, tell: s.tell })
        .then(
          (answer: unknown) => answer,
          (error: Error & { status: number; body: unknown }) => [error.status, error.message],
        )
    }
    expect(
      await ends({
        ...running,
        state: 'refused',
        answer: { status: 409, body: { message: 'No' } },
      }),
    ).toEqual([409, 'No'])
    expect(
      await ends({ ...running, state: 'failed', stage: null, problem: { title: 'It stopped.' } }),
    ).toEqual([500, 'It stopped.'])
    expect(await ends({ ...running, state: 'done', stage: null, change: 'c' })).toEqual({
      changeId: 'c',
    })
    expect(await ends({ ...running, state: 'done', stage: null, workspace: 'w' })).toEqual({
      undoWorkspace: { key: 'w' },
    })
  })

  test('come back to, it says that it goes on, and ends as if it was never left', async () => {
    const s = screen([running, running, done])
    s.kept.set(
      'crombolo.change-job:spring',
      JSON.stringify({ kind: 'publish', since: 0, job: { id: 'a', state: 'running' } }),
    )
    expect(s.jobs().holds('spring')).toBe(true)
    expect(s.jobs().returned('summer', s.tell)).toBeUndefined()
    expect(await s.jobs().returned('spring', s.tell)).toEqual({ ok: 1 })
    expect(s.lines[0]).toBe(JOB_WORDS.publish)
    expect(s.jobs().holds('spring')).toBe(false)
  })
})
