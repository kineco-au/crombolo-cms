/**
 * Why a command is refused, wherever it runs: thrown by the code a site's folder and the
 * remote protocol share, and answered by a hosted site as a problem the command line reads
 * back as the same refusal.
 */
import { problemResponse } from '@crombolo/core'

/** `covered` is a refusal in Main of what a workspace would take. */
export type RefusalKind = 'usage' | 'not_found' | 'refused' | 'covered'

export class CommandRefusal extends Error {
  constructor(
    readonly kind: RefusalKind,
    message: string,
    readonly hint?: string,
  ) {
    super(message)
    this.name = 'CommandRefusal'
  }
}

const ANSWERS: Record<RefusalKind, { status: number; code: string }> = {
  usage: { status: 400, code: 'usage' },
  not_found: { status: 404, code: 'not-found' },
  refused: { status: 409, code: 'refused' },
  covered: { status: 409, code: 'covered' },
}

/** A refusal as a problem. */
export const refusalResponse = ({ kind, message, hint }: CommandRefusal): Response =>
  problemResponse({
    type: 'Error',
    title: message,
    ...ANSWERS[kind],
    ...(hint ? { hint } : {}),
  })

/** The refusal a problem says, or undefined where it is another kind of problem. Pure. */
export function refusalIn(problem: unknown): CommandRefusal | undefined {
  const { code, title, hint } = (problem ?? {}) as Record<string, unknown>
  const kind = (Object.keys(ANSWERS) as RefusalKind[]).find((k) => ANSWERS[k].code === code)
  return kind && typeof title === 'string'
    ? new CommandRefusal(kind, title, typeof hint === 'string' ? hint : undefined)
    : undefined
}
