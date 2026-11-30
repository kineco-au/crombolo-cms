# 469 — Structured log lines on the console

**Epic:** E — Cross-cutting · **Priority:** should · **Size:** S
**Depends on:** —

## Story

As a host that runs the CMS in containers and collects what it writes to the console, I want
the console to carry the same structured lines the log files do, one line per event with its
exception and stack, so that a log collector can read an error as one record rather than as
prose spread over many lines.

## Context

The logger writes two things. The site's `logs/` files are CLEF (Serilog's JSON): `@t`, `@mt`,
`@l`, `@x`, `SourceContext` and the message's properties, one line per event, the exception and
its stack in `@x`. The console is for a person: `17:55:49.718 ERR crombolo·bundle·… message`,
and an exception's stack printed after it, a line at a time.

In a container nobody reads the files: the platform's log driver takes stdout and stderr, and
each line becomes an event of its own. An error and its stack arrive as several records with
nothing joining them, the level and category have to be read back out of prose, and the
message's properties are lost. Every collector (CloudWatch, Loki, Datadog, a plain `docker
logs`) has the same problem, and every one reads JSON lines.

A crash before the logger starts (Bun's own output for an uncaught error) is outside this: it is
not the logger's to format. So is what the command line prints around the server: `crombolo
init`'s output in the image's first start, and the supervisor's restart lines. A collector takes
a line that is not JSON as a plain message.

The files lose an exception's causes today too: `toClef` writes `error.stack` alone, and a
stack does not include its `cause`. Mending the one formatter both outputs share gives the
log viewer the causes as well.

## Acceptance criteria

- [x] **`CROMBOLO_LOG_CONSOLE_FORMAT=json`** (and `logConsoleFormat: 'json'` in the config)
      writes each event to the console as one CLEF line, exactly as the log file would hold it,
      the exception and its whole stack in `@x`. The default stays the readable one.
- [x] **An exception's causes** (`cause`, `AggregateError`'s errors) are in `@x`, in the file
      and on the console alike, so nothing that would print on later lines is lost.
- [x] **One line per event**, whatever the message or stack holds: a newline in a message or a
      property is escaped, never written raw.
- [x] **Every JSON line goes to stdout**, whatever its level: the level is in `@l`, and one
      stream keeps an error in order with the lines around it.
- [x] **The image** (`docker/image/Dockerfile`) sets `CROMBOLO_LOG_CONSOLE_FORMAT=json`; a host
      that wants to read `docker logs` by eye sets it to `text`.
- [x] **Nothing else writes prose among the JSON lines:** the development "not implemented"
      notice is an event on the console in `json`, rather than its own `console.warn` line.
- [x] **The level filter and `CROMBOLO_LOG_TO_CONSOLE=false`** apply as they do today.
- [x] **Docs:** a new `docs/logging.md` says what the console carries in each format, and why a
      container wants `json`; the configuration reference lists the setting.
- [x] **Tests:** an error with a cause and a multi-line message is one parseable line, with its
      level, category, message template and stack.

## Decisions

- **2026-11-30:** the published image defaults to `json`; everywhere else the default stays
  `text`. Switching on whether stdout is a terminal was rejected: `bun run site > file`, CI
  logs and the development compose would all turn to JSON without anyone asking.
- **2026-11-30:** in `json`, every line goes to stdout. `text` keeps today's split, warnings and
  errors on stderr.

## Plan

1. **Settings.** `CROMBOLO_LOG_CONSOLE_FORMAT` in `packages/server/src/settings.ts`, an enum of
   `text` and `json`, default `text`, in the Logging section; `logConsoleFormat` on the config
   (`config.ts`), read beside `logToConsole`, and in `docs/examples/crombolo.config.ts`.
   `bun run docs:config` (`scripts/docs-config.ts`) regenerates the table in
   `docs/configuration.md`.
2. **The exception** (`logging.ts`). A `renderException(error)` that `toClef` uses for `@x`: the
   stack (or `name: message` without one), then each cause as `Caused by: <its stack>`, and an
   `AggregateError`'s errors as `[n] <its stack>`, nested; it stops at a cycle and at a depth
   of ten. A cause that is not an `Error` is written with `String()`.
3. **The console sink** (`logging.ts`). `configureLogging` takes `consoleFormat`; in `json` the
   `console` sink is one of our own that writes `JSON.stringify(toClef(record))` and a newline
   to stdout. `JSON.stringify` escapes every newline, so a line is a line. `server.ts` passes
   `config.logConsoleFormat`. The `http` and `logtape.meta` categories use the same sink, so
   they come out as JSON too.
4. **The "not implemented" notice** (`server.ts`). In `json`, the notice is no longer written with
   `console.warn`: the `not-implemented` category's sinks become `file` and `console`.
5. **The image.** `CROMBOLO_LOG_CONSOLE_FORMAT=json` in `docker/image/Dockerfile`'s `ENV`.
6. **Docs.** `docs/logging.md`: the files and the log viewer, the two console formats with an
   example line of each, why a container wants `json`, and what is not the logger's (Bun's
   crash output, the CLI's own lines). The image's page and `architecture.md` point at it.
   Release notes: a Features bullet under Unreleased.
7. **Tests**, a new `tests/logging.test.ts`:
   - an error with a cause, inside an `AggregateError`, logged with a message and a property
     that each hold a newline, comes out as exactly one line that `JSON.parse` reads, with
     `@l`, `SourceContext`, `@mt` and an `@x` holding every stack;
   - the file sink writes the same causes;
   - `text` still prints as it does today; `json` writes nothing to stderr;
   - the level filter and `console: false` hold in `json`;
   - a cyclic cause ends.
   `tests/config-env.test.ts` covers the setting's parse, and an unknown value falls back to
   `text`. No test reads the image's Dockerfile today; the CI image job builds it, and the
   `ENV` line is checked by eye in review.

No migration, no back-office change and no browser test. The unit suite on SQLite is enough;
the data layer is untouched.

## Built

- **The setting.** `CROMBOLO_LOG_CONSOLE_FORMAT` (`text`, `json`; `text` by default, and for
  anything it does not know) in `settings.ts`, read into `logConsoleFormat` in `config.ts`;
  `docs/configuration.md` regenerated, and `docs/examples/crombolo.config.ts` names it.
- **The exception** (`logging.ts`). `renderException` writes `@x`: the stack, an
  `AggregateError`'s errors as `[n] …`, indented, and each cause as `Caused by: …`. A cause
  that is not an `Error` is its text; an error seen before is `(the same error again)`; past
  ten deep, `(more causes)`. Bun's stacks name no cause, so nothing is written twice. The
  files take it too, so the log viewer shows the causes.
- **The console.** `configureLogging` takes `consoleFormat`; in `json` its `console` sink is
  `getClefConsoleSink`, which writes `JSON.stringify(toClef(record))` and a newline to stdout,
  the line the file holds. The request trace and LogTape's own warnings use the same sink.
- **The "not implemented" notice.** In `json` it is no longer printed with `console.warn`
  (`server.ts`): its category's sinks are the file and the console, so the notice is an
  event on the console like the rest. In `text` it is as it was.
- **The image.** `docker/image/Dockerfile` sets `CROMBOLO_LOG_CONSOLE_FORMAT=json`.
- **Docs.** `docs/logging.md`, new: the files and their fields, the two console formats with a
  line of each, why a container wants `json`, and the lines that are not the logger's. The
  README's docs table, `operations.md`'s image section and `diagnostics.md` point at it.
  The release notes carry the feature, the causes, and an upgrade note for anything reading
  the image's console as text.
- **Tests.** `tests/logging.test.ts`: an `AggregateError` with a caused error, logged with a
  newline in its template and in a property, is one line on stdout that parses, with `@l`,
  `@mt`, `SourceContext`, the properties and every stack in `@x`, and nothing on stderr; the
  console's line equals the file's; the level filter and `console: false` hold; the request
  trace and the notice are JSON lines too; a cycle, a non-error cause and a long chain end;
  the files keep the causes; `text` prints for a person, errors on stderr, and leaves the
  notice to its own line. `config-env.test.ts` and `settings-list.test.ts` cover the setting,
  its default and an unknown value.
