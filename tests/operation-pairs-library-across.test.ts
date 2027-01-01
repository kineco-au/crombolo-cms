/** Story 938: pairs of operations on one of the library, one in a workspace and one published by another. */
import { tryPairs } from './support/operation-pairs.ts'

tryPairs('library', 'in a workspace, then published by another')
tryPairs('library', 'published by another, then in a workspace')
