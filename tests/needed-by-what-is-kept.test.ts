/** What a replace keeps here that uses a definition the file lacks, and how it is said (story 1222). */
import { describe, expect, test } from 'bun:test'
import { neededHere, neededSaid } from '../packages/server/src/sites-own.ts'

const CUSTOMER = 'schema/member-types/customer.type.ts'
const SHELF = 'components/data-types/shelf.type.ts'
const OFFER = 'components/content-types/offer.type.ts'
const customer = (type: string, from = '../../components/data-types/shelf.type.ts') =>
  `import { memberType } from '@crombolo/crombolo/schema'
import { shelf } from '${from}'

export const customer = memberType({
  name: 'Customer',
  properties: { nickname: { type: ${type}, name: 'Nickname' } },
})
`
const shelf = `import { dataType } from '@crombolo/crombolo/schema'

export const shelf = dataType({ name: 'Shelf', editor: 'Umbraco.TextBox' })
`

describe('what is kept and uses what the file lacks', () => {
  for (const [what, text, stays, here, expected] of [
    [
      'named by both names',
      customer('shelf'),
      [],
      shelf,
      [{ kind: 'data type', name: 'Shelf', path: SHELF }],
    ],
    ['by its path alone where it is not here either', customer('shelf'), [], '', [{ path: SHELF }]],
    ['nothing where the file has it', customer('shelf'), [SHELF], shelf, []],
    ['nothing where it is imported and not used', customer("'text'"), [], shelf, []],
    ['nothing of a file outside the definitions', customer('shelf', '../../src/a.ts'), [], '', []],
    ['nothing of a file that is no definition', 'const = 1', [], shelf, []],
  ] as const)
    test(what, () => {
      expect(
        neededHere(
          new Map([[CUSTOMER, text]]),
          (path) => (stays as readonly string[]).includes(path),
          (path) => (path === SHELF ? here : undefined),
        ),
      ).toEqual(expected.map((needs) => ({ kind: 'member type', name: 'Customer', needs })))
    })

  test('one is a sentence, several a line each, each thing named with its kind', () => {
    const one = {
      kind: 'member type',
      name: 'Customer',
      needs: { kind: 'data type', name: 'Shelf', path: SHELF },
    }
    const offers = { kind: 'workflow', name: 'Offers', needs: { path: OFFER } }
    expect(neededSaid([], true)).toEqual([])
    expect(neededSaid([one], true)).toEqual([
      `The member type "Customer" here uses the data type "Shelf" (${SHELF}), which the file doesn't have. Change it first, or add that to the file. Nothing was changed.`,
    ])
    expect(neededSaid([one, offers], false)).toEqual([
      `The member type "Customer" here uses the data type "Shelf" (${SHELF}), which the file doesn't have.`,
      `The workflow "Offers" here uses ${OFFER}, which the file doesn't have.`,
      'Change these first, or add what they use to the file.',
    ])
  })
})
