/** Main would not take something a publish writes: all of it is undone, and this says why. */
export class FileMergeRefused extends Error {}

/** A type taken away while items are still made of it. */
export interface TypeInUse {
  type: string
  items: Array<{ id: number; name: string }>
  /** Story 1063: they have blocks of it, and are not made of it. */
  blocks?: true
}

/** What waits in the recycle bin for a type that goes, `names` in place of how many (story 1026). */
export const typeWaitedFor = ({ items, blocks }: TypeInUse, names?: string): string => {
  const one = items.length === 1
  const who = names ?? `${items.length} ${one ? 'item' : 'items'}`
  return blocks
    ? `${who} in the recycle bin ${one ? 'has' : 'have'} blocks of it, which aren’t shown until the type is back.`
    : `${who} ${one ? 'stays' : 'stay'} in the recycle bin and can’t be restored until the type is back.`
}

/** Refused for a type still in use: said without names until it is known who reads it (story 920). */
export class TypeInUseRefused extends FileMergeRefused {
  constructor(readonly inUse: TypeInUse) {
    super(typeKept(inUse))
  }
}

/** Why a type stays, what is made of it named by `names`; counted alone without. */
export const typeKept = ({ type, items, blocks }: TypeInUse, names = ''): string =>
  `The type "${type}" is removed, but ${items.length} item(s) ${blocks ? 'have blocks' : 'are made'} of it${names && `: ${names}`}. Change or delete them first, or keep the type.`
