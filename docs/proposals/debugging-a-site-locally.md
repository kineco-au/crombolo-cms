# Debugging: breakpoints in a site's own code, on the developer's machine

**Status:** parked by the maintainer 2026-12-24, before its trial · **Date:** 2026-12-24

Let a developer stop a site's template, action or route at a breakpoint set in their own editor, on
their own machine. Bun has the debugger. What is missing is that the code Crombolo runs is not at the
path the editor knows, and part of it runs in another process. Local only: nothing here is offered on
a hosted site, or reached from the back office.

Beside [`developer-tools-in-preview.md`](developer-tools-in-preview.md), which is for looking into a
page from the back office, on any site. This is for stepping through code, where only a debugger does.

## The problem

**Bun's debugger works for the server today.** `bun --inspect`, `--inspect-wait` and `--inspect-brk`
open a debugger an editor attaches to, and VS Code's Bun extension is one. A site started that way
(`bun --inspect server.ts`) can be stopped anywhere in the server's own code. Crombolo adds nothing
there and need not.

**It probably does not work for the site's own code.** Read in the code, not yet tried:

- **Views run from copies.** Bun never loads a file a second time, so each change to `components/` is
  copied whole to a new folder in the cache and imported from there (`packages/render/src/snapshots.ts`).
  The code that runs is `<cache>/<hash>/blocks/ProductCard.tsx`. A breakpoint the editor sets at
  `components/blocks/ProductCard.tsx` names a file that is never run.
- **Some copies are not the file.** A file whose types come from outside the folder is rewritten as it
  is copied (`withTypesOutside`), so its lines may not be the source's.
- **A workspace's preview is another process.** A workspace that changed a view renders in a child
  (`workspace-render-child.ts`, story 378), started without the debugger. Extensions run in children too.
- **A `debugger` statement does stop,** in the copy. The editor opens the copy, and a change made
  there is lost at the next snapshot.

So a developer steps through Crombolo and not through their own templates, which is the wrong way round.

## The proposal

**First, try it.** Ten minutes on the demo site: started with `--inspect`, a breakpoint set in a
template's source, the page asked for. If it stops there, the rest of this is a paragraph in a guide
and a launch file, and the proposal closes.

If it does not, as the code suggests:

- **A breakpoint in a source file is reached.** Set in `components/`, in a template, a block, a form,
  an action, a route or middleware, it stops there, and the editor shows the source, at the right line.
- **It stays reached after an edit.** A change makes a new snapshot. The breakpoint moves to it with
  no restart and nothing done by the developer.
- **A workspace's preview is reached too.** With the debugger on, the workspace's child is started
  with it, on a port of its own, and the editor attaches to both.
- **One command starts it.** `crombolo start --inspect` (and `--inspect-wait`, `--inspect-brk`, as
  Bun's are) starts the site with the debugger on and prints what to attach to.
- **A new site has the launch file.** `.vscode/launch.json` in each template, with *Debug the site* and
  *Attach to the site*.
- **A profile, the same way.** `crombolo start --cpu-profile <file>` passes Bun's `--cpu-prof`, for a
  slow page the Timing tool (story 804) points at and cannot explain.

**Local only, and held to it.**

- The flags are refused unless the site is in development on the developer's own machine, as the
  site's own check has it (`config.development`, and the address it listens on).
- The debugger listens on `127.0.0.1` alone. No setting opens it wider.
- Nothing in the back office starts it, shows it or links to it. A debugger is every secret in memory
  and any code run: it is not something a permission gives.
- A breakpoint stops the whole server. On a developer's machine that is what is wanted, and it is why
  this is never for a site others are using.

## How it would work

- **Source maps on the copies.** Each file copied into a snapshot carries a source map naming the file
  it came from, line for line, and for a rewritten file the lines as they moved. Bun's debugger reads
  source maps, so the editor's breakpoint at the source binds to the copy, and to the next copy. To be
  proved in the trial: it is the whole of the idea.
- **If source maps do not bind,** the fallback is a path mapping in the launch file (the cache folder
  to `components/`), which works for the copies that are the file and not for the rewritten ones.
- **The child's port** is the parent's plus one for each child, printed as it starts. The launch file
  attaches to the first. More than one workspace at once is attached by hand.
- **`--watch` and the debugger together** restart the process and drop the connection. The editor's
  *Attach* is set to reconnect.

## Alternatives considered

- **Nothing, and a paragraph in the guide:** "put `debugger` in the template". It stops in the copy,
  which is confusing and loses edits. Enough only if the trial shows breakpoints already bind.
- **Run views from their source in development,** with no snapshot. Bun does not load a changed file
  again, which is why snapshots exist, so every edit would need a restart. Declined.
- **A debugger in the back office,** over Bun's protocol. Declined outright: it stops the server for
  everyone, and hands whoever attaches the process's memory.
- **An extension for VS Code of our own.** More to keep up than a launch file and source maps, for the
  same result. Declined, unless other editors' developers ask.

## Pros and cons

**For.**
- A developer debugs their own code, where today they can only debug ours.
- It is small if source maps bind: the snapshot already writes every file it copies.
- It needs no interface, no permission and no migration.

**Against.**
- It rests on Bun's debugger reading a source map on a `.tsx` file that Bun also transpiles. If that
  does not hold, what is left is the weaker path mapping.
- A second process to attach to is something a developer has to know about.
- One more thing a release has to try by hand: there is no test of an editor attaching.

## Recommendation

Run the trial. Then, if breakpoints do not bind, one small story: source maps on snapshot copies, the
flags on `crombolo start`, the child started with the debugger, the launch file, and a guide. After 1.0
unless it turns out to be a day's work.

## Open decisions

1. **Whether to do it at all,** once the trial says what works today.
2. **The command.** Recommended: flags on `crombolo start`, named as Bun's are. A `crombolo debug`
   command is the alternative.
3. **Editors.** Recommended: VS Code's launch file, and a paragraph on attaching anything that speaks
   the protocol.
4. **The profile.** Recommended: in the same story, as it is one flag passed on.
5. **Extensions' processes.** Recommended: left out, as an extension's developer starts their own.

## Outline of the work

- **The trial,** written up here with what stopped and what did not.
- **Source maps** on what a snapshot copies and rewrites, in development alone, with a test that a
  position in a copy maps to its source's line.
- **The flags** on `crombolo start`, refused outside development, passed to the workspace's child with
  its port. `cli:spec` updated.
- **The launch file** in each template, and in the demo site.
- **Docs:** `writing-components.md` (The development loop), `development.md`, release notes.
