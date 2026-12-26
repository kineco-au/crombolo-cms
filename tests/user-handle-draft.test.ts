/** Story 869: a handle typed on a user's screen is saved by its *Save*, and leaving asks first. */
import { expect, test } from 'bun:test'
import { draftOf, keepDraft } from '../packages/backoffice-host/plugin/user-handle-draft.js'

function screen() {
  const did: string[] = []
  const workspace = {
    submit: async () => {
      did.push('user')
    },
    getHasUnpersistedChanges: () => false,
    resetState: () => {
      did.push('reset')
    },
  }
  const typed = (save: () => Promise<void>) => keepDraft(workspace, { typed: 'kit', save })
  return { did, workspace, typed }
}

test('the handle is saved with the user, and until then the screen has changes', async () => {
  const { did, workspace, typed } = screen()
  typed(async () => {
    did.push('handle')
    keepDraft(workspace, undefined)
  })
  expect(draftOf(workspace)?.typed).toBe('kit')
  expect(workspace.getHasUnpersistedChanges()).toBe(true)
  await workspace.submit()
  expect(did).toEqual(['handle', 'user'])
  expect(workspace.getHasUnpersistedChanges()).toBe(false)
  await workspace.submit()
  expect(did).toEqual(['handle', 'user', 'user'])
})

test('one refused saves nothing and stays; another user opened starts without it', async () => {
  const { did, workspace, typed } = screen()
  typed(() => Promise.reject(new Error('Somebody has this one')))
  await expect(workspace.submit()).rejects.toThrow('Somebody has this one')
  expect(did).toEqual([])
  expect(draftOf(workspace)?.typed).toBe('kit')
  workspace.resetState()
  expect(draftOf(workspace)).toBeUndefined()
  expect(workspace.getHasUnpersistedChanges()).toBe(false)
})
