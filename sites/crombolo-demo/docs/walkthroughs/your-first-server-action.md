---
title: Your first server action
summary: Let a signed-in member save something from a page, with a word when it can't be saved.
order: 21
start: members-only-pages
feature: private-pages
way: command-line
---

A server action is a function on your site that a form on a page calls. You will let the bakery's customers leave a note for the baker, saved with their account.

## Write the action

### Stop the site

Press Ctrl+C in the terminal running the site, so the next commands can change it.

> You'll see the site stop, and the prompt return.

### Give members a note

Add a field for the note to the kind of member the site has, and let members change their own.

```sh
bunx crombolo types property add member note --type textarea --name Note
bunx crombolo types property update member note --member-can-view --member-can-edit
```

> You'll see `The member type "Member" gains "note"`, then `seen by the member` and `changed by the member`.

### Make the action

Make a file for the action.

```sh
bunx crombolo components new actions/notes --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> You'll see `created components/actions/notes.ts`.

### Say what it does

Replace what the file holds. It refuses an empty note, and saves any other with the member's account.

```ts components/actions/notes.ts
import { type ActionContext, Outcome, ok } from '@crombolo/crombolo/routes'

export async function save(form: FormData, { site, member }: ActionContext) {
  const me = await member()
  if (!me) return Outcome.unauthorized('Sign in to leave a note.')
  const note = String(form.get('note') ?? '').trim()
  if (!note)
    return Outcome.unprocessableContent([{ field: 'note', message: 'Write a note first.' }])
  const saved = await site().members.update(me.key, { properties: { note } })
  return saved.isOk() ? ok({ note }) : saved
}
```

> You'll see nothing yet: the action is checked when the site starts.

## Use it on a page

### Add the form

Change the page's view so the members' page has a form that calls the action, and says what came back.

```tsx components/content-types/contentPage.tsx
import { actionState, type PageProps } from '@crombolo/crombolo'
import * as notes from '../actions/notes.ts'
import type { contentPage } from './contentPage.type.ts'

export default function Page({ model, member }: PageProps<typeof contentPage>) {
  const sent = actionState(notes.save)
  return (
    <html lang="en">
      <body>
        <h1>{model.text('title')}</h1>
        {member ? (
          <form action={notes.save}>
            <label for="note">A note for the baker</label>
            <textarea id="note" name="note">{sent?.values?.note ?? ''}</textarea>
            {sent?.errors?.map((error) => <p>{error.message}</p>)}
            {sent?.message ? <p>{sent.message}</p> : null}
            {sent?.ok ? <p>Saved. We'll read it before we bake.</p> : null}
            <button>Save</button>
          </form>
        ) : null}
      </body>
    </html>
  )
}
```

> You'll see nothing yet: the view is checked when the site starts.

### Try it

Start the site again, with a new password to note.

```sh
bun start
```

> You'll see the form at <http://localhost:8080/members> once you sign in as Ana. Save an empty note, and the page says "Write a note first." Write one and save it, and it says it is saved.

### See it saved

In another terminal, look at Ana's account.

```sh
bunx crombolo members show ana@example.com
```

> You'll see the note among Ana's details.

### Where next

[Change an action in a workspace](/docs/walkthroughs/change-an-action-in-a-workspace/) changes this one without anyone seeing until it's ready. [Server code](/docs/guides/server-code/) covers what else your code can do.
