# 455 — Code that reads as it does in a developer's editor

**Epic:** O — Building a site · **Priority:** could · **Size:** M
**Depends on:** 452

## Story

As someone editing a site's views and components in the back office, I want the code
coloured as richly as in my own editor, so that I can tell a type from a value, a
component from a tag, and one kind of Tailwind class from another at a glance.

## Context

The back office's code editors are Monaco. The plugin adds JSX to Monaco's TypeScript
grammar (`tsx-highlighting.js`), so views, partials and components show keywords,
strings, tags, attributes and comments in colour. Everything else (identifiers, types,
function names, components, numbers, punctuation) is plain, because the editors use the
plain themes Umbraco's code editor defines (`umb-light` and `umb-dark`, chosen by the
back office's theme). Story 452 gave the editor Tailwind's class list for completion and
hover; class names in a string are still coloured as plain string.

## Decided (2026-11-28)

All three in one story:

1. **A fuller theme.** A palette in the style of VS Code's, tuned to the back office's
   colours, in light and dark:
   - distinct colours for types, functions, variables, constants and parameters;
   - components, `<Layout>`, distinct from HTML tags, `<div>`;
   - attribute names, attribute values and the braces around an expression;
   - numbers, regular expressions, template strings and their `${…}`;
   - punctuation and operators.
2. **Highlighting by meaning.** Monaco's TypeScript service classifies each name: a type,
   an interface, a class, a function, a parameter, a property, a read-only constant, a
   value imported from a module. The editor colours by that classification on top of the
   grammar, as VS Code's semantic highlighting does, so `PageProps` and `props` differ
   even where the grammar can't tell.
3. **Tailwind classes in strings.** Inside `class`/`className` values and `clsx`/`cn`
   calls, each class is coloured by its kind: layout (`flex`, `grid`, spacing, sizing),
   colour (`bg-*`, `text-*` colours), type, effects, and the site's own `@utility` and
   `@theme` classes. Variants (`md:`, `hover:`, `dark:`) are coloured apart from the
   class. A colour class has a small swatch beside it. An unknown class keeps the string's
   colour.

## The design

- **The theme:** the plugin defines its own themes through Monaco's
  `editor.defineTheme` (Monaco's own API, not a runtime patch of Umbraco). It applies
  them where the editor follows the back office's light or dark theme, so a theme switch
  changes the editor too. If Umbraco's code editor doesn't let the plugin choose the
  theme, that is a small seam in the fork (`umbCromboloHooks`), like the others.
- **By meaning:** a semantic tokens provider on the `typescript` language, registered by
  `tsx-editors.js` through the `viewEditor` seam. It asks Monaco's TypeScript worker for
  its encoded semantic classifications (`getEncodedSemanticClassifications`) and maps
  them to token types and modifiers the theme colours. `'semanticHighlighting.enabled':
  true` is set on view editors only.
- **Tailwind classes:** decorations (`deltaDecorations`) rather than grammar, because
  only the class list knows what a class is. The pure "where are the classes in this
  text" function from 452 finds them; each is classed by the CSS properties it sets, from
  452's class list. Colour classes get an inline swatch (`before` content). Decorations are
  refreshed as the text changes, debounced, and only for what is visible.
- **Off with Tailwind:** with `styles.tailwind: false`, part 3 does nothing.

## Planned (2026-11-30)

### Decisions

- **No highlighting by meaning (part 2 dropped).** Monaco's TypeScript worker, as
  vendored, doesn't expose `getEncodedSemanticClassifications`. Its custom-worker hook
  (`customWorkerPath`) needs `importScripts`, which the back office's module workers don't
  have. Patching the worker or running a second TypeScript were both turned down. The
  grammar tells apart what it can, below; a type and a value of the same spelling style
  look alike where it can't. A future story can revisit it if monaco exposes the call.
- **The palette is Umbraco's `umb-light` and `umb-dark`, made fuller, through a seam in
  the fork.** Umbraco's code editor defines its themes from its own objects each time an
  editor is made (`UmbCodeEditorController.#registerThemes`), and they aren't exported.
  So the fork's registration merges `umbCromboloHooks.codeEditorThemes?.()` over them, as
  the other seams do (story 235). Every code editor then gets the palette and keeps
  following the back office's light or dark theme: views, partials, stylesheets, scripts,
  and the bundle editor's code. The high-contrast themes stay Umbraco's.

### Plan

1. **The fork seam** (`vendor/umbraco-client`, branch `umbraco/crombolo`):
   - In `code-editor.controller.ts`, `#registerThemes` defines each theme as
     `{ ...theme, ...overrides[name], rules: [...theme.rules,
     ...(overrides[name]?.rules ?? [])], colors: { ...theme.colors,
     ...overrides[name]?.colors } }`. The overrides are `umbCromboloHooks.codeEditorThemes?.()
     ?? {}`.
   - The hook is declared beside the others, typed.
   - Then `bun run fork:pin`, `fork:build` and `vendor:backoffice`; `UMBRACO_CLIENT`
     moves.
   - `docs/backoffice-hosting.md` lists the seam.
2. **The grammar, fuller** (`tsx-highlighting.js`, `withJsx`, still pure). These tokens
   are added to monaco's TypeScript grammar and the JSX states:
   - `type.identifier` for a capitalised name after `:`, `<`, `extends`, `implements`,
     `type`, `interface`, `as` or `satisfies`, and for type arguments;
   - `identifier.function` for a name followed by `(`, after `function`, or before `= (`
     or `= async (`;
   - `identifier.constant` for an `UPPER_CASE` name;
   - `tag.component` for a capitalised or dotted tag (`<Layout>`, `<Form.Field>`), apart
     from `tag`, which is HTML;
   - `attribute.name`, `attribute.value` and `delimiter.bracket.jsx` for the `{` and `}`
     around an expression in markup;
   - `string.template` and `delimiter.bracket.template` for `${` and `}`;
   - `number`, `regexp`, `operator` and `delimiter`, as monaco's grammar already gives
     them, coloured now.
3. **The palette** (`code-editor-themes.js`, new): `umb-light` and `umb-dark` rules for
   each token above, in the style of VS Code's Light+ and Dark+, with these colours on
   the back office's editor background:
   - types: teal;
   - functions: yellow or brown;
   - constants: blue;
   - components: teal, HTML tags: blue;
   - attribute names: light blue, attribute values: orange;
   - numbers: green;
   - regular expressions: red;
   - punctuation: grey.

   `tsx-editors.js`'s `onInit` answers `codeEditorThemes` with the palette. CSS, JSON and
   other languages keep monaco's own tokens, which the same rules colour where they
   match, `number` and `string` included.
4. **Tailwind classes** (`tailwind-classes-highlight.js`, new and pure, with the wiring
   in `tsx-editors.js`):
   - **The site's own classes:** the class list marks them. The server's
     `designSystemList` (`tailwind.ts`) also loads a design system from Tailwind's own
     stylesheet alone, cached per Tailwind version, and marks each class it lacks with a
     fourth entry, `own`. Those are a site's `@utility` classes, and those its `@theme`
     names make, such as `bg-brand`. 452's client reads the first three entries and is
     unchanged.
   - **Kinds** (`classKind(css, own)`), from the properties a class's CSS sets:
     - `own` first;
     - `color`: `color`, `background-color`, `border-color`, `fill`, `stroke`,
       `outline-color`, `--tw-ring-color`, and the like;
     - `type`: `font-*`, `line-height`, `letter-spacing`, `text-align`,
       `text-decoration*`, `text-transform`, `white-space`;
     - `layout`: `display`, `position`, `inset*`, `margin*`, `padding*`, `width`,
       `height`, `min-*`, `max-*`, `gap`, `flex*`, `grid*`, `order`, `place-*`, `align-*`,
       `justify-*`, `overflow*`, `z-index`;
     - `effect`: everything else.
   - **Where the classes are:** `classesIn(text, from, to)` uses 452's
     `classStringAt`/`lex` to find each class string in a range, and splits it into
     classes with `splitVariants`. That gives `{ start, end, variantsEnd, kind }` for each
     class the list knows; an unknown class gives none.
   - **Decorations:** each class is decorated (`createDecorationsCollection`). Its variants
     (`md:hover:`) get `crombolo-tw-variant` and the class gets `crombolo-tw-<kind>`, with
     the colours in the palette's light and dark. A colour class gets a swatch,
     `before: { content: ' ', inlineClassName }`. Each colour is a class made once per
     colour in a stylesheet the plugin adds, since monaco's `before` takes a class, not a
     style.
   - **Speed:** the visible ranges plus 50 lines either side, refreshed 150 ms after the
     text changes or the view scrolls. Never with Tailwind off: `classes` is undefined,
     as for completion.
5. **Tests:**
   - **`tests/tsx-highlighting.test.ts`:** tokenising with the grammar gives `type.identifier`,
     `identifier.function`, `identifier.constant`, `tag.component` versus `tag`, the JSX
     braces and a template string's `${`. Monarch runs here through the grammar alone, as
     the tests of 452's grammar do, or is checked by its rules where it can't.
   - **`tests/tailwind-highlight.test.ts`:** `classKind` for each kind, and `own` first;
     `classesIn` across `className="…"`, `className={clsx(…)}`, `cn(…)` and a template
     string, with variants apart and an unknown class left alone.
   - **`tests/tailwind.test.ts`:** a site's `@utility` and `@theme` classes marked `own`, and
     none of Tailwind's own.
   - **Browser journey** (`tests/browser/…`): a view in the template editor shows a type, a
     component, a tag and a colour class each in its own colour, and the swatch, read from
     the editor's computed styles. Switching the back office to dark changes them.
6. **Docs:** `docs/writing-components.md` (editing in the back office: the colours and the
   classes), `docs/backoffice-hosting.md` (the seam), and the release notes.

## Acceptance criteria

- [x] **The theme:** in a view, types, functions, constants, components, HTML tags,
      attribute names and values, the braces around an expression, numbers, regular
      expressions, template strings and punctuation each have their own colour, in light
      and dark, in every code editor. Switching the back office's theme switches the
      editor's; the high-contrast themes are Umbraco's.
- [x] **Tailwind classes:** in `className` values and `clsx`/`cn` calls, layout, colour,
      type, effect and the site's own utilities are coloured by kind, variants apart, colour
      classes with a swatch; an unknown class keeps the string's colour; none of it with
      Tailwind off.
- [x] **Speed:** typing in a 1,000-line view stays smooth (decorations debounced, visible
      range only).
- [x] **Tests:** the grammar's tokens and the classing of a Tailwind class by kind, as pure
      functions; the site's own classes marked by the server; a browser journey: a view
      opened in the template editor shows a type, a component and a colour class each with
      its colour, and the swatch.
- [x] **Docs:** `docs/writing-components.md` (editing in the back office), the seam in
      `docs/backoffice-hosting.md`, and the release notes.

## Implementation

- **The seam** (fork commit `234a7cac`, branch `umbraco/crombolo`):
  - `UmbCromboloHooks.codeEditorThemes()` answers a theme's additions by name, rules and
    colours.
  - `UmbCodeEditorController.#registerThemes` merges them over Umbraco's own each time it
    defines its themes.
  - `UMBRACO_CLIENT` pins the commit, and `vendor:backoffice` rebuilt `dist`.
- **The palette** (`plugin/code-editor-themes.js`): `rulesFor` gives the tokens colours in
  the style of Light+ and Dark+. `CODE_EDITOR_THEMES` is the seam's answer, given in
  `tsx-editors.js`'s hooks. `TAILWIND_KINDS` holds the class colours, light and dark.
- **The grammar** (`tsx-highlighting.js`):
  - `NAMES`, after the type-argument and tag rules: `identifier.constant` (`CONSTANT`),
    and `identifier.function` for a name declared, assigned an arrow function, or called
    (keywords excepted).
  - `tag.component` for a capitalised or dotted tag, in opening and closing tags.
  - `delimiter.bracket.jsx` for the braces around an expression in markup; braces inside
    one are plain (`jsxNested`).
  - `delimiter.bracket.template` for a template string's `${` and its `}`
    (`templateExpression`), replacing monaco's own `${` rule.
  - A capitalised name was already `type.identifier` in monaco's grammar.
- **Tailwind's classes:**
  - **Kinds** (`plugin/tailwind-classes-highlight.js`): `classKind` from the properties a
    class's CSS sets: own, then colour, type, layout, else effect.
  - **Where they are:** `classStringsIn` finds class strings in a stretch of text, and
    `classesIn` gives each known class's offsets, its variants' end, its kind and its
    colour.
  - **Decorations** (`tsx-editors.js`'s `colourClasses`): the visible ranges plus 50 lines
    either side, again 150 ms after a change or a scroll. The styles go in the editor's
    shadow root, with a swatch class made once per colour.
  - **The site's own** (`tailwind.ts`): the class list's fourth entry is `true` for a
    class Tailwind's own stylesheet alone doesn't make. That is read once per process.
    `indexClassList` keeps it as `own`.
- **Tests:**
  - `tests/tsx-highlighting.test.ts`: constants, functions declared, called and assigned;
    components apart from tags; JSX braces; a template string's `${`.
  - `tests/tailwind-highlight.test.ts`: kinds, the class strings found, variants apart, an
    unknown class left out, a stretch.
  - `tests/tailwind.test.ts`: the site's `@theme` and `@utility` classes marked own, a
    colour of its own keeping its swatch.
  - Browser (`settings.browser.ts`): the grammar's tokens; a type and a variable in
    different colours; a layout class and a colour class in different colours; the swatch
    and a variant.
- **Docs:** `docs/writing-components.md` ("Editing in the back office"),
  `docs/backoffice-hosting.md` (the seam, and the colours), the release notes.

### Changed from the plan

- **No `identifier.constant` from `const` alone, and no parameters,** as planned: the
  grammar reads names, not declarations.
- **The fork commit lands on `umbraco/crombolo`** with this story, pushed beside `main`.
