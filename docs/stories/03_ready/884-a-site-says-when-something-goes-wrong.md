# 884 — A site says when something goes wrong

**Epic:** M — Running at scale · **Priority:** should · **Size:** L · **Release:** 0.118.0
**Depends on:** —

## Story

As someone who looks after a site, I want to be told when something goes wrong and when it is right again, so that I needn't open Settings to find out.

## Context

Asked for by the maintainer, 2026-12-26, for Slack (`885`). Read in the code at 0.115.0: webhooks hear a workspace or release that can't be published, and a server
short of memory. Nothing is raised for a failed health check, a webhook delivery given up on or a background job that failed for good. The health
checks run only when somebody opens them or runs `crombolo health`.

## Plan

1. **One server looks,** in a job of its own, at the checks behind `crombolo health` and the Status page. Each check says how often it may be asked: five minutes unless it
   says an hour or a day.
2. **What is kept** (one migration): each check's last state, since when, and what was last said. A change is raised once it has been seen twice running, in both
   directions, so one that comes and goes isn't.
3. **Raised in the transaction** that stores the new state, so two servers can't both say it. An upgrade or a start waits ten minutes before the first look.
4. **Jobs and deliveries:** `JobRunner` and the delivery job raise theirs as they give up. More than five of a kind in ten minutes become one, with how many. A delivery
   of these events that fails raises nothing.
5. **What it says** is the check's own sentence, with nothing added. The checks are read through once for a sentence that holds a secret or an address with one.

## Acceptance criteria

- [ ] One server looks at the health checks every few minutes. A check that goes to a warning or an error, or back, raises
      `Crombolo.HealthChanged` with the check, its state and what it says.
- [ ] It is raised once for each change. One that comes and goes within a few minutes isn't raised each time.
- [ ] A check too costly to repeat is looked at less often, and the docs say how often each is.
- [ ] A background job that fails for good raises `Crombolo.JobFailed`, and a webhook delivery given up on `Crombolo.DeliveryFailed`: what it was, and why. Many
      at once raise one, with how many. A failed delivery of that event raises no other.
- [ ] None carries a secret, an answer to a form or a page's text.
- [ ] A webhook can hear each, in the back office and with `crombolo webhooks`. No new command.
- [ ] An upgrade, a restart and a server that leaves on purpose raise nothing by themselves.
- [ ] The docs say so, and that a site that is down can't say so: that needs something watching from outside. Tests on SQLite and Postgres, and release notes.
