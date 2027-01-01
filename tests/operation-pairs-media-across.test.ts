/** Story 938: pairs of operations on one of the media, one in a workspace and one published by another. */
import { tryPairs } from './support/operation-pairs.ts'

tryPairs('media', 'in a workspace, then published by another')
tryPairs('media', 'published by another, then in a workspace')
