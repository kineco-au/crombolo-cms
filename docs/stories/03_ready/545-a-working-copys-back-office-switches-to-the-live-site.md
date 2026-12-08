# 545 — A working copy's back office switches to the live site

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** L
**Depends on:** 389, 444, 461, 542

## Story

As someone who makes content on one site and serves it from another, I want the back
office where I work to show the live site as a second side I switch to, so that what is
held on the live site is in one clearly marked place and I never mistake it for the
site I am editing.

## Context

A working copy already reaches the live site for two things, each from inside its own
sections:

- **Members** (444): the Members section lists the source's members, live.
- **Form entries** (542): Approvals lists the source's entries, with the site's own
  under "Sent here".

Both look like the working copy's own data and are not. They are outside every workspace,
they take effect on the live site at once, and they fail when the live site is not
answering, each list in its own way. Everything else in the same header waits for a
change to be applied. Nothing on screen says which is which.

## Decided (2026-12-08)

1. **Two sides, one switcher.** Where a site names its live site, the header carries a
   switcher with two entries: this site, and the live site. Each side has its own list of
   sections. The back office stays at this site's address and session throughout: the
   live side is this site's server reading the live site as its client, as 444 and 542
   do. Nobody signs in to the live site.
2. **Each side has its own colour.** The live side's header and section bar use a second
   set of header tokens, dark where this side's are light, so the side is told from the
   whole frame and not from a label alone.
3. **A section may be on both sides,** holding each side's own data, because the two can
   and will differ: Content and Media (546), the inbox (547), the site's own tables (549).
   A section is never on one side showing the other side's data.
4. **Members are on the live side only** where `members.source` is set. This side has no
   Members section; a picker that needs member groups (page visibility, previewing as a
   group) still reads the source's.
5. **Nothing on the live side is in a workspace.** The workspace picker is not shown
   there, and a line under the header says that what is changed there takes effect at
   once, and that pages, media and settings are changed on this side.
6. **One page when the live site is not answering.** The switcher shows its state. Opening
   the live side while it does not answer within the time limit (461) shows one page
   saying so, with the reason where one is given and Try again, in place of each section
   failing by itself. Opening the page never wakes or starts the live site.
7. **A place between the two entries for an extension.** An extension can render a short
   label and a link between the switcher's two entries, for what is waiting to pass from
   this site to the live one (a count, say). Without one, nothing is shown there.

## Shape

- **Naming the live site.** One setting names it and the client this site signs in as.
  `members.source` and `forms.entriesSource` take their address and client from it where
  they are not set themselves. Each side's name on the switcher is a setting too, with
  "This site" and "Live site" as defaults. To be settled here: the setting's name, and
  whether the two existing settings stay or become aliases.
- **The switcher** is in the header beside the logo, a real navigation control: each
  entry is a link, the current one marked for assistive technology, and the live entry
  carries the live site's state as text beside a mark.
- **Sections declare their side.** A section's manifest says which side it is on: this
  side (the default), the live side, or both. An extension's section can be on either.
  Old addresses of a section that moved sides open it on its new side.
- **Users** stay on this side, as 389 has them: read-only where the site's users are
  managed elsewhere, linking to `users.managedAt`.
- **Permissions** are this site's, as in 444 and 542. A person sees the switcher only
  where they may open at least one section on the live side.
- **The state of the live site** is read with a light call under the time limit, and an
  extension can supply the reason it is not answering (updating, restoring, asleep) and
  an action to offer beside Try again.
- **Without a live site named** the back office is exactly as it is today.

## Acceptance criteria

- [ ] With a live site named, the header shows the switcher; without one it does not.
- [ ] Each side lists only its own sections, and the live side's frame is in its own
      colours, in light and dark themes, meeting contrast.
- [ ] Members is on the live side only, and pickers on this side still list the source's
      member groups.
- [ ] The live side shows no workspace picker, and says that changes there take effect
      at once.
- [ ] A live site that does not answer gives one page with the reason where given, and
      opening it sends the live site nothing that would start it.
- [ ] An extension renders a label and link between the switcher's entries, and a
      section on either side.
- [ ] Old addresses of Members open it on the live side.
- [ ] `docs/` says how to name the live site and what each side holds. Check and tests
      are clean.
