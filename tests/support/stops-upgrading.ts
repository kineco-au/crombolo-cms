/**
 * An upgrade of the database killed at a named point: `<dialect> <sqlite file> <point> <nth>`. With
 * `waits` after them it says that it is there, and stays there to be killed.
 */
import { atStopPoints } from '@crombolo/core'
import { connect, cromboloPlan, type DialectName, migrate } from '@crombolo/data'

const [dialect, file, point, nth, waits] = process.argv.slice(2) as string[]
let times = 0
atStopPoints((at) => {
  if (at !== point || ++times !== Number(nth)) return
  if (!waits) process.kill(process.pid, 'SIGKILL')
  console.log('It is there.')
  return new Promise<void>((resolve) => setTimeout(resolve, 600_000))
})
const db = await connect({ dialect: dialect as DialectName, file: file as string })
const { applied } = await migrate(db, cromboloPlan)
await db.close()
console.log(`It was not stopped: ${applied.length} steps.`)
