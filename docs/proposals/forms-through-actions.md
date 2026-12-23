# Forms: a form is a component over a type and an action

**Status:** accepted, stories `740`–`753`; decisions open in each · **Date:** 2026-12-22,
rewritten 2026-12-23

Take the form out as a thing of its own. What a visitor is asked is a **type**, and what happens when
it is sent is an **action**. A form is a **component** that names the two and draws the fields. The
form's file, its designer, its own address to post to, its field types and its handlers go. Entries
and their place in the Inbox stay.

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
// components/content-types/tradeApplication.type.ts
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
  live in markup.
- **Only inputs a visitor can fill.** A form's type using rich text, a block list or a picker is
  refused by `crombolo types check`.
- **What a form's file held that a type has no place for goes to the form's markup:** presentational
  fields, hidden fields, the submit label, the thank-you, pages, groups, columns and steps. Consent
  is a mandatory true/false property.

### The form names the two and draws the fields

```tsx
// components/forms/tradeApplication.tsx
export default defineForm(
  { name: 'Trade applications', type: tradeApplication, action: apply },
  ({ fields, submit, sent }) =>
    sent ? (
      <p>Thank you. We will write within two days.</p>
    ) : (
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
          {submit('Apply')}
        </FormStep>
      </>
    ),
)
```

- **A page shows it as any component,** `<TradeApplication />`, and one an editor picked with
  `<Form form={model.value('form')} />` (story `749`).
- **What it says is read and never run,** so the back office, the command line and the Delivery API
  know each form's name, type, fields and action. `fields` is typed from the type.
- **Without markup** it is drawn one field to a row, or by the site's `components/forms/default.tsx`.
- **`defineForm` keeps what is not markup:** the `<form>` element, the honeypot and timing guards, the
  error summary and the upload rules.
- **Steps are markup.** *Next* asks the server to check the fields in the step being shown, which the
  script reads from the page, where today it asks for "page 2". That check stores nothing and is a
  courtesy: the final post is always checked in full. A step is skipped when every field in it is
  hidden. Without JavaScript every step shows at once and the form works, as today.

**A form may be over a type editors also use,** such as the member type, and then names the
properties a visitor may fill:

```tsx
defineForm({
  name: 'Trade sign-up',
  type: member,
  fields: ['name', 'email', 'password', { property: 'tradingName', caption: 'Your company' }],
  action: signUp,
}, …)
```

Without the list it is refused. A member type or a page type carries properties a visitor must never
set, and a property added for editors must never appear on the public site because of it. The server
accepts only the named properties, whatever else is posted. A password is handed to the action alone
(story `741`).

### The action says what happens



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
- **The form names its action** (story `742`), so it does the same wherever it is drawn. An action may
  be written for one type or for none, and serve several forms. A form that names none keeps its
  entries.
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
  protection, not a form's spam guards. A posted field that matches no property is ignored.

### Entries stay, shown from the type

- **Kept where they are:** the entries store, keyed by the form, so entries already held stay
  where they are (story `744`).
- **Never stored as content,** so what visitors sent stays out of a site's export, a workspace and
  a push between sites.
- **In the Inbox, as now, in the form's own words:** one form's entries a table of its first short
  answers; an entry opened read only in the type's own words; sensitive answers held back from anyone
  without the permission; approve, reject, delete and export, each with its command.
- **The live site's entries stay on the live side** (stories `542`, `547`).
- **Off the live site** an accepted entry, its action wrapped or not, is a temporary record of the
  visit, of a new kind,
  *Entries* (story `734`), listed on the card as "Store an entry in Apply for a trade account".
- **Approval:** a form's type may ask for it. What runs when an editor approves is a second
  function beside the action, run from the queue with retries:

```ts
export const applyApproved = onApproved(tradeApplication, async (entry, { site }) => {
  await site().members.register({ email: entry.values.email, name: entry.values.name })
})
```

### New form

*New form* in the back office asks for a name, a type and an action, writes the form with every field
drawn in order, and opens it in the code editor as any component opens (story `747`). The type is made
and edited in the type designer, which gains a form's field's choices, limits and condition. There is
no forms builder.

## Pitfalls

1. **Every site with a form is changed at the upgrade.** Each form file becomes a type, a form, and
   an action where it had handlers. What cannot be converted has to be named before the upgrade, not
   found after it.
2. **It breaks what a release before it promised.** `form()`, `<Form form>`, the route and the
   handlers are in use. It lands before 1.0, in one release (decision 1), so no release has both.
3. **Nobody lays out a form without code.** Pages, groups, columns and what is e-mailed to whom were
   set in the designer; after this they are a component's and an action's. Saving a form already needs
   Code.
4. **Retries were the queue's.** A handler was retried; an action runs once, in the request. E-mails and
   posts sent through `site()` are tried again (story `746`); anything else that must survive a failure
   has to be put in a job by whoever writes the action.
5. **A form that cannot be read** without running it (a name or a type worked out by code) is one the
   back office cannot list, so it is refused.
6. **A separate app** draws a form from the Delivery API and posts to the form's own address. It
   needs the type's fields served, and a way to post to an action from another origin, which
   actions lack today.
7. **Every allowed editor needs an input a visitor can use,** drawn on the public site. The
   fourteen field types and a bundle's own become property editors with a public side.
8. **Captions in every language.** A form's captions take dictionary keys today (story `293`). A form's
   type's property names take them too (story `740`).
9. **An editor's label is not a visitor's caption** where a form is drawn over an editors' type.
   An option beside the property carries the visitor's words (story `741`).
10. **Library forms** let an editor word a form and say who is e-mailed on every site, with nothing set
    up. Afterwards a site has that only once its developer makes the element.
11. **A page left open across the upgrade** posts to an address that is gone.
12. **Spam.** A flagged submission is stored today so that a site can tune its guards. It still is, and
    is judged before the developer's code runs (story `742`).
13. **Entries of a type since deleted** have no type to be drawn from, and are listed under its
    last name with what was stored.
14. **The forms designer goes,** and the type designer has to learn what a form's field needs.

## Alternatives considered

- **A forms builder** that writes a type, a template and an action. Considered twice while planning
  story `747`: one that could be opened again until someone changed a file by hand, and one that
  wrote once and kept nothing. The first has to read back what it wrote; the second does little that
  a type, an action and a start of markup do not.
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
- A multi-step or laid-out form, or one that e-mails someone, is code.
- Retries and approval are rebuilt on jobs and a second function.
- Separate apps, languages, bundles and Library forms each need a new answer.
- It is a large piece of work replacing something built and recently reworked (stories `503`,
  `527`, `542`).

## Open decisions

Each is asked when its story is planned.

1. **The release:** taken 2026-12-22. All of it ships together in 0.109.0, so before 1.0.
2. **What the builder offers:** there is none (taken 2026-12-22, story `747`).
3. **Captions:** taken 2026-12-22, the property's name, with dictionary keys in it (story `740`).
4. **A separate app:** taken 2026-12-22. The Delivery API answers every form and takes its post, for
   the action the form names (story `748`).
5. **Library forms:** taken 2026-12-23. An element type of the site's own, whose component hands the
   form each value by name (story `749`).
6. **A bundle's field and handler types:** taken 2026-12-23. A field is a kind of property for a form's
   type, with its input and its check run by the extension; a handler is a function an action calls,
   run in the background (story `750`).
7. **Spam:** taken 2026-12-22, judged before the developer's code, a flagged entry stored as today
   (story `742`).
8. **A page left open across the upgrade:** the old address answers for one release, handing the
   post to the converted form's action (proposed); or it is refused with a message to reload.
9. **The names:** `formType`, `defineForm`, `formAction`, `entry.accept()`, `entry.refuse()`,
   `site().entries.store`, `onApproved`, `<FormStep>`. `showWhen` and `equals` were taken with story
   `740`.
10. **Screens and words:** *New form*, the type designer's settings for a form's field, the Inbox's
    table and an entry (stories `744`, `745`, `747`).

## Outline of the work

| Story | What |
|---|---|
| `740` | A form's type: `formType`, `showWhen`, `sensitive`, and the check |
| `741` | A form is a component over a type and an action |
| `742` | A form's post is an action: `formAction`, the default action, accept and refuse |
| `743` | An action stores an entry in one call, from values or the posted form |
| `744` | Entries are kept by their form and shown in the Inbox in its own words |
| `745` | What runs when an entry is approved |
| `746` | What a submission does is code: e-mail, an address, a page, a job |
| `747` | New form joins a type and an action, and writes the markup |
| `748` | A separate app draws and posts a form |
| `749` | A page shows the form an editor picked, with their words around it |
| `750` | A bundle's fields and steps under the new forms |
| `751` | Existing forms are converted at the upgrade |
| `752` | The forms of before are removed |
| `753` | Forms are tested end to end, documented and walked through |
