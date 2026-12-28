/** Story 938: pairs of operations on one of the library, one in a workspace and one in Main, then published. */
import { tryPairs } from './support/operation-pairs.ts'

tryPairs('library', 'in a workspace then in Main')
tryPairs('library', 'in Main then in a workspace')
