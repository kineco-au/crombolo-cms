---
title: Try it without sending anything
summary: Test a form that e-mails people and makes accounts, with nothing sent and nobody made.
order: 23
start: change-an-action-in-a-workspace
feature: workspaces
way: command-line
---

Away from the live site, an e-mail is held back by itself, but an action still saves what it saves. Wrap it, and a test shows what it would have done instead. You will do that for a sign-up form.

## Hold back what it does

### Write the sign-up

Write an action that makes a member and sends them a welcome.

```ts components/actions/account.ts
import { type ActionContext, ok } from '@crombolo/crombolo/routes'

export async function register(form: FormData, { site }: ActionContext) {
  const email = String(form.get('email') ?? '')
  const made = await site().members.register({
    email,
    name: String(form.get('name') ?? ''),
    password: String(form.get('password') ?? ''),
  })
  if (!made.isOk()) return made
  await site().email.send({
    to: email,
    subject: 'Welcome to Riverside Bakery',
    body: 'Your account is ready.',
  })
  return ok({ email })
}
```

> You'll see nothing yet: no page uses the action.

### See what is held back already

List the site's actions.

```sh
bunx crombolo components list --actions
```

> You'll see `account.register`, with *Send an email*: an e-mail sent with `site().email` leaves only from the live site. The member isn't listed, so a test on a workspace's site would make a real one.

### Hold back the whole action

Wrap the action in `interceptable`, so that the member it makes is held back as well.

```ts components/actions/account.ts
import { interceptable, ok } from '@crombolo/crombolo/server'

export const register = interceptable(async (form: FormData, { site }) => {
  const email = String(form.get('email') ?? '')
  const made = await site().members.register({
    email,
    name: String(form.get('name') ?? ''),
    password: String(form.get('password') ?? ''),
  })
  if (!made.isOk()) return made
  await site().email.send({
    to: email,
    subject: 'Welcome to Riverside Bakery',
    body: 'Your account is ready.',
  })
  return ok({ email })
})
```

> You'll see nothing yet: no page uses the action.

> **Does yours call another service with `fetch`?** That call is still real. Wrap it as well, with words for what it does: `await interceptable('Tell the courier', async () => { await fetch(url) })`.

### See what is wrapped

List the site's actions.

```sh
bunx crombolo components list --actions
```

> You'll see `account.register`, with what is intercepted, *Site and cart* and *Send an email*. `notes.save` says *Nothing*: a test of it is real.

## Try it from the command line

### Run it once

Run the action with the answers a visitor would give.

```sh
bunx crombolo components intercept account.register name="Ben Ito" email=ben@example.com password=a-long-password
```

> You'll see "Register a member" and "Send an email", each with who it's for, then `Nothing intercepted is stored or sent.`

## Try it on a site

### Put it on the sign-in page

Add a sign-up form beneath the sign-in form.

```tsx components/content-types/signInPage.tsx
        <SignInForm />
        <h2>New here?</h2>
        <form action={account.register}>
          <label>Name <input name="name" /></label>
          <label>E-mail <input name="email" type="email" /></label>
          <label>Password <input name="password" type="password" /></label>
          <button>Sign up</button>
        </form>
```

> You'll see nothing yet. Add `import * as account from '../actions/account.ts'` at the top of the file.

### Sign up as somebody new

Open a workspace, and find its site's address.

```sh
bunx crombolo workspace open "Sign-up"
bunx crombolo workspace address "Sign-up" --path /sign-in
```

Open the address, and sign up as Ben.

> You'll see a card, **Intercepted, not performed**, listing "Register a member" and "Send an email". Nothing was sent. **See the email** opens the one Ben would have had.

### Carry on as Ben

Sign in with the e-mail address and password you gave, then open the home page.

> You'll see the form for a note, as any member does. Ben is a temporary member, there for your visit and nowhere else.

### See what your visit made

List the workspace's temporary records.

```sh
bunx crombolo workspace records "Sign-up"
```

> You'll see Ben, as a member. In the back office they are on the workspace's page, under **Temporary records**.

### Clear them

Clear what your visit made.

```sh
bunx crombolo workspace records "Sign-up" --clear
```

> You'll see `cleared 1 temporary record`. Left alone, they go an hour after your last visit.

### Where next

[The components commands](/docs/reference/command-line/components/) also try an action as a signed-in member.
