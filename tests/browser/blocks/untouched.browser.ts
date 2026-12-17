/**
 * A page with blocks, opened and left without a change, is left without a question: the
 * editor takes nothing it fills in as it opens for an edit.
 */
import { expect, settle, signIn, test } from '../fixtures.ts'
import { BLOCK_KEYS } from './site.ts'
import { API, blockData, blocksPage, cards, edit, listValue, property } from './support.ts'

/** Languages and blocks in an order the editor does not keep them in. */
const backwards = <T extends { contentData: Array<{ key: string }>; expose: unknown[] }>(
  value: T,
): T => ({
  ...value,
  expose: [...value.contentData]
    .sort((a, b) => (a.key < b.key ? 1 : -1))
    .map((block) => ({ contentKey: block.key, culture: null, segment: null })),
})

test('a page with every kind of block is opened and left for another with no question asked', async ({
  page,
}) => {
  await signIn(page)
  const columns = blockData(BLOCK_KEYS.columns, {})
  const quotes = ['Left', 'Right'].map((text) => blockData(BLOCK_KEYS.quote, { text }))
  const inText = ['One', 'Two'].map((text) => blockData(BLOCK_KEYS.quote, { text }))
  const grid = listValue('Umbraco.BlockGrid', [columns, ...quotes])
  const item = (contentKey: string, columnSpan: number, areas: unknown[] = []) => ({
    contentKey,
    settingsKey: null,
    columnSpan,
    rowSpan: 1,
    areas,
  })
  const blocks = await blocksPage(page, {
    cards: backwards(
      listValue(
        'Umbraco.BlockList',
        ['First', 'Second', 'Third'].map((title) => blockData(BLOCK_KEYS.card, { title })),
        ['a', 'b', 'c'].map((theme) => blockData(BLOCK_KEYS.cardSettings, { theme })),
      ),
    ),
    notes: backwards(
      listValue(
        'Umbraco.BlockList',
        ['A', 'B'].map((text) => blockData(BLOCK_KEYS.note, { text })),
      ),
    ),
    layout: backwards({
      ...grid,
      layout: {
        'Umbraco.BlockGrid': [
          item(columns.key, 12, [
            { key: BLOCK_KEYS.left, items: [item(quotes[0]?.key as string, 6)] },
            { key: BLOCK_KEYS.right, items: [item(quotes[1]?.key as string, 6)] },
          ]),
        ],
      },
    }),
    hero: listValue('Umbraco.SingleBlock', [blockData(BLOCK_KEYS.card, { title: 'Hero' })]),
    body: {
      markup: inText
        .map((b) => `<umb-rte-block data-content-key="${b.key}"></umb-rte-block>`)
        .join(''),
      blocks: backwards(listValue('Umbraco.RichText', inText)),
    },
  })
  const other = await blocksPage(page, { cards: cards('Only') }, { name: 'Left for this one' })
  const versions = async () =>
    (await (await page.request.get(`${API}/document-version?documentId=${blocks.key}`)).json())
      .total

  const before = await versions()
  await edit(page, blocks.key)
  await expect(property(page, 'cards').locator('umb-block-list-entry')).toHaveCount(3)
  await expect(property(page, 'layout').locator('umb-block-grid-entry')).toHaveCount(3)
  // The editors report what they hold a moment after they are drawn.
  await page.waitForTimeout(1_000)
  await page.evaluate((to) => {
    history.pushState({}, '', to)
  }, `/crombolo/section/content/workspace/document/edit/${other.key}`)
  await settle(page)
  await expect(page.locator('umb-discard-changes-modal')).toHaveCount(0)
  await expect(page).toHaveURL(new RegExp(other.key))
  await expect(property(page, 'cards').locator('umb-block-list-entry')).toHaveCount(1)
  expect(await versions()).toBe(before)

  // A real edit still asks.
  await page.locator('#name-input input, umb-workspace-split-view input').first().fill('Renamed')
  await page.evaluate((to) => {
    history.pushState({}, '', to)
  }, `/crombolo/section/content/workspace/document/edit/${blocks.key}`)
  await expect(page.locator('umb-discard-changes-modal')).toBeVisible()
})
