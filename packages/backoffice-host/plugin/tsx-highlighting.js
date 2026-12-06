/**
 * Colours JSX in a view's code editor. monaco's TypeScript highlighting has no
 * rules for markup, so `<div className="x">` read as plain text in a TSX file;
 * `withJsx` adds them to its grammar: tags, attributes and their values, and
 * `{…}` inside markup, which is TypeScript again. A `<` right after a name is a
 * type argument, `useState<string>`, never a tag: monaco's grammar matches from
 * where it is and cannot look back, so the name and its `<` are read together. Pure.
 */

/** A name with `<` straight after it: a type argument, as in `useState<string>`. */
export const TYPE_ARGUMENTS = /([A-Za-z_$][\w$]*)(<)/
/** A tag starts at `<` and a name, or `<>` for a fragment. */
export const TAG_START = /(<)([A-Za-z_$][\w$.:-]*)(?=[\s/>])/
const FRAGMENT_START = /(<)(>)/

/** An `UPPER_CASE` name, two characters or more: a constant (story 455). */
export const CONSTANT = /[A-Z][A-Z0-9_]*[A-Z0-9](?![\w$])/
/** `function name`: the name a declaration gives a function. */
export const FUNCTION_DECLARED = /(function\*?)(\s+)([A-Za-z_$][\w$]*)/
/** A name called, or declared as a method: lower-case first, as a type is not. */
export const FUNCTION_CALLED = /[a-z_$][\w$]*(?=\s*\()/
/** A name an arrow function is given: `const go = (…) =>`, `go = async (…) =>`. */
export const FUNCTION_ASSIGNED =
  /([a-z_$][\w$]*)(\s*=\s*)(?=(?:async\s*)?(?:\([^()]*\)|[A-Za-z_$][\w$]*)\s*(?::[^=]*)?=>)/

/** A tag's token: a component, capitalised or dotted, apart from HTML's own (story 455). */
const tagToken = (next) => ({
  cases: {
    '[A-Z][\\w$.:-]*': { token: 'tag.component', ...next },
    '[\\w$:-]*\\.[\\w$.:-]*': { token: 'tag.component', ...next },
    '@default': { token: 'tag', ...next },
  },
})

/**
 * Story 455: what the grammar can tell apart beyond TypeScript's own rules, which already
 * read a capitalised name as a type: constants, functions declared, called and assigned.
 */
const NAMES = [
  [CONSTANT, 'identifier.constant'],
  [FUNCTION_DECLARED, ['keyword', '', 'identifier.function']],
  [FUNCTION_ASSIGNED, ['identifier.function', 'delimiter']],
  [FUNCTION_CALLED, { cases: { '@keywords': 'keyword', '@default': 'identifier.function' } }],
]

/**
 * monaco's TypeScript grammar, as its loader gives it, with JSX states added.
 *
 * @param {{ tokenizer: Record<string, unknown[]> } & Record<string, unknown>} language
 */
export function withJsx(language) {
  const root = language.tokenizer.root ?? []
  return {
    ...language,
    tokenizer: {
      ...language.tokenizer,
      root: [
        [
          TYPE_ARGUMENTS,
          [{ cases: { '@keywords': 'keyword', '@default': 'identifier' } }, 'delimiter.bracket'],
        ],
        [TAG_START, ['delimiter.html', tagToken({ next: '@jsxTag' })]],
        [FRAGMENT_START, ['delimiter.html', { token: 'delimiter.html', next: '@jsxChildren' }]],
        ...NAMES,
        ...root,
      ],
      // Inside an opening tag: attributes until `>` (children follow) or `/>`.
      jsxTag: [
        [/\s+/, ''],
        [/\/>/, { token: 'delimiter.html', next: '@pop' }],
        [/>/, { token: 'delimiter.html', switchTo: '@jsxChildren' }],
        [/[A-Za-z_$][\w$:-]*/, 'attribute.name'],
        [/=/, 'delimiter'],
        [/"[^"]*"/, 'attribute.value'],
        [/'[^']*'/, 'attribute.value'],
        [/\{/, { token: 'delimiter.bracket.jsx', next: '@jsxExpression' }],
      ],
      // Between an opening tag and its closing one: text, nested tags, `{…}`.
      jsxChildren: [
        // A fragment's `</>` apart: monaco fails on a group that matched nothing.
        [/(<\/)(>)/, ['delimiter.html', { token: 'delimiter.html', next: '@pop' }]],
        [
          /(<\/)([A-Za-z_$][\w$.:-]*)(>)/,
          ['delimiter.html', tagToken({}), { token: 'delimiter.html', next: '@pop' }],
        ],
        [/(<)([A-Za-z_$][\w$.:-]*)/, ['delimiter.html', tagToken({ next: '@jsxTag' })]],
        [/(<)(>)/, ['delimiter.html', { token: 'delimiter.html', next: '@jsxChildren' }]],
        [/\{/, { token: 'delimiter.bracket.jsx', next: '@jsxExpression' }],
        [/[^<{]+/, ''],
      ],
      // TypeScript inside `{…}`, which may hold markup of its own.
      jsxExpression: [
        [/\{/, { token: 'delimiter.bracket', next: '@jsxNested' }],
        [/\}/, { token: 'delimiter.bracket.jsx', next: '@pop' }],
        { include: '@root' },
      ],
      // Braces inside an expression in markup: an object, a block. Plain brackets.
      jsxNested: [
        [/\{/, { token: 'delimiter.bracket', next: '@jsxNested' }],
        [/\}/, { token: 'delimiter.bracket', next: '@pop' }],
        { include: '@root' },
      ],
      // Story 455: a template string's `${…}`, its braces apart from the string's text.
      ...(language.tokenizer.string_backtick
        ? {
            string_backtick: [
              [/\$\{/, { token: 'delimiter.bracket.template', next: '@templateExpression' }],
              ...language.tokenizer.string_backtick.filter(
                (rule) => !(Array.isArray(rule) && String(rule[0]) === String(/\$\{/)),
              ),
            ],
            templateExpression: [
              [/\{/, { token: 'delimiter.bracket', next: '@jsxNested' }],
              [/\}/, { token: 'delimiter.bracket.template', next: '@pop' }],
              { include: '@root' },
            ],
          }
        : {}),
    },
  }
}

/**
 * Puts JSX into monaco's `typescript` grammar, once. monaco sets the grammar when
 * a language is first used, so it is used first, and ours goes in after it.
 */
export async function highlightJsx(monaco) {
  const typescript = monaco.languages.getLanguages().find((l) => l.id === 'typescript')
  if (!typescript?.loader) return false
  monaco.editor.createModel('', 'typescript').dispose()
  const { language } = await typescript.loader()
  // Let monaco's own registration, queued by the model above, land first.
  await new Promise((resolve) => setTimeout(resolve, 0))
  monaco.languages.setMonarchTokensProvider('typescript', withJsx(language))
  return true
}
