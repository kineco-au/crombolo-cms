/**
 * A command that dies as it undoes an import (story 1064), run as a process of its own:
 * `<config.json> <run> <point> <nth>`. It says so where it never got that far.
 */
import { readFileSync } from 'node:fs'
import { atStopPoints } from '@crombolo/core'
import { connect } from '@crombolo/data'
import { askOfRevert, type CromboloConfig, revertSections } from '@crombolo/server'
import { revertRun } from '@crombolo/transfer'

const [file, run, point, nth] = process.argv.slice(2) as [string, string, string, string]
const config = JSON.parse(readFileSync(file, 'utf8')) as CromboloConfig
const db = await connect({ dialect: config.dialect, file: config.sqliteFile })
let times = 0
atStopPoints((at) => {
  if (at === point && ++times === Number(nth)) process.kill(process.pid, 'SIGKILL')
})
const asked = await askOfRevert(db, config, run)
const done = await revertRun(db, run, { ...asked, nodeId: config.nodeId })
if (!done.runId) throw new Error(done.check.findings.map((f) => f.message).join('\n'))
await revertSections(db, config, run, done.runId)
await db.close()
process.stdout.write('It was not stopped.\n')
process.exit(0)
