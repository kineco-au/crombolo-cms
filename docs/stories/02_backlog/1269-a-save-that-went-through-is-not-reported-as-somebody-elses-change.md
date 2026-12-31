# 1269 — A save that went through is not reported as somebody else’s change

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** S · **Release:** 0.119.0
**Depends on:** 1263

## Story

As someone who writes pages, I want to be told that my own save went through, so that I don’t look for a colleague who changed nothing.

## Context

Found 2026-12-31 while `1263` was built. The back office sends a page’s save with the revision it was opened at (`172`). A save based on an older one is refused, 412, and the page’s editor says “Someone else changed this page after you opened it. Your changes are still here.” That is said whoever made the change, the person’s own save included.

It isn’t new. A long undo or publish on SQLite held the server and did the same, and on Postgres a save waits for the content’s lock.

**Three ways to it.** The first is read in the client’s code. The refusal in the last two was tried over HTTP on SQLite; the back office’s side of them is read.

| What the person does | What happens |
|---|---|
| Presses *Save* again while the first is waiting. The button shows that it is working, and isn’t disabled | Both are sent with the same revision. The first is saved, the second refused |
| Saves behind a proxy that gives up first and answers 502, 503 or 504 with a page of its own | *Lost connection to the server* opens and says “If you were saving, save again once you’re reconnected.” The save had gone through, so doing what it says is refused |
| Has the connection cut: the browser gives up, or the network does | The same dialog, and the same refusal |

Nothing is lost in any of them: the first save is there.

**What the server knows as it refuses.**

- **The same person:** yes. Each version keeps who saved it (`content_version.user_id`) and when. The revision sent is the newest version’s id and the newest value row’s, so the versions saved since can be read, and whether all of them are that person’s.
- **The same browser or session:** no. A version keeps no session, so a save from another tab or device of theirs looks the same.
- **The same content:** not today, but it can be worked out. The whole page is sent, and what is stored can be compared with it. That has to be by what a save would write, as a save tidies some values.
- Nothing says today that a request was sent before. The client could name each save, as an asynchronous change of the remote protocol names its job (`1257`).

## Options

For the maintainer to choose. None is decided, nor are the words.

1. **The person is told that their own save went through.** The refusal says that the page’s newest save is theirs, and the editor shows that in place of somebody else’s. They still have to open the page again to go on. It has to tell their other browser tab from this one, where the text can differ.
2. **A second save of the same content is taken as done.** Where what was sent is what the page now holds, the answer is a success with the page’s revision, and the editor goes on as if the first had been answered. Nothing is told, as nothing went wrong. A save of something else is refused as today.
3. **Both:** 2 where the content is the same, 1 where it isn’t and the newest save is the person’s.

Beside any of them: *Save* could take no second press while the first is waiting, which ends the first case; and the dialog could ask the person to look before saving again.

## Acceptance criteria

- [ ] Each of the three cases is tried, on both databases, and says nothing of somebody else.
- [ ] A page that somebody else did change is refused as it is now.
- [ ] A save of other content over one’s own newer save loses neither.
- [ ] The words are the maintainer’s choice.
