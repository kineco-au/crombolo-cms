# 1336 — Every link in the back office has a colour of its own

**Epic:** C — The backoffice, end to end · **Priority:** could · **Size:** S · **Release:** 0.119.0
**Depends on:** —

## Story

As somebody using the back office in Dark, I want to read every link, so that I can find where it goes.

## Context

A link on one of Crombolo's own screens takes no colour from the theme unless the screen's styles give it one. Without, the browser draws it in its own dark blue, which can't be read in Dark. `1332` mended the three links whose screens had the class for it.

These have links and no rule that colours them, in `packages/backoffice-host/plugin/`. They were found by reading the code on 2027-01-01, and none has been seen to fail: the accessibility sweeps pass, so they either show no such link or show one that can be read.

| File | The link |
|---|---|
| `audit-dashboard.js` | the item an entry is about |
| `changes-dashboard.js` | the item a finding is about |
| `commerce-dashboard.js`, `commerce/picker-parts.js` | the pages a product is used on |
| `content-locked-info.js` | *Edit it there* |
| `page-sharing-info.js` | the options, and the files |
| `file-body.js` | *Open it*, for a file that was uploaded |
| `schema-transfer.js` | *Review it in Upgrades and imports* |
| `members-managed-table.js` | the member's name |
| `workflow-designer.js` | the number in progress |
| `extension-screen.js` | a link in an extension's table |
| `bundles-signature.js` | the signature's links, where *Installed* shows them |

## Acceptance criteria

- [ ] The accessibility sweeps open a screen that shows each of these links, so that a fault would be seen. What they find before the mend is said here.
- [ ] Each has a colour that can be read in Light, Dark and High contrast. One shared rule is better than one in each file, if the plugin has a place for it.
- [ ] The sweeps pass in all three.
- [ ] The release notes say it.

No operation is added or changed, so nothing joins the pairs and sequences of 938.
