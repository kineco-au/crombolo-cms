/**
 * Another server of the site in the folder given, run throughout as a process of its own (story 952).
 * Each line it is sent is answered with what a visitor sees at `/` once it has polled.
 */
import { loadConfig } from '@crombolo/server'
import { createServer } from './harness.ts'

const server = await createServer(loadConfig({ nodeId: 'beside' }, process.argv[2]))
console.log('It serves.')
for await (const _ of console) {
  await server.poll()
  const answer = await server.fetch(new Request('http://localhost/'))
  const html = await answer.text()
  const title = /<main>(.*?)<\/main>/.exec(html)?.[1] ?? html.replaceAll(/\s+/g, ' ')
  console.log(`Shown: ${answer.status} ${title}`)
}
await server.close()
process.exit(0)
