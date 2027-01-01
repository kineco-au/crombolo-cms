/** Story 938: pairs of operations on one of the pages, one in a workspace and one published by another. */
import { tryPairs } from './support/operation-pairs.ts'

tryPairs('pages', 'in a workspace, then published by another')
tryPairs('pages', 'published by another, then in a workspace')
