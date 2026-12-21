/**
 * The memory this site may have, and what it holds of it (story 699). A container's own limit and
 * count where there is one, version 2 or 1 of the kernel's control groups; else the limit a
 * setting gives, and the resident memory of the server and the processes it started.
 * docs/operations.md, "When a site is short of memory".
 */
import { readFileSync } from 'node:fs'
import { totalmem } from 'node:os'
import { join } from 'node:path'

const MB = 1024 * 1024
/** The least a workspace's process is given to run in; one takes about 120 MB. */
const PROCESS_MB = 192

export interface ContainerMemory {
  limitMb: number
  /** Bytes held that the kernel cannot take back: all but file cache and reclaimable slab. */
  held(): number
}

const read = (file: string): string | undefined => {
  try {
    return readFileSync(file, 'utf8').trim()
  } catch {
    return undefined
  }
}

const statOf = (text: string) => {
  const stat = new Map(text.split('\n').map((line) => line.split(' ') as [string, string]))
  return (name: string) => Number(stat.get(name) ?? 0)
}

/** The group this process is in, by version: `0::/a` in version 2, `4:memory:/a` in version 1. */
function groupPaths(text: string | undefined): { v2: string; v1: string } {
  const lines = (text ?? '').split('\n').map((line) => line.split(':'))
  const path = (found: string[] | undefined) => found?.slice(2).join(':') ?? '/'
  return {
    v2: path(lines.find(([id, controllers]) => id === '0' && controllers === '')),
    v1: path(lines.find(([, controllers]) => controllers?.split(',').includes('memory'))),
  }
}

/** The container's memory, or undefined where nothing limits it below the machine's. */
export function containerMemory(
  root = '/sys/fs/cgroup',
  group = read('/proc/self/cgroup'),
  machineBytes = totalmem(),
): ContainerMemory | undefined {
  const { v2, v1 } = groupPaths(group)
  // A container sees its own group as the root, whatever the machine calls it.
  for (const dir of new Set([join(root, v2), root])) {
    const limit = Number(read(join(dir, 'memory.max')))
    if (limit > 0 && limit < machineBytes)
      return {
        limitMb: Math.round(limit / MB),
        held() {
          const of = statOf(read(join(dir, 'memory.stat')) ?? '')
          const current = Number(read(join(dir, 'memory.current')) ?? Number.NaN)
          return current - of('inactive_file') - of('active_file') - of('slab_reclaimable')
        },
      }
  }
  for (const dir of new Set([join(root, 'memory', v1), join(root, 'memory')])) {
    const limit = Number(read(join(dir, 'memory.limit_in_bytes')))
    if (limit > 0 && limit < machineBytes)
      return {
        limitMb: Math.round(limit / MB),
        held() {
          const of = statOf(read(join(dir, 'memory.stat')) ?? '')
          const current = Number(read(join(dir, 'memory.usage_in_bytes')) ?? Number.NaN)
          return current - of('total_inactive_file') - of('total_active_file')
        },
      }
  }
  return undefined
}

/** The resident memory of these processes together, in bytes; one that has gone counts nothing. */
export async function residentOf(pids: readonly number[]): Promise<number> {
  if (pids.length === 0) return 0
  let kb = 0
  if (process.platform === 'linux')
    for (const pid of pids)
      kb += Number(/^VmRSS:\s+(\d+)/m.exec(read(`/proc/${pid}/status`) ?? '')?.[1] ?? 0)
  else {
    const ps = Bun.spawn(['ps', '-o', 'rss=', '-p', pids.join(',')], {
      stdout: 'pipe',
      stderr: 'ignore',
    })
    const out = await new Response(ps.stdout).text()
    kb = out.split('\n').reduce((sum, line) => sum + (Number(line) || 0), 0)
  }
  return kb * 1024
}

/**
 * How many workspaces' processes run at once, and how much each may use, where the limit is
 * known: half of it between them, at least 192 MB each. Pure.
 */
export function workspaceProcessShare(limitMb: number | undefined): {
  processes: number
  memoryMb: number
} {
  if (limitMb === undefined) return { processes: 10, memoryMb: 1024 }
  const half = limitMb / 2
  const processes = Math.min(10, Math.max(1, Math.floor(half / PROCESS_MB)))
  return { processes, memoryMb: Math.min(1024, Math.max(PROCESS_MB, Math.floor(half / processes))) }
}
