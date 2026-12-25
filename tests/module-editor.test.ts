/**
 * Story 812: what the one editor of Actions, Routes and Middleware does as the address changes,
 * and the path a new module is made at.
 */
import { describe, expect, test } from 'bun:test'
import { editorAfter, newModulePath } from '../packages/backoffice-host/plugin/module-model.js'

describe('the editor as the address changes', () => {
  const nothing = { path: undefined, folder: undefined }

  test('a module opens afresh, and stays as it is while the address names it', () => {
    const cart = { kind: 'module', path: 'shop/cart.ts' }
    const opened = { path: 'shop/cart.ts', fresh: true }
    expect(editorAfter(nothing, cart)).toEqual(opened)
    expect(editorAfter({ path: 'shop/pay.ts', folder: undefined }, cart)).toEqual(opened)
    expect(editorAfter({ path: undefined, folder: 'shop' }, cart)).toEqual(opened)
    expect(editorAfter({ path: 'shop/cart.ts', folder: undefined }, cart)).toBeUndefined()
  })

  test('a new one starts afresh, and keeps what is written as its folder is renamed', () => {
    const top = { kind: 'new', folder: '' }
    expect(editorAfter(nothing, top)).toEqual({ folder: '', fresh: true })
    expect(editorAfter({ path: 'cart.ts', folder: undefined }, top)).toEqual({
      folder: '',
      fresh: true,
    })
    expect(editorAfter({ path: undefined, folder: '' }, top)).toEqual({ folder: '', fresh: false })
    expect(
      editorAfter({ path: undefined, folder: 'shop' }, { kind: 'new', folder: 'store' }),
    ).toEqual({ folder: 'store', fresh: false })
  })

  test('the list, or another screen, changes nothing', () => {
    expect(editorAfter({ path: 'cart.ts', folder: undefined }, { kind: 'list' })).toBeUndefined()
    expect(editorAfter({ path: 'cart.ts', folder: undefined }, undefined)).toBeUndefined()
  })
})

test('where a new module is made', () => {
  expect(newModulePath('', 'cart')).toBe('cart.ts')
  expect(newModulePath('shop/deep', ' cart.tsx ')).toBe('shop/deep/cart.tsx')
})
