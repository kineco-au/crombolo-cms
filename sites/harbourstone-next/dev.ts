/**
 * Starts the CMS on port 8080 and the Next.js app in web/ on 3000, and stops both together.
 * Once the CMS answers, it makes the webhook that clears the app's cache: a webhook is each
 * environment's own, so each one makes its own.
 */
const children = [
  Bun.spawn(['bun', 'run', 'dev:cms'], { stdout: 'inherit', stderr: 'inherit' }),
  Bun.spawn(['bun', 'run', 'dev'], { cwd: 'web', stdout: 'inherit', stderr: 'inherit' }),
]
const stop = () => {
  for (const child of children) child.kill()
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)

const EVENTS = ['Publish', 'Unpublish', 'Delete', 'MovedToRecycleBin', 'Moved', 'Sorted']
const WEBHOOK = [
  ...['webhooks', 'new', 'Next.js front end', '--payload', 'crombolo'],
  ...['--description', "Clears the Next.js app's cache for a changed page and its ancestors."],
  ...['--url', 'http://localhost:3000/api/crombolo/revalidate'],
  ...['--header', 'X-Crombolo-Secret=env:CROMBOLO_REVALIDATE_SECRET'],
  ...EVENTS.flatMap((event) => ['--event', `Crombolo.Content${event}`]),
]
const cmsAnswers = () => fetch('http://localhost:8080/').then(Boolean, () => false)
const giveWebhook = async () => {
  for (let tries = 0; tries < 120 && !(await cmsAnswers()); tries++) await Bun.sleep(1000)
  const made = Bun.spawn(['bun', 'x', 'crombolo', ...WEBHOOK], { stdout: 'ignore', stderr: 'pipe' })
  // 6: this copy has it already.
  const code = await made.exited
  if (code !== 0 && code !== 6) process.stderr.write(await new Response(made.stderr).text())
}
void giveWebhook()

await Promise.race(children.map((child) => child.exited))
stop()
