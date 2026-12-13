/**
 * What browser code may import from `@crombolo/crombolo` besides React's mount
 * (story 572): an `<Island>` module's server actions, revived as functions.
 */
export {
  type ClientAction,
  clientAction,
  reviveActions,
} from '@crombolo/common'
