# 1282 — Where another site holds the members, a member is made only of what that site has

**Epic:** D — Members and identity · **Priority:** should · **Size:** M · **Release:** 0.118.0
**Depends on:** 444

## Story

As someone who looks after members on a site whose members another site holds, I want to be offered only the member types that site has, and told by name when it lacks one, so that I'm not told a type that I can see could not be found.

## Context

Reported by people who host Crombolo, 2027-01-01, on 0.117.1: seen on two sites on Postgres, the cause read from the code and not yet reproduced here.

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

## Acceptance criteria

- [ ] With two sites, a member type only A has is not offered for a new member, or is shown as not there yet with why.
- [ ] Adding a member of such a type by the API or the command is refused by name, saying which site lacks it.
- [ ] A property only A has: saving a member with a value for it is refused by name, and no value is dropped without a word.
- [ ] Once B has the type, A offers it with no restart.
- [ ] The same against a B that is 0.117.x: refused in words that name the type.
- [ ] A `crombolo` command for each: `crombolo members new` and `members update` against A are refused in the same words, with a test.
- [ ] The pairs of `938`: a member made while the two sites' member types differ is added, or the doc says why not.
- [ ] The release notes say in which releases it was so, under *Fixed*.
