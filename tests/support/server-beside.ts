/**
 * Another server of the site in the folder given, run throughout as a process of its own (story 952).
 * Each line it is sent is what a visitor should see at `/`, answered with what they do see: at once
 * where it is that, or after the minute a server has to serve a database put back under it.
 */
import { loadConfig } from '@crombolo/server'
import { createServer } from './harness.ts'

const WITHIN_MS = 60_000

const server = await createServer(loadConfig({ nodeId: 'beside' }, process.argv[2]))

async function shows(): Promise<string> {
  try {
    await server.poll()
    const answer = await server.fetch(new Request('http://localhost/'))
    const html = await answer.text()
    const title = /<main>(.*?)<\/main>/.exec(html)?.[1] ?? html.replaceAll(/\s+/g, ' ')
    return `${answer.status} ${title}`
  } catch (error) {
    return String(error)
  }
}

console.log('It serves.')
for await (const wanted of console) {
  const until = Date.now() + WITHIN_MS
  let seen = await shows()
  while (seen !== wanted && Date.now() < until) {
    await Bun.sleep(500)
    seen = await shows()
  }
  console.log(`Shown: ${seen}`)
}
await server.close()
process.exit(0)
