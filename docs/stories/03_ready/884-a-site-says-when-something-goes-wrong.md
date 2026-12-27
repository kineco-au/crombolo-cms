# 884 — A site says when something goes wrong

**Epic:** M — Running at scale · **Priority:** should · **Size:** L · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who looks after a site, I want to be told when something goes wrong and when it is right again, so that I needn't open Settings to find out.

## Context

Asked for by the maintainer, 2026-12-26, for Slack (`885`). Read in the code at 0.115.0: webhooks hear a workspace or release that can't be published, and a server
short of memory. Nothing is raised for a failed health check, a webhook delivery given up on or a background job that failed for good. The health
checks run only when somebody opens them or runs `crombolo health`.

**Found while planning,** 2026-12-27, by reading: a page's or Library item's scheduled publish that is refused is said nowhere. The job collects the
reason and does nothing with it (`packages/server/src/jobs.ts`).

**Decided** (2026-12-27):

- A message says the check's own sentence, without the raw error, which can hold a server's address. It names at most five items, then how many more.
- On the first look after an upgrade, errors are raised and warnings only recorded. A recorded warning is raised if it becomes an error, or when it is put right.

## Plan

1. **Jobs, deliveries and schedules first,** as they need no migration: each is raised as it is given up on. More than five of a kind in ten minutes become
   one, with how many. A failed delivery of one of these events raises nothing.
2. **One server looks** every five minutes, in a job of its own, at the checks behind `crombolo health`. Media storage is looked at hourly, as it writes a file each
   time; blocks, member groups and pages hidden by a route daily, as they read a lot of content.
3. **What is kept** (one migration): each check's last state, since when, and what was last said. A change is raised once it has been seen twice running, in both
   directions. After a start or an upgrade it waits ten minutes before the first look.
4. **Raised in the transaction** that stores the new state, so two servers can't both say it.
5. **Nothing twice:** memory has events of its own, so its check is left out, and deliveries given up on count only as `Crombolo.DeliveryFailed`.

## Acceptance criteria

- [ ] One server looks at the health checks every few minutes. A check that goes to a warning or an error, or back, raises
      `Crombolo.HealthChanged` with the check, its state and what it says.
- [ ] It is raised once for each change. One that comes and goes within a few minutes isn't raised each time.
- [ ] A check too costly to repeat is looked at less often, and the docs say how often each is.
- [ ] A background job that fails for good raises `Crombolo.JobFailed`, and a webhook delivery given up on `Crombolo.DeliveryFailed`: what it was, and why. Many
      at once raise one, with how many. A failed delivery of that event raises no other.
- [ ] A scheduled publish or unpublish that is refused raises `Crombolo.ScheduleFailed`: which item, in which language, and why. It is logged too.
- [ ] The first look after an upgrade raises errors and only records warnings.
- [ ] None carries a raw error, more than five names, a secret, an answer to a form or a page's text.
- [ ] A webhook can hear each, in the back office and with `crombolo webhooks`. No new command.
- [ ] An upgrade, a restart and a server that leaves on purpose raise nothing by themselves.
- [ ] The docs say so, and that a site that is down can't say so: that needs something watching from outside. They say too that
      an extension that didn't start is seen only by the server that looks. Tests on SQLite and Postgres, and release notes.
