/** Story 938: pairs of operations on one of the pages, one in a workspace and one in Main, then published. */
import { tryPairs } from './support/operation-pairs.ts'

tryPairs('pages', 'in a workspace then in Main')
tryPairs('pages', 'in Main then in a workspace')
