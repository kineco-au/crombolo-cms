---
title: Release workspaces together in the back office
summary: Put several workspaces in one release, and publish them all at once.
order: 9
start: your-first-site
feature: workspaces
way: back-office
pair: release-workspaces-together
---

A release is a set of workspaces that go live together. Everything here is done in the back office, at <http://localhost:8080/crombolo>.

## Get two workspaces ready

### Let pages go under Home

Let a page sit beneath another. Open **Site**, then **Components**, and choose **Page** under **Content types**. Choose **Edit in workspace**. On **Settings**, choose **Choose** under **Allowed child node types**, pick **Page**, and choose **Choose** again. Choose **Save**. Choose **Publish** beside the workspace's name, then **Publish** on the page that opens.

> You'll see it's *Published*. A page can now go under another.

### Make the first

Open **Site**. At the end of the menu under it, choose the plus, **New workspace**. Name it *Spring menu* and choose **Create**. Open **Home**, change its title to *Our spring menu is here*, and choose **Save**.

> You'll see the page saved in *Spring menu*. The site stays as it was.

### Make the second

Make another workspace, *Opening hours*. Change the home page's title to *Open until six*, and choose **Save**. Then add a page under **Home** named *Opening hours*, and save it.

> You'll see both changes in *Opening hours*.

## Put them together

### Start a release

Open **Releases**, the last tab at the top, and choose **New release**. Name it *Spring opening*, tick *Spring menu* and *Opening hours*, and choose **Create**.

> You'll see *Spring opening*, with both workspaces in it.

> **Does a workspace need approval?** The release waits for it, and says which workspace it is waiting for.

## Resolve a conflict

### Pick a title

A conflict is when two workspaces change the same thing in different ways, such as the title of one page. It can happen when you put them in a release, or later if someone changes one of them. Changes to different parts of a page don't conflict.

Both workspaces change the home page's title, so the release says **1 conflict**. Choose **Resolve**, pick the title from *Spring menu*, and choose **Resolve**.

> You'll see the release is **Ready**. *Opening hours* now has the title you picked. If it had been approved, it would need approval again.

## Publish them

### Schedule it

Select **At a time**, give a date and time, and choose **Schedule**.

> You'll see **Scheduled**, and when it goes live. Neither workspace can be changed while it waits.

### Publish it now instead

Choose **Unschedule**. Then leave **Now** selected and choose **Publish**.

> You'll see the new title and the *Opening hours* page on the site, live together. The release is under **Published**.

> **Is one workspace running late?** Choose **Take out** beside it, and publish the rest without it.
