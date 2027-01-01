# 1310 — A file made in a workspace goes in a folder that is there

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** 1119

## Story

As someone who makes a stylesheet, a script or another file over the API in a workspace, I want to be told when the folder I name isn't there, so that a misspelt folder isn't made without a word.

## Context

**What a person does.** A program asks for `a.css` in `/nowhere`, a folder that the site doesn't have. In a workspace it is made (201). In Main, until 0.117.1, it was refused: 404, *Parent not found*. Since `1119` every such file is made in a workspace, so nobody gets that refusal any more.

**What happens at the publish.** The file goes live, with its folder. Nothing is lost. What is wrong is that a slip in the folder's name makes a second folder that nobody asked for.

The back office doesn't do this, as it offers only folders that are there.

**It was seen and left before.** `1166`, 5: "Left as it is: making the folder is what the back office does for a type." `docs/workspaces.md` says so, under what differs in a workspace, and `tests/types-in-a-workspace.test.ts` holds it ("a stylesheet made there in a folder that isn't is made with it"). A folder by itself can't be made in a workspace, as it has no file to hold: *An empty folder is made in Main.* So a new folder and its first file in one workspace are made this way today.

## To be decided by the maintainer

- **A. Leave it, as `1166` has it (recommended),** and close this story. *For:* it is the one way to make a new folder with its first file in a workspace. Refusing it sends the program to Main for the folder first, which is there at once and not at the publish. *Against:* the slip goes unseen, but the file is in the list of changes, by its whole path.
- **B. Refuse it.** Provisional words: *There is no folder "/nowhere". Make it first, or choose one that is there.* *For:* as it was in Main. *Against:* takes away what A has; anything that makes files in new folders, such as a program, a command or an extension, has to make the folder in Main first.

## Acceptance criteria

For B. With A there is nothing to build.

- [ ] A stylesheet, a script, a component and a template made in a workspace in a folder that neither it nor Main has is refused with 404, naming the folder, and nothing is made. A failing test first.
- [ ] One made in a folder that only the workspace has, by another file in it, is taken, and so is one in an empty folder of Main's.
- [ ] A type is made in a folder that isn't there as before, and so is a file that an import or a change brings.
- [ ] `docs/workspaces.md` and the release notes.
