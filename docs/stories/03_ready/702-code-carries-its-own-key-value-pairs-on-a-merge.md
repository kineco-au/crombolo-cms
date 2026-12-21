# 702 — Code carries its own key-value pairs on a merge

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** next
**Depends on:** 696

## Story

As the developer whose code merges workspaces (a CI deploy, an import, a script against the remote
API), I want to pass key-value pairs of my own with a merge or a send for approval, and read them
back on the change, so that my code can act on them (for example `release=wait`) without packaging
an extension to declare a question first.

## Context

696 lets an extension declare choices that the person merging answers. The answers are recorded
on the change (`content_transfer_run.choices`), on `Crombolo.WorkspaceMerged` and in the audit log.
A choice has to be declared by an extension package the site installs, so code composing a site
(`crombolo()` / `defineConfig()`) can only pass something along with a merge by packaging an
extension that does nothing else.

Asked for by another session as declared choices in `crombolo.config.ts`. The maintainer decided
on 2026-12-21 that it is for **code, not for people**: undeclared key-value pairs that whoever
performs the operation passes and the CMS stores as given. Declaring nothing means no namespace,
no start-up checks and no options to check. A question a person answers in the back office stays
696's, declared by an extension.

To be confirmed by the session that asked.

## Proposed

- **Passed with a merge or a send for approval**, from every place code does either:
  - `crombolo workspace merge` and `crombolo workspace send`, as `--meta key=value`, repeatable;
  - `crombolo site import` and `site apply` (the staged workspace, 695 and 700), local and
    `--profile`;
  - the remote API's merge and send routes, and `PUT bundles` (`Crombolo-Options` `meta`);
  - `importStager`'s and `contentImport`'s `meta` in `@crombolo/cli`.
- **A send carries them to its merge.** Pairs given at a send are kept on the request, and the
  merge an approval makes records them. Pairs given at the merge itself are added, and a key
  given at both takes the merge's value.
- **Stored as given** on the change (`meta`, beside `choices`). They are carried in
  `Crombolo.WorkspaceMerged` and in the audit log's entry for the merge (`crombolo audit list`),
  and answered in the merge's result (`-o json`, the remote's answer, `importStager`'s result).
- **Bounded:** a key is letters, digits, `.`, `-` and `_`, up to 64 characters. A value is text up
  to 500 characters. At most 20 pairs. Anything over the limits is refused, naming why, and
  nothing is merged or sent.
- **Not in the back office's merge or send.** No one is asked anything. A merge made in the back
  office carries the pairs its send carried, and none of its own.
- Nothing changes for 696's choices.

## Acceptance criteria

- [ ] `--meta key=value` on `workspace merge`, `workspace send`, `site import` and `site apply`
      (local and `--profile`), and `meta` on the remote routes and in `importStager` /
      `contentImport`, are recorded on the change the merge makes.
- [ ] Pairs given at a send reach the merge its approval makes. A key given again at the merge
      takes the merge's value.
- [ ] They are carried in `Crombolo.WorkspaceMerged`, the audit log's merge entry
      (`crombolo audit list`) and the merge's result (`-o json`, the remote's answer).
- [ ] A bad key, an over-long value or more than 20 pairs is refused, naming why, and nothing is
      merged or sent.
- [ ] With none passed, nothing changes.
- [ ] Tests on SQLite and Postgres (a migration adds `meta` to `content_transfer_run` and
      `workspace_request`, undone in every test rewind). Docs: `docs/workspaces.md`,
      `docs/remote-protocol.md`, the CLI reference (`cli:spec`). Release notes.
