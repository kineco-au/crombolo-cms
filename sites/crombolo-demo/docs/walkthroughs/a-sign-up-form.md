---
title: A sign-up form
summary: Let visitors make an account of their own, and refuse an address that has one.
order: 16
start: members-only-pages
feature: private-pages, forms-and-workflows
way: command-line
---

Until now you added the bakery's members yourself. You will let visitors sign up beneath the sign-in form, with a password they choose.

## Write it

### Stop the site

Press Ctrl+C in the terminal running the site, so the next commands can change it.

> You'll see the site stop, and the prompt return.

### Say what signing up does

A form is sent to an action: code on your site. This one makes a member of the kind the site has. If that is refused, the form says why beside the question.

```ts components/actions/account.ts
import { formAction } from '@crombolo/crombolo/server'
import { member } from '../../schema/member-types/member.type.ts'

export const signUp = formAction(member, async (entry, { site }) => {
  const { name, email = '' } = entry.values
  return await site().members.register({ type: 'member', name, email, password: entry.password })
})
```

> You'll see nothing yet: no form is sent to it.

### Make the form

Make a form that asks for a member's name, e-mail address and password, and nothing else a member holds.

```sh
bunx crombolo forms new signUp --type member --name "Sign up" \
  --field name --field email --field password --action account.signUp \
  --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> You'll see `created components/forms/signUp.tsx`. `bunx crombolo forms show signUp` lists what it asks, and where it is sent.

### Give it its words

Say what to do next once the account is made, as signing up doesn't sign anyone in.

```tsx components/forms/signUp.tsx
import { defineForm } from '@crombolo/crombolo'
import { member } from '../../schema/member-types/member.type.ts'
import { signUp } from '../actions/account.ts'

export const SignUp = defineForm(
  { name: 'Sign up', type: member, fields: ['name', 'email', 'password'], action: signUp },
  ({ fields, submit, sent }) =>
    sent ? (
      <p>Your account is ready. Sign in with your e-mail address and password.</p>
    ) : (
      <>
        {fields.name}
        {fields.email}
        {fields.password}
        {submit('Sign up')}
      </>
    ),
)
```

> You'll see nothing yet: no page draws it.

## Use it

### Put it on the sign-in page

Draw it beneath the sign-in form, and greet whoever is signed in already.

```tsx components/content-types/signInPage.tsx
import { type PageProps, SignInForm } from '@crombolo/crombolo'
import { SignUp } from '../forms/signUp.tsx'
import type { signInPage } from './signInPage.type.ts'

export default function SignInPage({ model, member, culture }: PageProps<typeof signInPage>) {
  return (
    <html lang={culture ?? 'en'}>
      <body>
        <h1>{model.text('title')}</h1>
        {member ? (
          <p>You are signed in as {member.name}.</p>
        ) : (
          <>
            <SignInForm />
            <h2>New here?</h2>
            <SignUp />
          </>
        )}
      </body>
    </html>
  )
}
```

> You'll see nothing yet: the view is checked when the site starts.

### Sign up

Start the site again, with a new password to note.

```sh
bun start
```

Open <http://localhost:8080/sign-in>, and sign up as Ben Ito, with ben@example.com and a password of ten characters or more.

> You'll see that the account is ready. Sign in with it, and the page greets Ben.

### Try an address that has an account

In a private window, sign up again with ana@example.com.

> You'll see "Another member has that e-mail address." beside the address, and what you typed still there.

## Let them in

### Add Ben to the group

A new member is in no group, so the members' page is still closed to Ben. In another terminal, add them to the bakery's customers.

```sh
bunx crombolo members groups add ben@example.com Customers
```

> You'll see that Ben `is in Customers now`. <http://localhost:8080/members> opens for them now.

### Where next

[An application form](/docs/walkthroughs/an-application-form/) has someone at the bakery decide first. [Try it without sending anything](/docs/walkthroughs/try-it-without-sending-anything/) keeps a test from making real members.
