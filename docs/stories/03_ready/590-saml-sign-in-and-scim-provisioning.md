# 590 — SAML sign-in and SCIM provisioning

**Epic:** D — Members and identity · **Priority:** could · **Size:** L
**Depends on:** 031

## Story

As an organisation's IT administrator, I want back-office users to sign in through our
identity provider with SAML, and to be created, changed and removed by it through SCIM,
so that access to the CMS follows our directory and ends when someone leaves.

## Context

A gap against other systems, noted 2026-12-15 from general knowledge of them: larger
organisations often require SAML and SCIM, and commercial systems list both.

**What we have.** External identity providers for users and members over OIDC and OAuth
(story `031`), an Entra settings bundle, two-factor sign-in, and user groups that API
clients can define from outside the site (`CROMBOLO_GROUPS_MANAGED_BY`). No SAML and no
SCIM in the code, checked 2026-12-15.

Most identity providers that speak SAML also speak OIDC, which we have, so SCIM may be
the part that matters more: without it, a person removed from the directory keeps their
account here until someone removes it.

## Decisions

Open, to be asked one at a time before building:

1. **Both, or SCIM alone,** given OIDC covers sign-in for most providers.
2. **In core or an extension,** as the Entra bundle is.
3. **Members as well as users,** or back-office users only.

## Acceptance criteria

- [ ] SCIM: an identity provider with a token of its own creates, updates, disables and
      removes users, and sets their groups; a user it disables is signed out everywhere.
- [ ] A user provisioned this way is changed only by what provisioned it, as a
      provisioned member is (story `445`).
- [ ] SAML, if built: a user signs in through the provider, is matched or created by the
      rules `031` has for OIDC, and a signature or audience that does not hold is refused.
- [ ] Every change SCIM makes is in the audit log, named as the provider's.
- [ ] Every operation is a `crombolo` command too, here and with `--profile`, with
      `-o json`: `users provisioning status` says whether SCIM is on, by which provider,
      and when it last wrote; `users provisioning token new|list|revoke` for the
      provider's token; `users show` and `users list` say who provisioned a user; and
      the SAML provider is listed and checked with the commands identity providers have.
- [ ] Each command is in the CLI reference (`bun run cli:spec`), and a test runs each one
      against a running site, its refusals and exit codes included.
- [ ] It is tested against stand-ins of the protocols, and tried against one real
      provider before the story closes.
- [ ] `docs/configuration.md` and `docs/operations.md` say how to connect one.
