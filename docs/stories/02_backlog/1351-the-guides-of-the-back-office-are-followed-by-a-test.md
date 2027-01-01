# 1351 — The guides of the back office are followed by a test

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** L · **Release:** 0.119.0
**Depends on:** 1125, 1349

## Story

As somebody new to Crombolo, I want each step of a guide to be there on my screen, so that I am never told to choose something that isn't.

## Context

Asked by the maintainer, 2027-01-01: "Just checking we do have integration tests which cover the guide steps so the guides are tested per release?" Half of them have.

- **The command line's** are followed by `tests/integration/cli-site.integration.ts` on every push to `main`, and a guide with a command and no test fails the suite.
- **The back office's,** 16 of them (`sites/crombolo-demo/docs/walkthroughs/*-in-the-back-office.md`), have their shape tested and the code some begin with. Their steps on screen are not (`docs/testing.md`, “The walkthroughs”).

**Decided by the maintainer, 2027-01-01:** the tests are for 0.119.0. For 0.118.0, whose screens changed nearly all of them, each is followed by hand once before the release (`1125`).

## Plan

1. **One browser test for each guide,** on a new site made as “Your first site” makes it, or on a copy of the site the guide it starts from left. They share how a site is made with `cli-site.integration.ts`.
2. **The steps are written in the test,** not read out of the prose: a sentence can't be turned into clicks safely. The test names each step by its id in the guide.
3. **A guide can't fall behind its test.** Each name in bold in a step must be one the test found on the screen under that id, and each “You'll see” line has its check. A step, a name or a guide with none fails the suite, without a browser where that can be told.
4. **The steps on screen of guides of the command line,** such as “Pages and blocks”, are followed in the same way.
5. They run with the browser suite: on a push with `--browser-tests` or `--release`.

## Acceptance criteria

- [ ] Every guide of the back office is followed from its first step to its last on a new site, and what it says you'll see is there.
- [ ] A button renamed in the back office fails the test of each guide that names it, and a guide that names a button the test doesn't use fails too. Shown by one of each, made on purpose.
- [ ] A new guide of the back office with no test fails the suite.
- [ ] The Spanish names the same buttons in the same steps.
- [ ] The time it adds to the browser suite is said in `docs/testing.md`.

No command and no operation is added, so nothing joins the pairs and sequences of 938.
