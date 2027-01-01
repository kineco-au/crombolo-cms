/** Story 864: the change a command's edit is recorded in; null too from a site of before it. */
export const changeField = {
  name: 'change',
  type: 'string',
  nullable: true,
  description: 'the change it is in, which `revert` takes back; null where nothing changed',
} as const
