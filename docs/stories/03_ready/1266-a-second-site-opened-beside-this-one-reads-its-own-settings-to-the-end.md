# 1266 — A second site opened beside this one reads its own settings to the end

**Epic:** Q — A site from the command line · **Priority:** should · **Size:** L · **Release:** 0.119.0
**Depends on:** 1264

## Story

As someone who sends a workspace from one site folder to another, I want each site to use its own settings until the command ends, so that nothing one of them does late uses the other's.

## Context

`workspace push`, `workspace pull` and `workspace open --from` hold two sites open in one process, which has one environment. Story 1264 opens each site under its own settings and puts them back at each call to it. What a site goes on doing after its call has answered can still read the other's: a webhook's header written as `env:NAME`, or a site's own action or component that reads `process.env`. The recorder of 1264 saw none in its trials, which had no such webhook or action.

## Plan

1. A failing test: a second site with a webhook with an `env:` header, and with an action that reads `process.env` after it has answered.
2. The second site runs in a process of its own, started in its folder, which answers the calls the command makes to it.

- **Prompts:** none cross. The command asks everything itself, before or between calls.
- **Errors** are sent as their kind, message, hint and details, and said by the command as now.
- **Files** go across in a request and an answer as they do to a hosted site.
- **The end:** the second process ends when the command does, however that ends.
- **Cost:** only for those three commands, where the other site is a folder. A whole short command took about 0.8 s in the test container, most of it starting; this adds most of that once, and the memory of a second Bun, to be measured.
- **Which version of Crombolo:** the one that is running, as now, for both folders. The named folder's own would be better, but two versions would then talk to each other, with the care a hosted site of another release needs. That is not part of this.

## Acceptance criteria

- [ ] A webhook's `env:` header and an action's `process.env` are the named site's, whenever they are read.
- [ ] A refusal of the second site reads as it does today.
- [ ] The second process never outlives the command, stopped by Ctrl-C included.
- [ ] The time and memory it adds are measured and in the doc.
