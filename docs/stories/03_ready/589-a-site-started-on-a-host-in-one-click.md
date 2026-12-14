# 589 — A site started on a host in one click

**Epic:** B — Packaging and upgrades · **Priority:** could · **Size:** M
**Depends on:** 087

## Story

As someone trying Crombolo, I want a button in the README that starts a working demo on
a hosting service I already use, so that I see it running before I install anything.

## Context

A gap against other systems, noted 2026-12-15 from general knowledge of them: Strapi,
Payload, Directus and Ghost each have deploy buttons and templates for common hosts.

**What we have.** A ready-to-run container image (story `087`), started with a setup
code and, where given, Postgres settings; `crombolo init --template` for five demos; and
a starter site (story `290`). Nothing describes a deployment for a particular host.

**What a host needs:** somewhere that keeps the database and media between restarts (a
volume for SQLite, or managed Postgres and object storage), the setup code, and the
image. Which hosts allow that from a button, and on what plan, is to be checked.

## Decisions

Open, to be asked one at a time before building:

1. **Which hosts first.** Two or three whose buttons take a container image and a
   persistent volume or a managed Postgres.
2. **Which site it starts.** The Harbourstone demo, or the bare starter.

## Acceptance criteria

- [ ] For each host chosen, a file in the repository describes the deployment, and a
      button in the README starts it from the published image.
- [ ] What it starts asks to be set up with its code, as any production start does, and
      keeps its content and media across a restart and a redeploy.
- [ ] Each file is checked in CI as far as it can be without an account: it parses, and
      names an image tag that exists.
- [ ] A release updates the image tag each file names.
- [ ] No `crombolo` command: the story adds files and a README button, and no operation.
- [ ] `docs/operations.md` says what each host keeps and what it costs to leave running.
