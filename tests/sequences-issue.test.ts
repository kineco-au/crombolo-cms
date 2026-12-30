/** The nightly random operations and the issue they keep (story 1033). */
import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { processes } from '../scripts/operation-sequences.ts'
import { ROOT } from '../scripts/packages.ts'
import {
  type Issue,
  type Night,
  next,
  ours,
  seedsIn,
  seedsOf,
  TITLE,
  worthRunning,
} from '../scripts/sequences-issue.ts'

const NONE = { sqlite: [], postgres: [] }
const ran = (over: Partial<Night> = {}): Night => ({
  result: 'failure',
  sha: 'abc123',
  url: 'https://ci/1',
  seeds: { sqlite: ['sequences 604', 'stops 12'], postgres: ['sequences 9'] },
  ...over,
})
const issue = (body: string, over: Partial<Issue> = {}): Issue => ({
  number: 5,
  title: TITLE,
  body,
  user: { login: 'github-actions[bot]' },
  ...over,
})
const opened = () => {
  const act = next(undefined, ran())
  if (act.do !== 'open') throw new Error(act.do)
  return act.body
}

describe('the issue of the nightly random operations', () => {
  test('is opened with the commit and a command for each seed, on its database', () => {
    const body = opened()
    expect(body).toContain('abc123')
    expect(body).toContain('cms-test-sqlite bun run test:sequences --seed 604')
    expect(body).toContain('cms-test-sqlite bun run test:stops --seed 12')
    expect(body).toContain('cms-test bun run test:sequences --seed 9')
    expect(seedsOf(body)).toEqual(ran().seeds)
  })

  test('has added to it what another night finds, and each seed once', () => {
    const again = next(
      issue(opened()),
      ran({ sha: 'def', seeds: { sqlite: ['sequences 604'], postgres: ['sequences 10'] } }),
    )
    if (again.do !== 'add') throw new Error(again.do)
    expect(seedsOf(again.body)).toEqual({
      sqlite: ['sequences 604', 'stops 12'],
      postgres: ['sequences 9', 'sequences 10'],
    })
    expect(again.comment).not.toContain('--seed 604')
    const same = next(issue(opened()), ran())
    expect(same).toMatchObject({ do: 'add', body: opened() })
  })

  test('is closed by a night that passes, and left by one that was stopped', () => {
    expect(next(issue(opened()), ran({ result: 'success', seeds: NONE })).do).toBe('close')
    expect(next(undefined, ran({ result: 'success', seeds: NONE })).do).toBe('nothing')
    for (const result of ['cancelled', 'skipped', ''])
      expect(next(issue(opened()), ran({ result })).do).toBe('nothing')
  })

  test('says so where a night failed without naming a seed', () => {
    const act = next(undefined, ran({ seeds: NONE }))
    expect(act).toMatchObject({ do: 'open' })
    expect((act as { body: string }).body).toContain('without naming a seed')
  })

  test('is the one these runs opened, and no other of its title', () => {
    const other = issue('', { number: 6, user: { login: 'someone' } })
    expect(ours([other])).toBeUndefined()
    expect(ours([other, issue('')])?.number).toBe(5)
    expect(ours([issue('', { title: 'Another' })])).toBeUndefined()
  })

  test('takes nothing but seeds from what a run found or an issue says', () => {
    expect(seedsIn({ sqlite: 'sequences 1,stops 2,sequences 1,$(id) 3' })).toEqual({
      sqlite: ['sequences 1', 'stops 2'],
      postgres: [],
    })
    expect(seedsOf('docker compose run --rm cms-test bun run test:stops --seed 4; echo x')).toEqual(
      {
        sqlite: [],
        postgres: ['stops 4'],
      },
    )
  })
})

describe('the nightly run', () => {
  test('is made only where main has changed since one passed, or when asked for', () => {
    expect(worthRunning('schedule', 'a', 'a')).toBe(false)
    expect(worthRunning('schedule', 'b', 'a')).toBe(true)
    expect(worthRunning('schedule', 'a', undefined)).toBe(true)
    expect(worthRunning('workflow_dispatch', 'a', 'a')).toBe(true)
  })

  test('is scheduled, an hour on each database from its own number, and says seeds alone', () => {
    const { on, jobs } = Bun.YAML.parse(
      readFileSync(join(ROOT, '.github/workflows/sequences.yml'), 'utf8'),
    ) as {
      on: { schedule: Array<{ cron: string }>; push?: unknown }
      jobs: {
        sequences: {
          strategy: { matrix: { dialect: string[] } }
          env: Record<string, string>
          steps: Array<{ run?: string }>
        }
      }
    }
    expect(on.schedule).toHaveLength(1)
    expect(on.push).toBeUndefined()
    const { strategy, env, steps } = jobs.sequences
    expect(strategy.matrix.dialect).toEqual(['sqlite', 'postgres'])
    expect(env.CROMBOLO_SEQUENCES).toBe('seeds')
    expect(env.CROMBOLO_SEQUENCES_SEED).toBe(`\${{ github.run_id }}`)
    const runs = steps.map(({ run }) => run)
    expect(runs).toContain('bun run test:sequences --minutes 60')
    expect(runs).toContain('bun run test:stops --minutes 10')
  })

  test('keeps to seeds alone when it runs one again', () => {
    const was = Bun.env.CROMBOLO_SEQUENCES
    try {
      Bun.env.CROMBOLO_SEQUENCES = 'seeds'
      expect(processes({ minutes: 10, seed: 7 }, 1, 1)[0]?.CROMBOLO_SEQUENCES).toBe('seeds')
    } finally {
      if (was === undefined) delete Bun.env.CROMBOLO_SEQUENCES
      else Bun.env.CROMBOLO_SEQUENCES = was
    }
  })
})
