/**
 * Logging, through LogTape, into the files Umbraco's log viewer reads: Serilog's
 * compact JSON (CLEF), one event per line, one file per machine per UTC day in
 * the site's `logs/` — `CromboloTraceLog.<machine>.<yyyyMMdd>.json`, after
 * Umbraco's `UmbracoTraceLog.<machine>.<yyyyMMdd>.json`. A message is a
 * template (`'Published {name}'`) with its properties, as Serilog's are; an
 * `error` property carries the exception. The console prints them for a
 * person, or as the same CLEF lines for a log collector (story 469).
 */
import { appendFileSync, mkdirSync } from 'node:fs'
import { hostname } from 'node:os'
import { join } from 'node:path'
import type { ReportLine } from '@crombolo/common'
import { linesHere, recordLine, unheard } from '@crombolo/render'
import {
  configureSync,
  getConsoleSink,
  getLogger,
  type Logger,
  type LogLevel,
  type LogRecord,
  type Sink,
} from '@logtape/logtape'
import { activeTraceIds, telemetryLogSink } from './telemetry.ts'

/** Serilog's level names, which the log viewer filters and counts by. */
export const SERILOG_LEVELS: Record<LogLevel, string> = {
  trace: 'Verbose',
  debug: 'Debug',
  info: 'Information',
  warning: 'Warning',
  error: 'Error',
  fatal: 'Fatal',
}

export const LOG_FILE_PREFIX = 'CromboloTraceLog'

/** Today's file for this machine: the day is UTC, as the timestamps are. */
export function logFileName(date: Date, machine = hostname()): string {
  const day = date.toISOString().slice(0, 10).replaceAll('-', '')
  return `${LOG_FILE_PREFIX}.${machine.replace(/[^A-Za-z0-9_-]/g, '_')}.${day}.json`
}

const renderValue = (value: unknown): unknown => {
  if (value instanceof Error) return value.message
  if (value instanceof Date) return value.toISOString()
  return value
}

const MAX_EXCEPTION_DEPTH = 10

const indent = (text: string): string => text.replaceAll('\n', '\n  ')

/**
 * An exception as `@x` holds it: its stack, then each error an AggregateError
 * holds and its cause, nested, since a stack names neither.
 */
export function renderException(error: unknown): string {
  const seen = new Set<unknown>()
  const render = (value: unknown, depth: number): string => {
    if (!(value instanceof Error)) return String(value)
    if (seen.has(value)) return '(the same error again)'
    if (depth > MAX_EXCEPTION_DEPTH) return '(more causes)'
    seen.add(value)
    let text = value.stack ?? `${value.name}: ${value.message}`
    if (value instanceof AggregateError)
      value.errors.forEach((inner, i) => {
        text += `\n[${i}] ${indent(render(inner, depth + 1))}`
      })
    if (value.cause !== undefined) text += `\nCaused by: ${render(value.cause, depth + 1)}`
    return text
  }
  return render(error, 0)
}

/** One CLEF event: `@t`, `@mt`, `@l` (left out for Information, as Serilog does), `@x`, then properties. */
export function toClef(record: LogRecord): Record<string, unknown> {
  const { error, ...properties } = record.properties
  const event: Record<string, unknown> = {
    '@t': new Date(record.timestamp).toISOString(),
    '@mt': typeof record.rawMessage === 'string' ? record.rawMessage : record.rawMessage.join('{}'),
  }
  if (record.level !== 'info') event['@l'] = SERILOG_LEVELS[record.level]
  if (error !== undefined) event['@x'] = renderException(error)
  for (const [name, value] of Object.entries(properties)) event[name] = renderValue(value)
  event.SourceContext = record.category.join('.')
  // Story 262: the trace it was written under, to find it beside its spans.
  Object.assign(event, activeTraceIds())
  event.MachineName = hostname()
  event.ProcessId = process.pid
  return event
}

/** Appends each event to the day's file; written synchronously, so nothing is lost on a crash. */
export function getClefFileSink(dir: string): Sink {
  let made = false
  return (record) => {
    if (!made) {
      mkdirSync(dir, { recursive: true })
      made = true
    }
    appendFileSync(
      join(dir, logFileName(new Date(record.timestamp))),
      `${JSON.stringify(toClef(record))}\n`,
    )
  }
}

/**
 * The console for a log collector: each event one CLEF line on stdout, as the
 * files hold it. JSON escapes every newline, so a stack never splits a record.
 */
export function getClefConsoleSink(
  write: (line: string) => void = (line) => process.stdout.write(line),
): Sink {
  return (record) => write(`${JSON.stringify(toClef(record))}\n`)
}

const LINE_LEVELS: Record<LogLevel, ReportLine['level']> = {
  trace: 'info',
  debug: 'info',
  info: 'info',
  warning: 'warning',
  error: 'error',
  fatal: 'error',
}

/** Copies each event to the page or post being looked into that it is of, where it is of one (story 803). */
const linesSink: Sink = ({ level, message, properties: { error }, rawMessage }) => {
  if (!linesHere()) return
  const words = message.map((part) =>
    typeof part === 'string' ? part : String(renderValue(part) ?? ''),
  )
  // An error its message does not name is what the log has as `@x`.
  const named = typeof rawMessage === 'string' && rawMessage.includes('{error}')
  if (error !== undefined && !named) words.push(`\n${renderException(error)}`)
  recordLine('crombolo', LINE_LEVELS[level], words.join(''))
}

/** What a workspace's process logs, which writes no log of its own: only to what is looked into. */
export function configureLinesAlone(level: LogLevel): void {
  configureSync({
    reset: true,
    sinks: { lines: linesSink },
    loggers: [
      { category: ['crombolo'], lowestLevel: level, sinks: ['lines'] },
      { category: ['logtape', 'meta'], sinks: [] },
    ],
  })
}

export type ConsoleFormat = 'text' | 'json'

export interface LoggingOptions {
  logsDir: string
  /** The least severe level written, for the files and the console alike. */
  level: LogLevel
  /** Whether events are also printed; tests turn it off. */
  console: boolean
  /** `text` for a person, the default; `json` for a log collector. */
  consoleFormat?: ConsoleFormat
  /** Everything on stderr: a command's stdout is its answer alone (story 763). */
  consoleOnStderr?: boolean
}

const ON_STDERR: Record<LogLevel, 'error'> = {
  trace: 'error',
  debug: 'error',
  info: 'error',
  warning: 'error',
  error: 'error',
  fatal: 'error',
}

function consoleSink(options: LoggingOptions): Sink {
  if (options.consoleFormat === 'json')
    return getClefConsoleSink(
      options.consoleOnStderr ? (line) => process.stderr.write(line) : undefined,
    )
  const print = getConsoleSink(options.consoleOnStderr ? { levelMap: ON_STDERR } : {})
  return (record) => unheard(() => print(record))
}

/**
 * Points every `crombolo` logger at the site's files (and the console). LogTape
 * holds one configuration per process, so the most recently started server's
 * wins.
 */
export function configureLogging(options: LoggingOptions): void {
  const json = options.consoleFormat === 'json'
  configureSync({
    reset: true,
    sinks: {
      file: getClefFileSink(options.logsDir),
      console: consoleSink(options),
      // Story 262: sends nothing until telemetry has started with a collector to send to.
      telemetry: telemetryLogSink(),
      lines: linesSink,
    },
    loggers: [
      {
        category: ['crombolo'],
        lowestLevel: options.level,
        sinks: options.console
          ? ['file', 'console', 'telemetry', 'lines']
          : ['file', 'telemetry', 'lines'],
      },
      // The development 501 log prints its own line as text; as JSON, its events are that line
      {
        category: ['crombolo', 'not-implemented'],
        sinks: json && options.console ? ['file', 'console'] : ['file'],
        parentSinks: 'override',
      },
      // The request trace is thousands of lines per backoffice boot: the console
      // only, so the log viewer's files stay readable
      {
        category: ['crombolo', 'http'],
        sinks: options.console ? ['console'] : [],
        parentSinks: 'override',
      },
      { category: ['logtape', 'meta'], lowestLevel: 'warning', sinks: ['console'] },
    ],
  })
}

/** A logger for one part of the server; its category becomes the event's `SourceContext`. */
export function logger(...category: string[]): Logger {
  return getLogger(['crombolo', ...category])
}
