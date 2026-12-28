/** The release publishes only a commit CI passed as a release commit (release.yml's `verified`). */
import { describe, expect, test } from 'bun:test'
import {
  BESIDE_JOBS,
  type CiJob,
  type CiRun,
  ciProblem,
  SEQUENCE_JOBS,
} from '../scripts/release-verify-ci.ts'

const run = (over: Partial<CiRun> = {}): CiRun => ({
  id: 1,
  status: 'completed',
  conclusion: 'success',
  run_number: 10,
  html_url: 'https://ci/10',
  ...over,
})
const BESIDE: CiJob[] = BESIDE_JOBS.map((name) => ({ name, conclusion: 'success' }))
const LOAD: CiJob[] = [
  { name: 'load (sqlite)', conclusion: 'success' },
  { name: 'load (postgres 1/3)', conclusion: 'success' },
]
const BROWSER: CiJob = { name: 'browser suite', conclusion: 'success' }
const SEQUENCES: CiJob[] = SEQUENCE_JOBS.map((name) => ({ name, conclusion: 'success' }))
const RELEASE = 'Bump version->v1.2.3 --release'

describe('a tagged commit', () => {
  test('passes when CI passed with the browser suite, the load tests and the sequences', () => {
    expect(ciProblem([run()], [...BESIDE, BROWSER, ...LOAD, ...SEQUENCES], RELEASE)).toBeUndefined()
  })

  test('is refused where CI never ran, still runs, or did not pass', () => {
    expect(ciProblem([], [], RELEASE)).toContain('never ran on main')
    expect(ciProblem([run({ status: 'in_progress', conclusion: null })], [], RELEASE)).toContain(
      'still running',
    )
    expect(ciProblem([run({ conclusion: 'failure' })], [BROWSER, ...LOAD], RELEASE)).toContain(
      'did not pass',
    )
  })

  test('is judged by its latest run, so a rerun that passed lets it through', () => {
    const runs = [run({ run_number: 9, conclusion: 'failure' }), run({ run_number: 11 })]
    expect(ciProblem(runs, [...BESIDE, BROWSER, ...LOAD, ...SEQUENCES], RELEASE)).toBeUndefined()
    const failedLast = [run({ run_number: 12, conclusion: 'failure' }), run({ run_number: 11 })]
    expect(ciProblem(failedLast, [BROWSER, ...LOAD], RELEASE)).toContain('did not pass')
  })

  test('is refused where its run had no browser suite or no load tests, as one without --release', () => {
    expect(ciProblem([run()], [...BESIDE, ...LOAD], RELEASE)).toContain('without the browser suite')
    expect(
      ciProblem([run()], [...BESIDE, { ...BROWSER, conclusion: 'skipped' }, ...LOAD], RELEASE),
    ).toContain('without the browser suite')
    expect(ciProblem([run()], [...BESIDE, BROWSER], 'A fix --browser-tests')).toContain(
      'without the load tests',
    )
    expect(
      ciProblem(
        [run()],
        [...BESIDE, BROWSER, { name: 'load (sqlite)', conclusion: 'skipped' }],
        RELEASE,
      ),
    ).toContain('without the load tests')
  })

  test('may go without the load tests where it says --skip-load-tests', () => {
    expect(
      ciProblem([run()], [...BESIDE, BROWSER, ...SEQUENCES], `${RELEASE} --skip-load-tests`),
    ).toBeUndefined()
  })

  test('may go without the browser suite where it says --skip-browser-tests', () => {
    expect(
      ciProblem(
        [run()],
        [...BESIDE, ...SEQUENCES],
        `${RELEASE} --skip-browser-tests --skip-load-tests`,
      ),
    ).toBeUndefined()
    expect(ciProblem([run()], BESIDE, `${RELEASE} --skip-browser-tests`)).toContain(
      'without the load tests',
    )
    expect(ciProblem([run()], BESIDE, RELEASE)).toContain('without the browser suite')
  })

  test('is refused without the sequences of operations on both databases, unless it says --skip-sequences', () => {
    const rest = [...BESIDE, BROWSER, ...LOAD]
    const skipped = SEQUENCE_JOBS.map((name) => ({ name, conclusion: 'skipped' }))
    for (const jobs of [rest, [...rest, ...SEQUENCES.slice(0, 1)], [...rest, ...skipped]])
      expect(ciProblem([run()], jobs, RELEASE)).toContain('without the sequences of operations')
    expect(ciProblem([run()], [...BESIDE, BROWSER], `${RELEASE} --skip-load-tests`)).toContain(
      'without the sequences of operations',
    )
    expect(ciProblem([run()], rest, `${RELEASE} --skip-sequences`)).toBeUndefined()
    expect(ciProblem([run()], [...BESIDE, BROWSER], `${RELEASE} --skip-sequences`)).toContain(
      'without the load tests',
    )
  })

  test('is refused where it was not tried beside the releases before it, whatever its message skips', () => {
    const message = `${RELEASE} --skip-browser-tests --skip-load-tests --skip-sequences`
    for (const jobs of [
      [],
      BESIDE.slice(0, 1),
      [BESIDE[0] as CiJob, { name: 'beside (previous-minor)', conclusion: 'skipped' }],
    ])
      expect(ciProblem([run()], [...jobs, BROWSER, ...LOAD], message)).toContain(
        'without trying this release beside',
      )
  })
})
