/**
 * `bun run test:sequences`: sequences of operations chosen by a seed (story 938), for ten minutes
 * from a new seed, in as many processes as `bun run test` uses. What fails is printed cut down to
 * its fewest steps, with its seed.
 *
 *   bun run test:sequences --seed <n>       runs that seed again, and no other
 *   bun run test:sequences --minutes <n>    for so long
 *
 * `CROMBOLO_SEQUENCES_SEED` gives the seed to begin from: each night the run's own number, so
 * that a job run again tries the same ones. `CROMBOLO_SEQUENCES=seeds` says which seeds failed and
 * not what they did.
 */
import { availableParallelism } from 'node:os'
import { shardCount } from './test-parallel.ts'

const FILE = './tests/sequences/operations.sequences.ts'
/** Story 952: a server killed at a moment chosen by the seed (`bun run test:stops`). */
const STOPS = './tests/sequences/stops.sequences.ts'
const USAGE = 'usage: bun run test:sequences (or test:stops) [--seed <n>] [--minutes <n>]'

export interface Asked {
  /** One seed to run again. */
  seed?: number
  minutes: number
}

export function asked(args: readonly string[]): Asked {
  const out: Asked = { minutes: 10 }
  for (let n = 0; n < args.length; n += 2) {
    const value = Number(args[n + 1])
    if (args[n] === '--seed' && Number.isInteger(value) && value >= 0) out.seed = value
    else if (args[n] === '--minutes' && value > 0) out.minutes = value
    else throw new Error(USAGE)
  }
  return out
}

/** What each process is given: every so many seeds, so that no two try the same. */
export function processes(
  { seed, minutes }: Asked,
  first: number,
  count: number,
): Array<Record<string, string>> {
  if (seed !== undefined)
    return [
      {
        CROMBOLO_SEQUENCES_SEED: `${seed}`,
        CROMBOLO_SEQUENCES_COUNT: '1',
        CROMBOLO_SEQUENCES: Bun.env.CROMBOLO_SEQUENCES === 'seeds' ? 'seeds' : 'say',
      },
    ]
  return Array.from({ length: count }, (_, n) => ({
    CROMBOLO_SEQUENCES_SEED: `${first + n}`,
    CROMBOLO_SEQUENCES_STEP: `${count}`,
    CROMBOLO_SEQUENCES_SECONDS: `${Math.round(minutes * 60)}`,
  }))
}

async function main(args: readonly string[]): Promise<number> {
  const stops = args.includes('--stops')
  let what: Asked
  try {
    what = asked(args.filter((arg) => arg !== '--stops'))
  } catch (error) {
    console.error((error as Error).message)
    return 2
  }
  const given = Number(Bun.env.CROMBOLO_SEQUENCES_SEED)
  const first =
    Number.isInteger(given) && given > 0 ? given : Math.floor(Math.random() * 1_000_000_000)
  const runs = processes(what, first, shardCount(Bun.env, availableParallelism()))
  if (what.seed === undefined)
    console.log(
      `${what.minutes} minutes of ${stops ? 'stops' : 'sequences'} from seed ${first}, ${runs.length} processes`,
    )
  const codes = await Promise.all(
    runs.map(
      (env) =>
        Bun.spawn(['bun', 'test', stops ? STOPS : FILE, '--timeout', '5400000'], {
          env: { ...Bun.env, ...env },
          stdio: ['inherit', 'inherit', 'inherit'],
        }).exited,
    ),
  )
  return codes.every((code) => code === 0) ? 0 : 1
}

if (import.meta.main) process.exit(await main(process.argv.slice(2)))
