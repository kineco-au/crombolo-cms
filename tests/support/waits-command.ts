/** `crombolo` that stops at a named point until it is sent a line: `<point> <nth> <what crombolo is given…>`. */
import { atStopPoints } from '@crombolo/core'
import { main } from '../../packages/cli/src/main.ts'

const [point, nth, ...args] = process.argv.slice(2)
let times = 0
atStopPoints(async (at) => {
  if (at !== point || ++times !== Number(nth)) return
  console.log('It waits.')
  const reader = Bun.stdin.stream().getReader()
  await reader.read()
  await reader.cancel()
})
process.argv.splice(2, process.argv.length, ...args)
await main(args)
