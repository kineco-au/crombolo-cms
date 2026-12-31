/**
 * A server that dies at a named point (story 952), run as a process of its own: `<what.json>`, a
 * `WhatStops`. It says so where it never got that far.
 */
import { readFileSync } from 'node:fs'
import { atStopPoints } from '@crombolo/core'
import { JobRepository } from '@crombolo/data'
import { installBundleContent } from '@crombolo/server'
import { signedInServer, V1 } from './harness.ts'
import type { WhatStops } from './stops.ts'

const what = JSON.parse(readFileSync(process.argv[2] as string, 'utf8')) as WhatStops
const h = await signedInServer({
  // Each request is killed part of the way through its change to Main.
  eachPublished: true,
  keepDatabase: true,
  config: what.config,
})
let times = 0
atStopPoints((at) => {
  if (at === what.point && ++times === what.nth) process.kill(process.pid, 'SIGKILL')
})
if (what.upload) {
  const form = new FormData()
  form.set('Id', what.upload.id)
  form.set('File', new File([what.upload.text], what.upload.name))
  await h.call(`${V1}/temporary-file`, { method: 'POST', body: form })
}
console.log('It begins.')
const said: string[] = []
for (const { method, path, body, workspace } of what.requests ?? []) {
  const answer = await h.call(path, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(workspace ? { 'crombolo-workspace': workspace } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  said.push(`${method} ${path}: ${answer.status} ${await answer.text()}`)
}
if (what.job) {
  await new JobRepository(h.server.db).enqueue({
    owner: 'crombolo:core',
    name: what.job.name,
    payload: JSON.stringify(what.job.payload),
    maxAttempts: 5,
    queuedBy: null,
  })
  await h.server.backgroundJobs.runDue()
}
if (what.install) {
  const done = await installBundleContent(h.server.db, h.server.config, what.install)
  said.push(...done.problems)
}
console.log(`It was not stopped.\n${said.join('\n')}`)
process.exit(0)
