---
title: Review and approve
summary: Look at a workspace sent for approval, and approve it or send it back.
order: 7
start: send-for-approval
feature: publishing-and-approvals
way: command-line
pair: review-and-approve-in-the-back-office
---

You will review a workspace waiting for you, mark its changes, and approve it.

## Review it

### Sign in as Maya

Nobody approves a change they sent, and approvals act as you, so sign in as Maya.

```sh
bunx crombolo login
```

> You'll see `Approve this sign-in at` an address, and a code to check. Approve it in the back office, signed in as maya@example.com, and the command says `signed in to` the site as Maya.

### Find it

List what is waiting for you, then look at *Spring update*.

```sh
bunx crombolo approvals list --waiting-for-me
bunx crombolo approvals show "Spring update"
```

> You'll see *Spring update* waiting for *Sign off*, who sent it, their note, and each change it makes.

### Accept what it takes away

Some workspaces remove something from pages: a field, a language, a kind of page. `approvals show` lists these under *To accept*, with how many pages lose something. Accept each by the name it is listed with.

```sh
bunx crombolo approvals mark "Spring update" "<the name it is listed with>" --accept
```

> You'll see `Accepted by Maya Ortiz`. The workspace can't be approved while anything is still to accept. *Spring update* takes nothing away, so you have nothing to accept here.

### Reject a change, and say why

```sh
bunx crombolo approvals mark "Spring update" Home --reject --note "Can we mention the opening hours?"
```

> You'll see the change marked rejected, with your note. The note starts a conversation its owner can answer.

### Read the conversation, and answer

```sh
bunx crombolo workspace comments "Spring update"
bunx crombolo workspace comment "Spring update" Home --text "The first line would do"
```

> You'll see each comment with who wrote it and when, then yours added below. Mark Home `--accept` once you are happy with it.

### Mark each change

Accept the home page. A rejection takes `--reject --note` with why.

```sh
bunx crombolo approvals mark "Spring update" Home --accept
```

> You'll see the change marked accepted.

### Approve it

Maya decides both stages, so approve once for each. When the last stage approves, the workspace is published and its pages go live, or wait for their publish time.

```sh
bunx crombolo approvals approve "Spring update"
bunx crombolo approvals approve "Spring update"
```

> You'll see each approval. The home page at <http://localhost:8080/> reads *Spring at the bakery*.

### Or send it back

`bunx crombolo approvals send-back "Spring update" --note "…"` returns it to its owner with your marks and notes.
