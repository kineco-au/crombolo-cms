/** Story 938: pairs of operations on one of the media, one in a workspace and one in Main, then published. */
import { tryPairs } from './support/operation-pairs.ts'

tryPairs('media', 'in a workspace then in Main')
tryPairs('media', 'in Main then in a workspace')
