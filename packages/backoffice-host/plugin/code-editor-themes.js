/**
 * The code editor's colours (story 455), in the style of VS Code's Light+ and Dark+, added
 * to Umbraco's `umb-light` and `umb-dark` through the fork's `codeEditorThemes` seam, so every
 * code editor has them and follows the back office's light or dark theme. The high-contrast
 * themes are Umbraco's own. Also the colours of Tailwind's classes in a view, by kind.
 */

const LIGHT = {
  type: '267f99',
  function: '795e26',
  constant: '0070c1',
  variable: '001080',
  keyword: '0000ff',
  string: 'a31515',
  number: '098658',
  regexp: '811f3f',
  tag: '800000',
  component: '267f99',
  attribute: 'e50000',
  value: '0000ff',
  jsxBrace: '0000ff',
  template: '0000ff',
  punctuation: '383838',
  comment: '008000',
}

const DARK = {
  type: '4ec9b0',
  function: 'dcdcaa',
  constant: '4fc1ff',
  variable: '9cdcfe',
  keyword: '569cd6',
  string: 'ce9178',
  number: 'b5cea8',
  regexp: 'd16969',
  tag: '569cd6',
  component: '4ec9b0',
  attribute: '9cdcfe',
  value: 'ce9178',
  jsxBrace: '569cd6',
  template: '569cd6',
  punctuation: 'd4d4d4',
  comment: '6a9955',
}

/** The theme rules for one palette: a token, and the colour it takes. Pure. */
export function rulesFor(palette) {
  return [
    { token: 'type.identifier', foreground: palette.type },
    { token: 'identifier.function', foreground: palette.function },
    { token: 'identifier.constant', foreground: palette.constant },
    { token: 'identifier', foreground: palette.variable },
    { token: 'keyword', foreground: palette.keyword },
    { token: 'string', foreground: palette.string },
    { token: 'string.escape', foreground: palette.regexp },
    { token: 'number', foreground: palette.number },
    { token: 'regexp', foreground: palette.regexp },
    { token: 'tag', foreground: palette.tag },
    { token: 'tag.component', foreground: palette.component },
    { token: 'attribute.name', foreground: palette.attribute },
    { token: 'attribute.value', foreground: palette.value },
    { token: 'delimiter.bracket.jsx', foreground: palette.jsxBrace },
    { token: 'delimiter.bracket.template', foreground: palette.template },
    { token: 'delimiter', foreground: palette.punctuation },
    { token: 'delimiter.html', foreground: palette.punctuation },
    { token: 'comment', foreground: palette.comment, fontStyle: 'italic' },
  ]
}

/** What the fork's `codeEditorThemes` seam is answered with. */
export const CODE_EDITOR_THEMES = {
  'umb-light': { rules: rulesFor(LIGHT) },
  'umb-dark': { rules: rulesFor(DARK) },
}

/** Tailwind's classes in a view, coloured by kind, in light and dark (story 455). */
export const TAILWIND_KINDS = {
  layout: { light: '0451a5', dark: '9cdcfe' },
  color: { light: 'af00db', dark: 'c586c0' },
  type: { light: '795e26', dark: 'dcdcaa' },
  effect: { light: '098658', dark: 'b5cea8' },
  own: { light: 'cd3131', dark: 'f48771' },
  variant: { light: '6a737d', dark: '8b949e' },
}
