# Logging

What the server logs, where it goes, and how to read it from a container. The settings are in
[`configuration.md`](configuration.md), "Logging"; the code is `packages/server/src/logging.ts`.

## The files

Every event is written to the site's `logs/` folder (`CROMBOLO_LOGS_DIR`), a file per machine
per UTC day: `CromboloTraceLog.<machine>.<yyyyMMdd>.json`. Each line is one event in Serilog's
compact JSON (CLEF), which the back office's log viewer reads:

| Field | What |
| --- | --- |
| `@t` | when, in UTC |
| `@mt` | the message template, such as `Could not publish {name}` |
| `@l` | the level; left out for Information, as Serilog does |
| `@x` | the exception, when there is one |
| `SourceContext` | the part of the server that wrote it, such as `crombolo.publish` |
| `MachineName`, `ProcessId` | where |
| `TraceId`, `SpanId` | the trace it was written under, when telemetry is on (story 262) |

The message's own properties (`name` above) are fields of the line too.

**`@x` holds the whole exception:** its stack, then each error an `AggregateError` gathers
(`[0] …`, `[1] …`) and each `cause` (`Caused by: …`), nested. A stack names neither, so
without them the reason an error happened would be lost. A cycle of causes ends where it
repeats, and a chain stops after ten.

The request trace (`CROMBOLO_TRACE_REQUESTS`) is never written to the files: it would bury
everything else in the log viewer.

## The console

Events are also printed to the console, unless `CROMBOLO_LOG_TO_CONSOLE=false`, in one of two
formats (`CROMBOLO_LOG_CONSOLE_FORMAT`):

**`text`**, the default, is for a person:

```
17:55:49.718 ERR crombolo·publish Could not publish "Home"
Error: could not reach the database
    at …
```

Warnings and errors go to stderr, the rest to stdout. A stack follows the line it belongs to,
a line at a time.

**`json`** is for a log collector. Each event is one line on stdout, exactly the line the
file holds:

```
{"@t":"2026-11-30T06:55:49.718Z","@mt":"Could not publish {name}","@l":"Error","@x":"Error: could not reach the database\n    at …\nCaused by: Error: the socket closed\n    at …","name":"Home","SourceContext":"crombolo.publish","MachineName":"web-1","ProcessId":1}
```

JSON escapes every newline, so a stack, or a newline in a message or a property, never
splits an event. Everything goes to stdout: the level is in `@l`, and one stream keeps an
error in order with the lines around it. The level filter (`CROMBOLO_LOG_LEVEL`) applies to
both formats alike.

**A command's log goes to stderr, all of it, in either format.** Its stdout is its answer and
nothing else, so a script can read it (story 763). The same settings apply. Only
`crombolo start`, which serves the site, logs as above.

### Why a container wants `json`

In a container nobody reads the files. The platform's log driver takes stdout and stderr, and
every line becomes a record of its own. As text, an error and its stack arrive as many records
with nothing joining them, and the level, the source and the message's properties have to be
read back out of prose. CloudWatch, Loki, Datadog, Google Cloud Logging and `docker logs
--format` all read a JSON line as one structured record.

**The container image sets `json`** (`docker/image/Dockerfile`). To read `docker logs` by
eye, set `CROMBOLO_LOG_CONSOLE_FORMAT=text`. Everywhere else the default is `text`. It does
not switch on whether the console is a terminal: redirecting `bun run site` to a file, or a
CI log, would then turn to JSON without anyone asking.

### What is not the logger's

A few lines on the console never pass through the logger, and stay plain text in either
format. A collector takes each as a plain message.

- Bun's own output for an error that crashes the process before the logger starts.
- What the command line prints around the server: `crombolo init`'s output on the image's
  first start, and the supervisor's restart lines (`crombolo: restarted; …`).

In development, the notice for an operation the back office asked for and the server does not
yet answer (`501 …`) is its own line as text. As `json`, it is an event like any other.
