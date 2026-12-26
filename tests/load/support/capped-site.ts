/**
 * A site in a container of its own with a hard memory limit and no swap, driven from outside
 * over HTTP. What it uses is read as it runs, and going over the limit is the kernel's to
 * punish. docs/testing.md, "A site within 512 MB".
 */
import { BackOffice } from '../../integration/support/back-office.ts'

const MB = 1024 * 1024
const PASSWORD = 'a capped site password'

export interface StepMemory {
  step: string
  /** The container's peak, page cache included, in MB. */
  peak: number
  /** The most it held that cannot be given back: not page cache, not reclaimable slab. */
  held: number
  /** The server's own report: resident memory, and what its heap has reserved. */
  resident: number
  heap: number
  /** Each process of the site as the step ended, and what it had resident. */
  processes: Array<{ name: string; mb: number }>
  seconds: number
}

export interface CappedSiteOptions {
  image: string
  memoryMb: number
  env?: Record<string, string>
  /** Docker's restart policy: what starts the site again when it exits. */
  restart?: 'unless-stopped' | 'on-failure'
}

const run = (args: string[]) => {
  const proc = Bun.spawnSync(['docker', ...args], { stdout: 'pipe', stderr: 'pipe' })
  return {
    ok: proc.exitCode === 0,
    out: proc.stdout.toString().trim(),
    err: proc.stderr.toString().trim(),
  }
}

export function docker(...args: string[]): string {
  const { ok, out, err } = run(args)
  if (!ok) throw new Error(`docker ${args.join(' ')}\n${out}${err}`)
  return out
}

/** Whether a container can be started from here. */
export const dockerAnswers = () =>
  Bun.which('docker') !== null && run(['version', '--format', '{{.Server.Version}}']).ok

/** Printed ten times a second by a shell inside the container, whose own memory counts too. */
const SAMPLER = `cd /sys/fs/cgroup
while :; do
  read -r current < memory.current; read -r peak < memory.peak
  anon=0; cache=0; slab=0
  while read -r k v; do case $k in
    inactive_file|active_file) cache=$((cache+v));; slab_reclaimable) slab=$v;;
  esac; done < memory.stat
  while read -r k v; do case $k in oom_kill) kills=$v;; esac; done < memory.events
  echo "$current $peak $((current-cache-slab)) $kills"
  sleep 0.1
done`

const freePort = () => {
  const server = Bun.serve({ port: 0, fetch: () => new Response() })
  const { port } = server
  server.stop(true)
  return port as number
}

async function eachLine(stream: ReadableStream<Uint8Array>, line: (text: string) => void) {
  const decoder = new TextDecoder()
  let rest = ''
  for await (const chunk of stream) {
    const lines = `${rest}${decoder.decode(chunk, { stream: true })}`.split('\n')
    rest = lines.pop() ?? ''
    for (const text of lines) line(text)
  }
}

/**
 * Marks the start that may be pressed. It is in memory, so a container started again is without
 * it, and a process meant for the start before takes nothing there.
 */
const PRESSED = '/dev/shm/crombolo-pressed'

/** Waits for a process that ends with its container, and ends one that does not. */
async function ended(proc: ReturnType<typeof Bun.spawn>) {
  const late = setTimeout(() => proc.kill(), 10_000)
  await proc.exited
  clearTimeout(late)
}

export class CappedSite {
  readonly steps: StepMemory[] = []
  readonly admin: BackOffice
  readonly log: string[] = []
  #id = ''
  #now = { peak: 0, before: 0, current: 0, held: 0, resident: 0, heap: 0 }
  #kills = 0
  /** When the container it follows was started. */
  #startedAt = ''
  /** What it held a moment ago, in bytes. */
  #held = 0
  #ballast: Array<Bun.Subprocess<'pipe', 'ignore', 'ignore'>> = []
  #followers: Array<ReturnType<typeof Bun.spawn>> = []

  private constructor(readonly options: CappedSiteOptions) {
    this.admin = new BackOffice()
  }

  /** The container, made and not started: `start` is a step of its own. */
  static create(options: CappedSiteOptions): CappedSite {
    const site = new CappedSite(options)
    const port = freePort()
    site.admin.origin = `http://localhost:${port}`
    const env = {
      CROMBOLO_APPLICATION_URL: site.admin.origin,
      CROMBOLO_ADMIN_PASSWORD: PASSWORD,
      CROMBOLO_HEAP_INTERVAL_SECONDS: '1',
      ...options.env,
    }
    site.#id = docker(
      'create',
      '--name',
      `crombolo-capped-${port}`,
      '--label',
      'crombolo.capped-site',
      '--memory',
      `${options.memoryMb}m`,
      '--memory-swap',
      `${options.memoryMb}m`,
      '--restart',
      options.restart ?? 'no',
      '--publish',
      `127.0.0.1:${port}:8080`,
      ...Object.entries(env).flatMap(([name, value]) => ['--env', `${name}=${value}`]),
      options.image,
    )
    return site
  }

  /** Starts it, or starts it again after `stop`, and waits until it is healthy. */
  async start() {
    this.#now.before = 0
    docker('start', this.#id)
    this.#startedAt = this.restarts().startedAt
    this.#follow()
    for (let n = 0; n < 1200; n++) {
      if (await this.healthy()) return
      const died = this.#death()
      if (died) throw new Error(died)
      await Bun.sleep(250)
    }
    throw new Error('The site was not healthy after five minutes')
  }

  async stop() {
    docker('stop', '-t', '30', this.#id)
    await Promise.all(this.#followers.splice(0).map((proc) => proc.exited))
  }

  healthy = async () =>
    (await fetch(`${this.admin.origin}/health`).catch(() => undefined))?.status === 200

  signIn = () => this.admin.signIn(PASSWORD)

  exec = (...command: string[]) => docker('exec', this.#id, ...command)

  copyOut = (from: string, to: string) => docker('cp', `${this.#id}:${from}`, to)

  #follow() {
    this.exec('touch', PRESSED)
    const sampler = Bun.spawn(['docker', 'exec', this.#id, 'sh', '-c', SAMPLER], {
      stdout: 'pipe',
      stderr: 'ignore',
    })
    void eachLine(sampler.stdout, (line) => {
      const [current = 0, peak = 0, held = 0, kills = 0] = line.split(' ').map(Number)
      const now = this.#now
      this.#held = held
      now.current = Math.max(now.current, current)
      now.held = Math.max(now.held, held)
      now.peak = Math.max(now.peak, peak)
      this.#kills = kills
    })
    const logs = Bun.spawn(
      ['docker', 'logs', '--follow', '--since', `${Math.floor(Date.now() / 1000) - 1}`, this.#id],
      { stdout: 'pipe', stderr: 'pipe' },
    )
    const read = (line: string) => {
      const report = line.includes('"rssMb"') ? JSON.parse(line) : undefined
      if (report) {
        this.#now.resident = Math.max(this.#now.resident, report.rssMb)
        this.#now.heap = Math.max(this.#now.heap, report.heapMb)
      } else this.log.push(line)
    }
    void eachLine(logs.stdout, read)
    void eachLine(logs.stderr, read)
    this.#followers = [sampler, logs]
  }

  /** What it holds now, in MB. */
  get heldMb(): number {
    return this.#held / MB
  }

  /**
   * Raises what the container holds to `mb` with a process beside the site, whose memory counts
   * as the site's does and which ends with the container, or with `release`. Never one started
   * again since: what it holds is read a moment late, and the kernel would kill it as it starts.
   */
  async press(mb: number) {
    // Its own: one still pressing as the site starts again would find the new start noted.
    const pressed = this.#startedAt
    for (let n = 0; n < 5 && mb - this.heldMb > 4; n++) {
      if (this.restarts().startedAt !== pressed) return
      // Bun's own share, before it takes any more.
      const more = Math.max(1, Math.floor(mb - this.heldMb - 25))
      this.#ballast.push(
        Bun.spawn(
          [
            'docker',
            'exec',
            '--interactive',
            this.#id,
            'bun',
            '--eval',
            `if (!require('node:fs').existsSync('${PRESSED}')) process.exit(); const held = Buffer.alloc(${more} * 1048576, 1); for await (const _ of Bun.stdin.stream()); process.exit(held[0] - 1)`,
          ],
          { stdin: 'pipe', stdout: 'ignore', stderr: 'ignore' },
        ),
      )
      await Bun.sleep(1_500)
    }
  }

  async release() {
    const ballast = this.#ballast.splice(0)
    for (const proc of ballast) proc.stdin.end()
    await Promise.all(ballast.map((proc) => proc.exited))
  }

  /** How often its restart policy has started it again, and when it last started. */
  restarts(): { count: number; startedAt: string } {
    const [count, startedAt = ''] = docker(
      'inspect',
      '--format',
      '{{.RestartCount}} {{.State.StartedAt}}',
      this.#id,
    ).split(' ')
    return { count: Number(count), startedAt }
  }

  /** Waits for its restart policy to start it again, and until it is healthy. */
  async startedAgain(after: string, seconds: number) {
    for (let n = 0; n < seconds * 4; n++) {
      const { startedAt } = this.restarts()
      if (startedAt !== after && (await this.healthy())) {
        await Promise.all([...this.#followers, ...this.#ballast.splice(0)].map(ended))
        this.#startedAt = startedAt
        this.#follow()
        return
      }
      await Bun.sleep(250)
    }
    throw new Error(`It was not started again within ${seconds} seconds`)
  }

  /** What became of it, when it is not running or the kernel killed a process of it. */
  #death(): string | undefined {
    const [running, oom, code] = docker(
      'inspect',
      '--format',
      '{{.State.Running}} {{.State.OOMKilled}} {{.State.ExitCode}}',
      this.#id,
    ).split(' ')
    if (oom === 'true' || this.#kills > 0)
      return `The kernel killed it for going over ${this.options.memoryMb} MB${running === 'true' ? ', a process of it at least' : ''}`
    if (running !== 'true')
      return `The site stopped, with exit code ${code}:\n${this.log.slice(-20).join('\n')}`
    return undefined
  }

  /** The site's processes now, oldest first, and what each has resident, in MB. */
  processes(): Array<{ name: string; mb: number }> {
    const [, ...lines] = docker('top', this.#id, '-eo', 'pid,rss,args').split('\n')
    const found = lines.flatMap((line) => {
      const [, rss, args = ''] = /^\s*\d+\s+(\d+)\s+(.*)$/.exec(line) ?? []
      const name = /crombolo(\.ts)? start/.test(args)
        ? 'start'
        : args.includes('workspace-render-child')
          ? 'workspace'
          : /extensions\/([^/]+)\//.exec(args)?.[1]
      return name ? [{ name, mb: Number(rss) / 1024 }] : []
    })
    // The image's command line hands the site to its own, which supervises the server.
    const started = found.filter((one) => one.name === 'start').reverse()
    for (const [n, name] of ['server', 'supervisor', 'hand-off'].entries())
      if (started[n]) started[n].name = name
    return found
  }

  /** Runs one step and measures it. A step that fails, or that the limit ends, is named. */
  async step(name: string, work: () => Promise<unknown>): Promise<StepMemory> {
    const before = this.#now.peak
    this.#now = { peak: 0, before, current: 0, held: 0, resident: 0, heap: 0 }
    const started = performance.now()
    let failed: unknown
    try {
      await work()
    } catch (error) {
      failed = error
    }
    // The last of what it did, and one more of the server's own reports.
    await Bun.sleep(1_500)
    const died = this.#death()
    if (died) throw new Error(`${name}: ${died}`, { cause: failed })
    if (failed)
      throw new Error(`${name}: ${failed instanceof Error ? failed.message : failed}`, {
        cause: failed,
      })
    const { peak, current, held, resident, heap } = this.#now
    const measured: StepMemory = {
      step: name,
      // The kernel's peak is since the container started: this step's only where it raised it.
      peak: (peak > this.#now.before ? peak : current) / MB,
      held: held / MB,
      resident,
      heap,
      processes: this.processes(),
      seconds: (performance.now() - started) / 1000,
    }
    this.steps.push(measured)
    return measured
  }

  remove() {
    for (const proc of [...this.#followers.splice(0), ...this.#ballast.splice(0)]) proc.kill()
    if (this.#id) run(['rm', '--force', '--volumes', this.#id])
  }
}
