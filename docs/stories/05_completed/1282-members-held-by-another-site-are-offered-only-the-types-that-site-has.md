# 1282 — Where another site holds the members, a member is made only of what that site has

**Epic:** D — Members and identity · **Priority:** should · **Size:** M · **Release:** 0.118.0
**Depends on:** 444

## Story

As someone who looks after members on a site whose members another site holds, I want to be offered only the member types that site has, and told by name when it lacks one, so that I'm not told a type that I can see could not be found.

## Context

Reported by people who host Crombolo, 2027-01-01, on 0.117.1: seen on two sites on Postgres, the cause read from the code, and reproduced here since.

A site can keep its members at another site (`444`). Member types are schema, and `createRemoteMemberPort` (`packages/server/src/members-remote.ts`) takes them to be the same on both: it validates with this site's types and sends the member to the other site. No change carries member types, so the two can differ.

1. On site A, which keeps its members at site B, a member type is made. B doesn't have it.
2. A offers the type under *Create member* and validates a member of it against its own types, then sends it to B.
3. B answers 404, "The member type could not be found." (`adapters/members.ts`). A passes that on as a member that could not be created, though A itself answers for the type.

**By the same reading, not tried:** a property added on A to a member type that B has is shown on A's member form. What B does with its value, refused or dropped without a word, is to be found out first, and a value dropped without a word is a loss to be mended here.

How a member type gets to B is not this story: it is set there by its own commands (`1256`).

## Plan

1. **Reproduce both** with two sites, as failing tests: the type B lacks, and the property B lacks.
2. **What A offers.** Where members are held elsewhere, A asks that site which member types and properties it has, and offers only those; one that only A has is shown as not there yet, with why. Asked again as the picker opens, so that a type B gains is offered without a restart.
3. **What A refuses.** Adding or saving a member that uses a type or a property the other site lacks is refused by name, in words that say it is the site holding the members that lacks it. Nothing is dropped.
4. **An older site holding the members,** which can't be asked what it has: B's refusal is put in words that name the type and where it is missing.

## Implementation

**What the property case does,** by the code: since 0.98.0 (`558`) the site holding the members never drops such a value. It throws, nothing in its member routes catches that, and it answers 500. The other site takes any 5xx for a site that is down, so the person is told "Members are kept at …, which isn't answering.", and the whole save is refused. Only a site holding members on 0.83.0 to 0.97 dropped the value without a word.

- **A site says what member types it has:** `members-held/member-types` on the remote protocol, offered as `member-types-held`, gives each type's key and its fields' aliases, its compositions' included. For an account with Members, like the rest of `members-held`.
- **What is offered:** `member-type/allowed-at-root`, which the back office asks for a new member's types each time Members opens, leaves out a type the other site lacks. Nothing is kept, so one added there is offered without a restart. Settings still lists every type. A type from a file is offered only where it says `allowAtRoot`, as before.
- **Why:** the Members section says under where its members are kept which types and fields aren't there yet (`lacking` of `members-source`). On a member's form, a line at its foot says which of its type's fields aren't there (`members-lacking-line.js`), in the same words.

**Two limits:**

- **A field the other site lacks is still on the member's form,** and can be typed in: the line at the foot of the form says it can't be filled in, and a save with a value for it is refused by name. It stays on the form as it is part of the type here, and can be used once the other site has it. Not looked at in a browser.
- **A site on 0.117.x holding the members** was tried as a site made to answer as one, not as that release itself.
- **What is refused:** `remoteMembers` (`members-remote.ts`) asks before it sends a save, so the Management API, the remote protocol, `crombolo members` and `site().members` are refused in the same words. A field left empty isn't sent and refuses nothing. The decisions are in `member-types-held.ts`, pure.
- **A site before 0.118.0 holding the members** can't be asked. Its 404 for a type is put in the same words. Its failure on a field is told from its being down by asking whether it answers, and names the fields that were filled in, as it doesn't say which.
- **A site that holds its own members** answered a value for a field its type lacks with a 500 as well. It is a 400 that names the field now.

**A `crombolo` command:** none new. `crombolo members new` and `members update` are refused in the same words, and `types list` lists a site's member types.

**The pairs of `938`:** none added. They try two operations on one site's own database. A member made while the types differ is one request to another site, which checks it again itself, in its own transaction: a type or field taken away there between the question and the save is refused there.

## Acceptance criteria

- [x] With two sites, a member type only A has is not offered for a new member, or is shown as not there yet with why.
- [x] Adding a member of such a type by the API or the command is refused by name, saying which site lacks it.
- [x] A property only A has: saving a member with a value for it is refused by name, and no value is dropped without a word.
- [x] Once B has the type, A offers it with no restart.
- [x] The same against a B that is 0.117.x: refused in words that name the type. Tried against a site made to answer as one, not against that release itself.
- [x] A `crombolo` command for each: `crombolo members new` and `members update` against A are refused in the same words, with a test.
- [x] The pairs of `938`: a member made while the two sites' member types differ is added, or the doc says why not.
- [x] The release notes say in which releases it was so, under *Fixed*.
