# 1357 — The code editor knows the workspace's types

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** 392, 747, 1114

## Story

As a developer writing a template, a component or a form in a workspace, I want the code editor to know the types and components of that workspace, so that right code isn't underlined in red.

## Context

Found 2027-01-01 by following *A contact form in the back office* (`1125`): in a workspace, a new form's fields and the import of its type are underlined, though the form saves and publishes. The template Crombolo writes for a new page type has its first error before anything is typed. The underlines go once the workspace is published.

The editor asks for its types at `<backoffice>/crombolo/api/editor-types` each time one opens. The browser sends no workspace with it, and the server answers from the site's own `schema/` and `components/`, which are Main's. 0.117.1 does the same. It matters more in 0.118.0, where every type is made in a workspace (`1114`).

## Acceptance criteria

- [x] In a workspace, the editor is given the workspace's types and components: a type only it has, a field it adds to a type Main has, and a shared component made in it. `tests/editor-types.test.ts`, “a view is checked against the types and components made there”: two templates using all three are checked by `tsc` with what the workspace is served, and nothing is wrong.
- [x] In Main it is given Main's, and nothing of any workspace. The same case: Main is served neither file, and the two templates are refused there for the type, the component and the field.
- [x] Somebody who may not use the workspace gets what the forms screen gives them there. “somebody who may not use it is answered as the forms screen answers them”: the same status, 404, and the same body.
- [x] A new page type's template opens in its workspace with nothing underlined. `tests/browser/type-tabs.browser.ts`, “a type made in a workspace is known to its own template there”: a mistake typed into the new template is the one thing underlined.
- [x] No `crombolo` command and no operation of an API is added. None is added: the call the editor already made now names its workspace. So the pairs and sequences of operations (`938`) gain none.

## Implementation

- **The call.** `tsx-editors.js` sends the tab's workspace with `editor-types`. The Tailwind classes are still asked for without one.
- **The answer.** `apiEditorTypes` in `server.ts` answers inside `inDesignerPlace`, as the forms screen does (`747`), so who may use the workspace is asked in the same place. The types come from the workspace's `schema/` and `components/`, laid out for the request. `editorTypeLibs` takes the components from the workspace's own files, by path, in place of the folder. In Main it reads the folders as before. The tag that saves fetching it all again is worked out from the answer, so it differs between workspaces.
- **The tests before the fix.** The workspace was served Main's: the new type and the component were not found, the added field was refused, and somebody not in the workspace got 200. In the browser the new template had *Cannot find module './recipe….type.ts'* underlined.
- **Not tried:** a form's editor in a browser, which makes the same call as a template's; 0.117.1, whose code was read and not run.
- No migration, no setting.
