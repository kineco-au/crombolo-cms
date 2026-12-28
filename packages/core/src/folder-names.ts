/** What a folder of definitions may be called: one rule for every kind, asked where it is named. */

/** The longest name every file system the CMS runs on holds, in bytes. */
const LONGEST = 255
const REFUSED = /[/\\<>:"|?*]/
/** Controls, line separators, and what reorders or hides text; joiners stay, as some scripts need them. */
const HIDDEN = /[\p{Cc}\p{Cs}\u200b\u2028\u2029\ufeff\u200e\u200f\u202a-\u202e\u2066-\u2069]/u
/** Names Windows keeps for itself, whatever follows a dot. */
const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i

const bytes = (text: string) => new TextEncoder().encode(text).length

/** A name as a folder is given it: nothing around it, its accents written one way. */
export const folderName = (name: string): string => name.trim().normalize('NFC')

/** Why a folder can't be given a name, or undefined. */
export function folderNameProblem(name: string): string | undefined {
  if (name.trim() === '') return 'Give the folder a name.'
  if (HIDDEN.test(name)) return "A folder's name can't have hidden characters in it."
  if (REFUSED.test(name))
    return "A folder's name can't have any of these in it: / \\ < > : \" | ? *"
  if (name.startsWith('.') || name.endsWith('.'))
    return "A folder's name can't start or end with a dot."
  if (RESERVED.test(name) || name.toLowerCase() === 'node_modules')
    return `"${name}" can't be the name of a folder. Choose another.`
  if (bytes(name) > LONGEST) return 'That name is too long for a folder.'
  return undefined
}

/** A path in quotes for code: in `quote`, or in the other where the path has one in it. */
export const quotedPath = (path: string, quote: string): string => {
  const used = !path.includes(quote) ? quote : path.includes('"') ? "'" : '"'
  return `${used}${path.replaceAll(used, `\\${used}`)}${used}`
}

/** Whether two names are one folder on some computers: they differ only by case, or by how an accent is written. */
export const sameFolderName = (a: string, b: string): boolean => folded(a) === folded(b)
const folded = (name: string) => name.normalize('NFC').toLowerCase().normalize('NFC')

/** Whether code can be loaded from a folder of the name: what follows a `?` is no part of a module's path. */
export const holdsModules = (folder: string): boolean => isPathPart(folder) && !folder.includes('?')

/**
 * Whether a folder or file already there is read, by its name: anything that names one place
 * inside its folder. Wider than `folderNameProblem`, so nothing already on a site is passed over.
 */
export const isPathPart = (part: string): boolean =>
  part !== '' && part !== '.' && part !== '..' && !/[/\\\0]/.test(part) && bytes(part) <= LONGEST
