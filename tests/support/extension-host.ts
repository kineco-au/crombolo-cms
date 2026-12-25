/** A site's host for tests (story 824): it does what it is told and keeps what it was asked. */
import type {
  ExtensionHost,
  HostAnswer,
  HostInstall,
  HostJob,
  HostRemoval,
  HostStatus,
  HostStatusRequest,
  HostUpgrade,
} from '@crombolo/crombolo/host'

export type Asked =
  | ({ what: 'install' } & HostInstall)
  | ({ what: 'upgrade' } & HostUpgrade)
  | ({ what: 'remove' } & HostRemoval)
  | ({ what: 'status' } & HostStatusRequest)
  | ({ what: 'restart'; version: string } & HostJob)

export interface FakeHost extends ExtensionHost {
  asked: Asked[]
  /** What was asked but how it stands. */
  told(): string[]
  /** What it answers from now on; a function may throw or never answer. */
  answers: () => HostAnswer | Promise<HostAnswer>
  stands: (request: HostStatusRequest) => HostStatus | Promise<HostStatus>
  /** What it does when it accepts, such as putting files in place. */
  does?: (request: Asked) => void | Promise<void>
}

export function fakeHost(noAnswerMinutes?: number): FakeHost {
  const asked: Asked[] = []
  const take = async (request: Asked) => {
    asked.push(request)
    const answer = await host.answers()
    if (!answer.ok) return answer
    try {
      await host.does?.(request)
      return answer
    } catch (error) {
      return { ok: false as const, reasons: [String(error)] }
    }
  }
  const host: FakeHost = {
    asked,
    told: () => asked.map(({ what }) => what).filter((what) => what !== 'status'),
    answers: () => ({ ok: true }),
    stands: () => ({ state: 'done' }),
    install: (request) => take({ what: 'install', ...request }),
    upgrade: (request) => take({ what: 'upgrade', ...request }),
    remove: (request) => take({ what: 'remove', ...request }),
    restart: (request) => take({ what: 'restart', ...request }),
    async status(request) {
      asked.push({ what: 'status', ...request })
      return host.stands(request)
    },
    ...(noAnswerMinutes ? { noAnswerMinutes } : {}),
  }
  return host
}
