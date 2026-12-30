/** `crombolo` killed at a named point, in a process of its own: `<point> <nth> <what crombolo is given…>`. */
import { atStopPoints } from '@crombolo/core'
import { main } from '../../packages/cli/src/main.ts'

const [point, nth, ...args] = process.argv.slice(2)
let times = 0
atStopPoints((at) => {
  if (at === point && ++times === Number(nth)) process.kill(process.pid, 'SIGKILL')
})
process.argv.splice(2, process.argv.length, ...args)
await main(args)
