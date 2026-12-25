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

## What a preview logged

*Logs*, a tab of the developer tools in preview ([`rendering.md`](rendering.md), "Developer tools in preview"; story 803),
lists what a page's code wrote with `console` as it was drawn, and what the posts made from the preview wrote, newest first.
Crombolo's warnings and errors of the same page and posts are among them, and its information lines too with *Show everything*,
which that browser remembers. `crombolo content inspect <page> --logs` prints the same, and `--everything` adds the
information lines.

- **A copy, not another place.** What the site writes goes to the server's output as before, in the same bytes and order, and
  still not to the log's files. What Crombolo logs goes where it went. In a workspace that changed its code the site's code runs in a
  process of its own, whose `console` is shown nowhere: here is the one place its lines are.
- **`console` is wrapped only while something is looked into:** a developer render, or a post of someone with the tools on, in
  that process. It is `log`, `info`, `debug`, `dir` and `table` (information), `warn`, and `error` and a failed `assert`. When
  the last one ends, the same functions are put back. One that never ends is listened to for five minutes. A function the site
  puts in the place of one of these is left there.
- **Whose line it is** comes from the async scope of the code that wrote it, so another person's request, or a job, running at the
  same moment has none taken. A line names the component whose code was running, the middleware, or the post.
- **`after()`** runs once the answer has gone. Its lines are added to the report or the post it was asked in, where that is
  still kept, and the panel reads them for some thirty seconds.
- **Two hundred lines of a page, and of each post,** the newest: the site's with Crombolo's warnings and errors, and two hundred of
  Crombolo's information lines apart. A line is cut at 1,000 characters. In all, each kind has 100,000 characters for a page
  and 40,000 for a post. The panel and the command show the newest two hundred of each kind over the page and its posts, and say
  how many there were.
- **A page's line is withheld by nothing but its size.** A post's is withheld as the rest of the post is
  ([`actions.md`](actions.md), "What a preview's posts did"): one that repeats a password is not kept, and one that repeats a sensitive
  answer reads *Withheld* to someone who may not see one. One over 20,000 characters is not looked through, and says only that it is too
  large.
- **Not listed:** what is written with a reference to `console.log` taken before the page was asked for, with `console.write`,
  `process.stdout` or `console.trace`, whose stack would then not be the same; what is written after the answer outside `after()`; and a middleware's lines where it answered in the
  page's place, which leaves no report.

The report's `logs` and each post's (`packages/common/src/developer-logs.ts`) are filled by the recorder in
`packages/render/src/developer-lines.ts`. A workspace's process sends its lines as `logged` messages, all of them before the
answer they are of.
