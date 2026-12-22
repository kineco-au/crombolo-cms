# Forms: a form is a type, a template and an action

**Status:** accepted, stories `740`–`753`; decisions open in each · **Date:** 2026-12-22,
rewritten 2026-12-23

Take the form out as a thing of its own. What a visitor is asked is a **type**, how it looks and
flows is a **template**, and what happens when it is sent is an **action**. The form file, its
designer, its own address to post to, its field types and its handlers go. Entries and their place
in the Inbox stay.

It replaces this proposal's first version, "a submission goes the way an action's post does", kept
below under "Alternatives considered". It follows
[`actions-in-workspaces.md`](actions-in-workspaces.md), which lists the built-in forms under "Not
yet covered".

## The problem

A form made in the back office is posted to `POST /crombolo/forms/<key>`, not to an action
([`forms.md`](../forms.md), "Submitting"). That route knows nothing of workspaces or previews: it
reads Main's forms, Main's database and the site's `handlers/`.

- **A preview's submission is real.** A form posted from a workspace's site or from a preview
  stores an entry among the live site's and queues its handlers: the email is sent, the address is
  posted to, and `saveAsContent` makes a page in Main.
- **A changed form is checked against the old one.** A workspace draws its own copy of a form, but
  what a visitor sends is checked against Main's.
- **A handler cannot be changed with its form.** The site's handlers are in `handlers/` at the
  site's root, outside what a workspace copies.
- **Two ways to post, with two sets of rules.** An action has CSRF, a rate limit, a time limit and
  a signed result. A form has its own token, spam guards and signed cookie.
- **Two ways to say what data looks like.** A type has properties, editors and validation. A form
  has fourteen field types, its own validation and its own designer. `saveAsContent` maps one to
  the other by hand, and a sign-up form declares what the member type already says.
- **Two places for layout.** A form's file has pages, groups and columns; since story `096` a form
  may also have a template that places every field itself, and then ignores them.

## The proposal

### The type says what is asked

```ts
// components/forms/tradeApplication.type.ts
const business = { field: 'accountType', equals: 'Business' }

export const tradeApplication = formType({
  name: 'Apply for a trade account',
  properties: {
    name:        { type: textstring, name: 'Your name', mandatory: true },
    email:       { type: email, name: 'Your email', mandatory: true },
    accountType: { type: dropdown, name: 'Account type', mandatory: true, choices: ['Business', 'Sole trader'] },
    company:     { type: textstring, name: 'Company', mandatory: true, showWhen: business },
    vatNumber:   { type: textstring, name: 'VAT number', sensitive: true, showWhen: business },
    notes:       { type: textarea,   name: 'Anything else?' },
    consent:     { type: trueFalse,  name: 'You may contact me', mandatory: true },
  },
})
```

- **`formType` is a kind of type,** beside `pageType`, `blockType`, `mediaType` and `memberType`:
  one made to be filled in by a visitor. Every property of it is a field.
- **A property is a field's whole declaration:** its alias, its kind of input, its caption (the
  property's name), its help (the description), mandatory, its pattern and its choices.
- **What the server enforces is on the property too** (story `740`): `showWhen` or `hideWhen`, the
  condition under which a field applies; its `choices` and limits; and `sensitive`. None of it can
  live in a template.
- **Only inputs a visitor can fill.** A form's type using rich text, a block list or a picker is
  refused by `crombolo types check`.
- **What a form's file held that a type has no place for goes to the template:** presentational
  fields, hidden fields, the submit label, the thank-you, pages, groups, columns and steps. Consent
  is a mandatory true/false property.

**A form may be drawn over a type editors also use,** such as the member type, and then names the
properties a visitor may fill:

```tsx
<Form type={member} name="Trade sign-up" fields={['name', 'email', 'tradingName']} action={apply} />
```

A property whose words a visitor should not see takes others beside it,
`{ property: 'tradingName', caption: 'Your company' }`, and a form over the member type may ask for
`password`, handed to the action alone (story `741`).

Without the list it is refused. A member type or a page type carries properties a visitor must
never set, and a property added for editors must never appear on the public site because of it.
The server accepts only the named properties, whatever else is posted.

### The template says how it looks and flows

```tsx
// components/forms/tradeApplication.tsx
export default function TradeApplication({ fields, submit }: FormLayoutProps<typeof tradeApplication>) {
  return (
    <>
      <FormStep title="About you">
        {fields.name}
        {fields.email}
      </FormStep>
      <FormStep title="Your business">
        {fields.accountType}
        {fields.company}
        <div class="vat">
          {fields.vatNumber.label}
          <input name={fields.vatNumber.name} value={fields.vatNumber.answer} inputmode="numeric" />
          {fields.vatNumber.error}
        </div>
      </FormStep>
      <FormStep title="Finish">
        {fields.notes}
        {fields.consent}
        {submit}
      </FormStep>
    </>
  )
}
```

- **It is story `096`'s template,** typed from the type's file, with each field drawn whole or
  from its parts.
- **Without one,** a form is drawn one field to a row in the type's order, or by the site's
  `components/forms/default.tsx`.
- **Steps are the template's alone.** *Next* asks the server to check the fields in the step being
  shown, which the script reads from the page, where today it asks for "page 2". That check stores
  nothing and is a courtesy: the final post is always checked in full, so a browser that lies about
  a step only skips its own early warnings.
- **A step has no condition of its own.** It is skipped when every field in it is hidden; fields
  that hide together share one `showWhen`.
- **Without JavaScript** every step shows at once and the form works, as today.
- **`<Form>` keeps what is not layout:** the `<form>` element, the honeypot and timing guards, the
  error summary and the upload rules.

### The action says what happens

```tsx
<Form type={tradeApplication} />
```

```ts
// components/actions/trade.ts
export const apply = interceptable(
  formAction(tradeApplication, async (entry, { site }) => {
    const { name, email, company, vatNumber, accountType } = entry.values

    if (await site().members.byEmail(email)) {
      return entry.refuse({ email: 'There is already an account with this email.' })
    }
    await site().members.register({ email, name, properties: { tradingName: company, vat: vatNumber } })
    await tellCrm({ email, fullName: name, segment: accountType === 'Business' ? 'b2b' : 'sole' })

    return entry.accept()
  }),
)
```

- **A form's post is an action's post.** It is run by the workspace whose page drew it (story
  `724`), checked against that workspace's type, and what it does is intercepted off the live site
  as its developer wrapped it (stories `725`, `726`). Nothing of the form's own is needed for any
  of that.
- **`formAction` hands the action the entry already checked and typed:** mandatory, patterns,
  choices and conditions applied, hidden fields' answers discarded, uploads through the upload
  rules.
- **`entry.accept()`** stores the entry and answers with the thank-you. **`entry.refuse(errors)`**
  answers with errors against fields.
- **A form's action is the one written for its type** (story `742`), wherever the form is drawn. A
  page may name another, `action={…}`, which may be one with no type, shared by several forms. A type with none gets a default one that only accepts.
- **What looks like spam never reaches the action,** and is stored with its mark for review.
- **What the three handlers did is code** (story `746`): `site().email.send` and `site().http.post`,
  sent in the background once the action succeeds, tried again when a service is down and held back
  off the live site with nothing to wrap; and `site().content.create`, which is there already.

### An entry from any action, in one call

```ts
// the whole posted form, when storing is all the action does
export const callback = (form: FormData) => site().entries.store(callbackRequest, form)

// and with more to do
export async function callback(form: FormData) {
  const stored = await site().entries.store(callbackRequest, form)
  if (!stored.isOk()) return stored
  await tellReception(stored.value)
  return ok()
}

// values, where the developer reshapes them
await site().entries.store(callbackRequest, { name, phone: normalised(phone) })
```

- **Given the posted form,** it takes only what the type declares, converts each answer by its
  property's kind (a number, a date, an unsent checkbox as false, every value of a multiple choice,
  a file through the upload rules), and checks it as a form's post is checked.
- **It answers with the entry or with errors per field,** in the shape an action returns.
- **An editors' type needs its fields named:** `store(member, form, { fields: ['name', 'email'] })`.
- **Not calling it stores nothing,** as `storeEntries: false` does today.
- **A form written by hand** must name its inputs by the properties' aliases, and gets the action's
  protection, not `<Form>`'s spam guards. A posted field that matches no property is ignored.

### Entries stay, shown from the type

- **Kept where they are:** the entries store, keyed by the type where it was keyed by the form. A
  converted form's type keeps the form's key, so entries already held stay where they are.
- **Never stored as content,** so what visitors sent stays out of a site's export, a workspace and
  a push between sites.
- **In the Inbox, as now, drawn from the type:** one form's entries a table of its first short
  answers; an entry opened read only in the type's own words; sensitive answers held back from anyone
  without the permission; approve, reject, delete and export, each with its command.
- **The live site's entries stay on the live side** (stories `542`, `547`).
- **Off the live site** an accepted entry, its action wrapped or not, is a temporary record of the visit, of a new kind,
  *Entries* (story `734`), listed on the card as "Store an entry in Apply for a trade account".
- **Approval:** a form's type may ask for it. What runs when an editor approves is a second
  function beside the action, run from the queue with retries:

```ts
export const applyApproved = onApproved(tradeApplication, async (entry, { site }) => {
  await site().members.register({ email: entry.values.email, name: entry.values.name })
})
```

### The Forms Builder

The back office's designer for forms is rebuilt as a tool whose output is those three files.

- **The type** is edited as any type is, with the palette held to what a visitor can fill.
- **The template** is written only where the form has steps or words of its own.
- **The action** is written from what the person chooses: keep the entry, send an e-mail, post to an
  address, make a page, wait for approval and what follows it.
- **Beside them, a live preview** that can be filled in and sends nothing.
- **Once someone has changed the template or the action by hand,** the builder leaves that file alone,
  says so and links to it, and still edits the type.

## Pitfalls

1. **Every site with a form is changed at the upgrade.** Each form file becomes a type, a template
   where it had layout, and an action where it had handlers. What cannot be converted has to be
   named before the upgrade, not found after it.
2. **It breaks what a release before it promised.** `form()`, `<Form form>`, the route and the
   handlers are in use. It lands before 1.0, in one release (decision 1), so no release has both.
3. **The builder lays out less.** Groups and columns were arranged in the designer; after this
   it orders fields and makes steps, and the rest is the template's, which is code. Saving a form already needs Code.
4. **Retries were the queue's.** A handler was retried; an action runs once, in the request. What
   must survive a failure has to be put in a job by whoever writes the action, or by the builder's
   generated action.
5. **A generated action is still code.** The builder can regenerate one nobody has changed, and
   has to tell reliably when somebody has.
6. **A separate app** draws a form from the Delivery API and posts to the form's own address. It
   needs the type's fields served, and a way to post to an action from another origin, which
   actions lack today.
7. **Every allowed editor needs an input a visitor can use,** drawn on the public site. The
   fourteen field types and a bundle's own become property editors with a public side.
8. **Captions in every language.** A form's captions take dictionary keys today (story `293`). A
   property's name is an editor's label in one language. To be checked in the code: what a type's
   property name may hold.
9. **An editor's label is not a visitor's caption** where a form is drawn over an editors' type.
   The template, or an option beside `fields`, has to carry the visitor's words.
10. **Library forms** are a type derived from each form, holding an editor's words around it. With
    the form a type already, they have to become something else or go.
11. **A page left open across the upgrade** posts to an address that is gone.
12. **Spam.** A flagged submission is stored today so that a site can tune its guards. With
    `entry.accept()` the developer's code runs first, so where spam is judged has to be decided.
13. **Entries of a type since deleted** have no type to be drawn from, and are listed under its
    last name with what was stored.
14. **Two designers become one, by a rebuild.** The forms designer is replaced, not adapted.

## Alternatives considered

- **Keep the form file, drop its runtime.** The file stays as the designer's source; every form is
  posted as an action; fields may name a type's properties; layout goes to the template. Smaller,
  and it keeps two vocabularies for fields and two designers. It was the step before this one.
- **A submission goes the way an action's post does** (this proposal's first version). The form's
  token carries where it was drawn, a post from a workspace is checked against the workspace's
  copy, handlers move under `components/`, built-in handlers are intercepted off the live site, and
  a form may hand its submission to an action. The least change, and it keeps two pipelines with a
  third path between them.
- **The builder writes a component and an action and nothing else.** No type either: what is asked
  lives in the generated markup. The builder cannot reopen what a developer has changed, a fix to
  validation or the spam guards does not reach code written out into each site, and entries have
  nothing to be drawn from.
- **Entries stored as content,** each an item of the type. One store and one editor, and visitors'
  personal data in exports, workspaces and pushes between sites.
- **Leave it,** and say in the docs that a preview's form is real.

## Pros and cons

For:

- One way to post, with one set of rules, and everything the actions work gave: a workspace's own
  copy, the place a post came from, interception, temporary records.
- One vocabulary for what data looks like, and one designer for it.
- A sign-up or profile form is the member type, said once.
- A developer who needs more than the built-in steps writes an action, with a typed entry.
- An entry can be stored from any action in one call.
- Less product: no form files, field types, handlers, handler queue or form designer.

Against:

- Every site with a form is converted, and code that used the old names is rewritten.
- A multi-step or laid-out form needs a template, which is code.
- Retries and approval are rebuilt on jobs and a second function.
- Separate apps, languages, bundles and Library forms each need a new answer.
- It is a large piece of work replacing something built and recently reworked (stories `503`,
  `527`, `542`).

## Open decisions

Each is asked when its story is planned.

1. **The release:** taken 2026-12-22. All of it ships together in 0.109.0, so before 1.0.
2. **What the builder offers for "what happens":** taken 2026-12-22, an action it writes from the
   choices made, the developer's once changed (story `747`).
3. **Captions:** taken 2026-12-22, the property's name, with dictionary keys in it (story `740`).
4. **A separate app:** the Delivery API serves a form's type and takes its post for the action
   (proposed); or apps post to an action directly.
5. **Library forms:** an ordinary element type with a form picker and its words (proposed); or
   kept as a derived type.
6. **A bundle's field and handler types:** property editors with a public side, and functions an
   action calls (proposed).
7. **Spam:** taken 2026-12-22, judged before the developer's code, a flagged entry stored as today
   (story `742`).
8. **A page left open across the upgrade:** the old address answers for one release, handing the
   post to the converted form's action (proposed); or it is refused with a message to reload.
9. **The names:** `formType`, `formAction`, `entry.accept()`, `entry.refuse()`,
   `site().entries.store`, `onApproved`, `<FormStep>`. `showWhen` and `equals` were taken with story `740`.
10. **Screens and words:** the builder, the Inbox drawn from a type, and the *Entries* kind of
    temporary record. Each needs a design board.

## Outline of the work

| Story | What |
|---|---|
| `740` | A form's type: `formType`, `showWhen`, `sensitive`, and the check |
| `741` | `<Form type>` draws it, with its template and its steps |
| `742` | A form's post is an action: `formAction`, the default action, accept and refuse |
| `743` | An action stores an entry in one call, from values or the posted form |
| `744` | Entries are keyed by their type and shown from it in the Inbox |
| `745` | What runs when an entry is approved |
| `746` | What a submission does is code: e-mail, an address, a page, a job |
| `747` | The Forms Builder: a type, a template and an action made in the back office |
| `748` | A separate app draws and posts a form |
| `749` | A page shows the form an editor picked, with their words around it |
| `750` | A bundle's fields and steps under the new forms |
| `751` | Existing forms are converted at the upgrade |
| `752` | The forms of before are removed |
| `753` | Forms are tested end to end, documented and walked through |
