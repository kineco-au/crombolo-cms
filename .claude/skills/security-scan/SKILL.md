---
name: security-scan
description: Run a security scan of crombolo, review what changed since the last scan plus any areas named, verify and classify each finding (critical, high, medium, low), write the report to docs/scans, and open a story for every critical, high and medium finding. Use when asked for a security review, scan or audit of the code.
---

# Security scan

A scan reads code and writes docs. It changes no code, runs no tests and fixes
nothing: each fix is a story, picked up afterwards.

## 1. Scope

1. **Baseline.** The newest report in `docs/scans/` names the commit it
   scanned (`**Scanned:**`). That commit is the baseline. With no report yet,
   use the tag of the last release whose notes carry a `### Security` section,
   and say so in the report.
2. **What changed:** `git diff --stat <baseline> HEAD -- packages ':!packages/backoffice-dist'`,
   leaving tests aside. `docs/release-notes.md` between the two says what each
   change was meant to do.
3. **Focus areas.** Anything the maintainer names is read in full, whenever it
   changed. Without a named focus, read in full whatever takes input from
   outside the site: files imported, the remote protocol, sign-in, uploads,
   extensions.
4. **Open findings.** Read the earlier report's findings and their stories. One
   still unfixed is carried forward, not reported again as new.

## 2. Review

Split the scope into areas that do not overlap, each small enough to read end
to end, and give each to its own read-only reviewer, in parallel. The usual
split:

| Area | Where |
|---|---|
| Site files: import, export, check, seal, anonymise, revert | `packages/transfer`, `site-file.ts` and the transfer files in `packages/server/src` |
| The remote protocol, server side | `remote*.ts`, `change-transfer.ts` and their routes in `server.ts` |
| Members and users files | `people*.ts`, `members-file.ts`, `users-file.ts`, `*members-remote.ts` |
| The command line as a client | `packages/cli/src/remote`, `profiles`, `support`, the commands |
| Everything else that changed | the rest of the diff, by file |

Each reviewer is told:

- to read only: no edits, tests, docker, servers, and no SQLite file opened;
- the baseline and how to see the diff, and which docs give the intent
  (`docs/remote-protocol.md`, `docs/content-transfer.md`,
  `docs/extension-threat-model.md`, the story docs of what changed);
- who the attacker is for that area (no sign-in; a member; a back-office user
  without the permission; a low-rights credential or service account; a hostile
  file; a hostile remote), and the concrete things to look for;
- to report, for each finding, the file and line, the flaw, an exploit from
  input to outcome, what the attacker needs, and whether it was traced end to
  end or is only plausible;
- to drop anything theoretical, anything an administrator could already do, and
  general hardening advice;
- to list what was checked and found sound.

## 3. Verify

A reviewer's report is a lead, not a finding. For each one, read the code at
the lines named and follow the path yourself:

- the input reaches the flaw, and nothing on the way refuses it;
- the attacker named can reach the route or command with the rights stated;
- the behaviour is not what a doc or a story decided on purpose. Where it is,
  record it under "By design" with the story number, not as a finding.

Drop what does not hold, and say in the report that it was dropped and why.
Mark what could not be settled by reading as `unconfirmed`. Merge findings that
share one cause.

## 4. Classify

Severity is the harm weighed against what the attacker needs.

| Severity | Means |
|---|---|
| **Critical** | No sign-in, or any member of the public, gets code run on the server, an administrator's rights, or the site's data. Or anything that reaches every site without a step from its owner |
| **High** | A low-rights sign-in or credential gets rights or data well beyond its own. Or a hostile file or remote gets code run or credentials taken through an ordinary command, with no warning the person could act on |
| **Medium** | Needs an unusual setup, a privileged person's mistake or a second flaw. Or the harm is bounded: some data of one kind, one site's availability, a write outside a folder with no path to running it |
| **Low** | Defence in depth. No exploit shown, one platform we do not support yet, or harm that is slight |

An `unconfirmed` finding is classified as if it holds, and says so.

## 5. Write the report

`docs/scans/<date>-scan.md`, and a row in `docs/scans/README.md` (create
it with the first report): date, commit, the count at each severity, and the
link.

```markdown
# Security scan — <date>

**Scanned:** <full commit sha> (<version>)
**Baseline:** <sha or tag> — <why, when it is not an earlier report>
**Focus:** <areas named, or "what changed">

## Summary

| Severity | Findings |
|---|---|
| Critical | n |
| High | n |
| Medium | n |
| Low | n |

## Findings

### S<date>-01 — <title> — <severity>

- **Where:** `path:line`
- **Flaw:** what is wrong
- **Exploit:** input to outcome
- **Needs:** what the attacker must have
- **Confidence:** confirmed | unconfirmed, and what was not settled
- **Fix:** the change, in a line or two
- **Story:** <number>, or "none (low)"

## Carried forward

## By design

## Dropped after checking

## Checked and found sound
```

Findings run most severe first. Plain statements, no exploit code beyond the
input that shows the flaw.

## 6. Open the stories

One story for each critical, high and medium finding. Findings fixed by one
change share a story. Low findings get none: they stay in the report.

- Number: the highest story number in any `docs/stories/0*` directory, plus one.
- Epic I — Hardening. Priority `must` for critical and high, `should` for
  medium. Size from the fix.
- In `03_ready/`, or `02_backlog/` when it depends on a story not yet shipped,
  with its row in `docs/stories/README.md` under Epic I.
- The usual shape (`docs/stories/README.md`, "How this directory works"). The
  story is what a person is protected from; the context names the finding by
  its id and report, the flaw and the exploit; the acceptance criteria include
  a test that fails before the fix, and the release notes carrying it under
  `### Security`.
- Put the story's number back in the finding's `**Story:**` line.

A fix that changes how a command or a permission behaves has a decision in it:
write the options into the story's context, and leave the choice to the
maintainer.

## 7. Finish

- Commit nothing and push nothing unless asked. The repository is public: a
  report naming an unfixed flaw is a disclosure once pushed. Ask the maintainer
  whether the report and stories go in now, or with the fixes.
- Report: the commit scanned and the baseline, the count at each severity, each
  critical and high finding in a line with its story number, what was dropped,
  and where the report is.
