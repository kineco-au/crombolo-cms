/** Story 892: the ways a command reaches a site: in its folder, and hosted, with `--profile`. */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { commandBeside } from './command.ts'
import { ADMIN, BACKOFFICE } from './harness.ts'
import { cli, keepSignIn, localSite, sessionFor } from './local-site.ts'
import { type OperationsSite, operationsSite } from './workspace-operations.ts'

export interface Way {
  s: OperationsSite
  /** `also` is added to the command's environment. */
  run(
    args: readonly string[],
    also?: Record<string, string>,
  ): Promise<{ code: number | null; out: string; err: string }>
  /** Main takes changes only from a workspace from here on. */
  workspaceOnly(): void
  close(): Promise<void>
}

export async function folder(files?: Record<string, string>): Promise<Way> {
  const here = localSite('workspace-operations-cli')
  const s = await operationsSite({ folder: here, ...(files ? { files } : {}) })
  await keepSignIn(here, await sessionFor(here, ADMIN.username))
  const env: Record<string, string> = { CROMBOLO_WORKSPACES: 'true' }
  return {
    s,
    run: async (args, also) => cli(here, [...args], { ...env, ...also }),
    workspaceOnly: () => {
      env.CROMBOLO_MAIN_WORKSPACE_ONLY = 'true'
    },
    close: () => s.close(),
  }
}

export async function hosted(files?: Record<string, string>): Promise<Way> {
  const s = await operationsSite({
    ...(files ? { files } : {}),
    config: {
      cliTokens: true,
      remote: {
        enabled: true,
        access: 'content',
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 1024 ** 2,
      },
    } as never,
  })
  const listening = Bun.serve({
    port: 0,
    idleTimeout: 60,
    fetch: (request) => s.h.server.fetch(request),
  })
  const dir = mkdtempSync(join(process.cwd(), 'output', 'workspace-operations-hosted-'))
  const profiles = join(dir, 'profiles')
  writeFileSync(profiles, `[prod]\nurl = "http://localhost:${listening.port}"\n`)
  const made = await s.ok('POST', `${BACKOFFICE}/crombolo/api/cli-tokens`, { name: 'tries' })
  const { token } = (await made.json()) as { token: string }
  return {
    s,
    run: (args, also) =>
      commandBeside([...args, '--profile', 'prod'], {
        cwd: dir,
        env: {
          ...(process.env as Record<string, string>),
          CROMBOLO_PROFILES_FILE: profiles,
          CROMBOLO_TOKEN: token,
          ...also,
        },
      }),
    workspaceOnly: () => {
      s.h.server.config.mainWorkspaceOnly = true
    },
    async close() {
      await listening.stop(true)
      await s.close()
      rmSync(dir, { recursive: true, force: true })
    },
  }
}

export const WAYS = [
  ['in a site’s folder', folder],
  ['on a hosted site, with --profile', hosted],
] as const
