/** Main would not take something a publish writes: all of it is undone, and this says why. */
export class FileMergeRefused extends Error {}

/** A type taken away while items are still made of it. */
export interface TypeInUse {
  type: string
  items: Array<{ id: number; name: string }>
}

/** Refused for a type still in use: said without names until it is known who reads it (story 920). */
export class TypeInUseRefused extends FileMergeRefused {
  constructor(readonly inUse: TypeInUse) {
    super(typeKept(inUse))
  }
}

/** Why a type stays, what is made of it named by `names`; counted alone without. */
export const typeKept = ({ type, items }: TypeInUse, names = ''): string =>
  `The type "${type}" is removed, but ${items.length} item(s) are made of it${names && `: ${names}`}. Change or delete them first, or keep the type.`
