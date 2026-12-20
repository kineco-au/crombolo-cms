/**
 * `bun run docker:test:first`: the SQLite suite in docker, the test files changed since
 * `main` first (committed on this branch, changed or new in the tree). A failure among them
 * stops the run before the rest (`CROMBOLO_TEST_FIRST`, scripts/test-parallel.ts).
 */

import { ROOT } from './packages.ts'

const git = (...args: string[]) =>
  Bun.spawnSync(['git', ...args], { cwd: ROOT })
    .stdout.toString()
    .split('\n')
    .filter(Boolean)

export function changedTests(paths: readonly string[]): string[] {
  return [...new Set(paths.filter((p) => /^tests\/[^/]+\.test\.tsx?$/.test(p)))]
}

if (import.meta.main) {
  const base = git('merge-base', 'HEAD', 'main')[0] ?? 'main'
  const first = changedTests([
    ...git('diff', '--name-only', base, '--', 'tests'),
    ...git('ls-files', '--others', '--exclude-standard', '--', 'tests'),
  ])
  console.log(first.length ? `first: ${first.join(' ')}` : 'first: none changed since main')
  const run = Bun.spawn(
    [
      'docker',
      'compose',
      'run',
      '--rm',
      '-e',
      `CROMBOLO_TEST_FIRST=${first.join(',')}`,
      ...(Bun.env.CROMBOLO_TEST_SHARDS
        ? ['-e', `CROMBOLO_TEST_SHARDS=${Bun.env.CROMBOLO_TEST_SHARDS}`]
        : []),
      'cms-test-sqlite',
      ...process.argv.slice(2),
    ],
    { cwd: ROOT, stdio: ['inherit', 'inherit', 'inherit'] },
  )
  process.exit(await run.exited)
}
