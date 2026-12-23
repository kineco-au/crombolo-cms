---
title: Try it without sending anything
summary: Test a form that e-mails people and makes accounts, with nothing sent and nobody made.
order: 23
start: change-an-action-in-a-workspace
feature: workspaces
way: command-line
---

Away from the live site, an action still does what it does: it saves, and it sends. Wrap it, and a test shows what it would have done instead. You will do that for a sign-up form.

## Hold back an e-mail

### Wrap the e-mail

Make one function for sending an e-mail, wrapped in `interceptable`. Put your own mail service's address and key in it.

```ts components/lib/mail.ts
import { interceptable } from '@crombolo/crombolo/server'

export const sendMail = (to: string, subject: string, text: string) =>
  interceptable(
    'Send an email',
    async () => {
      await fetch('https://mail.example/send', {
        method: 'POST',
        headers: { authorization: `Bearer ${process.env.MAIL_KEY}` },
        body: JSON.stringify({ to, subject, text }),
      })
    },
    { shows: { to, subject } },
  )
```

> You'll see nothing yet. It will be sent on the live site, and held back in a preview or on a workspace's site.

### Hold back the whole action

Write the sign-up, wrapped too, so that the member it makes is held back as well.

```ts components/actions/account.ts
import { interceptable, ok } from '@crombolo/crombolo/server'
import { sendMail } from '../lib/mail.ts'

export const register = interceptable(async (form: FormData, { site }) => {
  const email = String(form.get('email') ?? '')
  const made = await site().members.register({
    email,
    name: String(form.get('name') ?? ''),
    password: String(form.get('password') ?? ''),
  })
  if (!made.isOk()) return made
  await sendMail(email, 'Welcome to Riverside Bakery', 'Your account is ready.')
  return ok({ email })
})
```

> You'll see nothing yet: no page uses the action.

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

> You'll see a card, **Intercepted, not performed**, listing "Register a member" and "Send an email". Nothing was sent.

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
