/** Story 818: a process asked to end is waited for, and killed if it does not. */
import { expect, test } from 'bun:test'
import { processEndings } from '../packages/server/src/process-endings.ts'

/** A process that says when it is up, and ignores being asked to end where it is stubborn. */
async function started(stubborn = false) {
  const proc = Bun.spawn(
    [
      process.execPath,
      '-e',
      `${stubborn ? "process.on('SIGTERM', () => {});" : ''} setInterval(() => {}, 1000); console.log('up')`,
    ],
    { stdin: 'ignore', stdout: 'pipe', stderr: 'ignore' },
  )
  await proc.stdout.getReader().read()
  return proc
}

test('one that ends when asked is waited for, and not killed', async () => {
  const endings = processEndings(10_000)
  const proc = await started()
  endings.end(proc)
  await endings.gone()
  expect(proc.signalCode).toBe('SIGTERM')
})

test('those that ignore it are killed at their time, waited for together', async () => {
  const endings = processEndings(500)
  const procs = await Promise.all([started(true), started(true), started(true)])
  const asked = Date.now()
  for (const proc of procs) endings.end(proc)
  await endings.gone()
  expect(Date.now() - asked).toBeGreaterThanOrEqual(490)
  expect(Date.now() - asked).toBeLessThan(1_400)
  expect(procs.map((proc) => proc.signalCode)).toEqual(['SIGKILL', 'SIGKILL', 'SIGKILL'])
})

test('with none, one gone already, or asked twice, there is nothing to wait for', async () => {
  const endings = processEndings(10_000)
  await endings.gone()
  const proc = await started()
  endings.end(proc)
  endings.end(proc)
  await endings.gone()
  endings.end(proc)
  await endings.gone()
  expect(proc.signalCode).toBe('SIGTERM')
})
