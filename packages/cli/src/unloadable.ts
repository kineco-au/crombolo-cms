/** What is said of a command whose file can't be read or parsed (story 1317). */
import { CliError } from './errors.ts'

/** What Bun throws for such a file; its `name` can't be set, which oclif does to an error it tells of. */
export interface Unread {
  name: 'BuildMessage'
  message: string
  position?: { file?: string; line?: number } | null
}

/** The first of these in an error, which has several of them where a file has several faults. Pure. */
export function unreadIn(error: unknown): Unread | undefined {
  const all = error instanceof AggregateError ? error.errors : [error]
  return all.find((each) => (each as Partial<Unread> | undefined)?.name === 'BuildMessage')
}

/** The error to end with for it. Pure. */
export function unloadable({ message, position }: Unread): CliError {
  const { file, line } = position ?? {}
  const at = file ? `${file}${line ? `, line ${line}` : ''}: ` : ''
  return new CliError('internal', `A command can’t be loaded. ${at}${message}`)
}
