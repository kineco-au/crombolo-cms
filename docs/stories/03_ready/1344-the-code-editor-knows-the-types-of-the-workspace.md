# 1344 — The code editor knows the types of the workspace it is in

**Epic:** U — The Components tab · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** —

## Story

As somebody writing a template in a workspace, I want the editor to know the types I made there, so that what it underlines is really wrong.

## Context

Seen on 2027-01-01 on a running site, while the walkthrough *A contact form in the back office* was followed. In a new workspace:

1. A content type *Contact message* was made under **Components**, and saved.
2. A component that imports `../content-types/contactMessage.type.ts` was opened in the code editor.
3. The import was underlined as an error, and so were the type's fields. Loading the page again didn't help.
4. The workspace was published. Nothing was underlined any more.

The component saved, drew and published as it should: only the editor is wrong.

**Cause, by reading:** `GET editor-types` (`apiEditorTypes` in `packages/server/src/server.ts`) answers the types made from the site's own `schema/` and `components/` folders (`editorTypeLibs` in `editor-types.ts`), whichever workspace asks. What a workspace changed is not in those folders until it is published.

## Acceptance criteria

- [ ] In a workspace, the editor is given the types and views as that workspace has them: made, changed, renamed and deleted there.
- [ ] In Main, and in another workspace, they are not there.
- [ ] The answer's tag differs between workspaces, so that a browser doesn't keep one's types for another.
- [ ] Somebody not in the workspace isn't given its types.
- [ ] The release notes say it.

Nothing is changed by it, so nothing joins the pairs and sequences of 938.
