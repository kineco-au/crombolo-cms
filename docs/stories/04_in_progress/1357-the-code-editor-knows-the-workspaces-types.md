# 1357 — The code editor knows the workspace's types

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** 392, 747, 1114

## Story

As a developer writing a template, a component or a form in a workspace, I want the code editor to know the types and components of that workspace, so that right code isn't underlined in red.

## Context

Found 2027-01-01 by following *A contact form in the back office* (`1125`): in a workspace, a new form's fields and the import of its type are underlined, though the form saves and publishes. The template Crombolo writes for a new page type has its first error before anything is typed. The underlines go once the workspace is published.

The editor asks for its types at `<backoffice>/crombolo/api/editor-types` each time one opens. The browser sends no workspace with it, and the server answers from the site's own `schema/` and `components/`, which are Main's. 0.117.1 does the same. It matters more in 0.118.0, where every type is made in a workspace (`1114`).

## Acceptance criteria

- [ ] In a workspace, the editor is given the workspace's types and components: a type only it has, a field it adds to a type Main has, and a shared component made in it.
- [ ] In Main it is given Main's, and nothing of any workspace.
- [ ] Somebody who may not use the workspace gets what the forms screen gives them there.
- [ ] A new page type's template opens in its workspace with nothing underlined.
- [ ] No `crombolo` command and no operation of an API is added.
