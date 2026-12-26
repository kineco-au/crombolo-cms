/** How a person with no picture is drawn, the same everywhere (story 868). Pure. */

/** Up to two initials. */
export function initials(name) {
  const words = String(name ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (words.length === 0) return '?'
  const first = [...(words[0] ?? '')][0] ?? ''
  const last = words.length > 1 ? ([...(words.at(-1) ?? '')][0] ?? '') : ''
  return `${first}${last}`.toUpperCase()
}

/** How many soft colours initials can be on; `avatarHue` picks one per name. */
export const AVATAR_HUES = 6

/** The same name always gets the same colour, so a person is recognisable down a list. */
export function avatarHue(name) {
  let hash = 0
  for (const char of String(name ?? '')) hash = (hash * 31 + char.codePointAt(0)) >>> 0
  return hash % AVATAR_HUES
}
