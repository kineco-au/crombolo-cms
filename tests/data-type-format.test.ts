/** Story 630: a data type between 18.2's settings and Umbraco 19's, both ways. */
import { describe, expect, test } from 'bun:test'
import { currentDataType, type DataTypeSettings, dataTypeFor18 } from '@crombolo/core'
import { DEFAULT_DATA_TYPES } from '@crombolo/data'

type Short = [editor: string, ui: string, config: Record<string, unknown>]

const of = ([editor, ui, config]: Short): DataTypeSettings => ({
  editor: `Umbraco.${editor}`,
  editorUi: `Umb.PropertyEditorUi.${ui}`,
  config,
})

const label = (type: string, now: string): [string, Short, Short] => [
  `a label of ${type}`,
  ['Label', 'Label', { umbracoDataValueType: type }],
  [now, now, {}],
]

const CASES: Array<[string, Short, Short]> = [
  [
    'a dropdown of one',
    ['DropDown.Flexible', 'Dropdown', { multiple: false, items: ['a'] }],
    ['DropDown.Single', 'Dropdown.Single', { items: ['a'] }],
  ],
  [
    'a dropdown that says nothing',
    ['DropDown.Flexible', 'Dropdown', { items: ['a'] }],
    ['DropDown.Single', 'Dropdown.Single', { items: ['a'] }],
  ],
  [
    'a media picker of one',
    [
      'MediaPicker3',
      'MediaPicker',
      { multiple: false, filter: 'Image', validationLimit: { min: 0, max: 1 } },
    ],
    ['MediaPicker.Single', 'MediaPicker.Single', { filter: 'Image' }],
  ],
  [
    'a media picker of several',
    ['MediaPicker3', 'MediaPicker', { multiple: true, validationLimit: { max: 4 } }],
    ['MediaPicker3', 'MediaPicker', { validationLimit: { max: 4 } }],
  ],
  [
    'a link picker of one',
    ['MultiUrlPicker', 'MultiUrlPicker', { minNumber: 1, maxNumber: 1, hideAnchor: true }],
    ['UrlPicker.Single', 'UrlPicker.Single', { hideAnchor: true }],
  ],
  [
    'a link picker of several',
    ['MultiUrlPicker', 'MultiUrlPicker', { minNumber: 0, maxNumber: 3 }],
    ['MultiUrlPicker', 'MultiUrlPicker', { validationLimit: { max: 3 } }],
  ],
  [
    'a slider of one value, whose minimum of 0 is real',
    ['Slider', 'Slider', { enableRange: false, minVal: 0, maxVal: 10 }],
    ['Slider', 'Slider', { validationRange: { min: 0, max: 10 } }],
  ],
  [
    'a slider of a range',
    ['Slider', 'Slider', { enableRange: true, minVal: 1, maxVal: 0, minimumRange: 2 }],
    ['Slider.Range', 'Slider.Range', { validationRange: { min: 1 }, minimumRange: 2 }],
  ],
  [
    'a number, where 0 is no limit',
    ['Integer', 'Integer', { min: 0, max: 12 }],
    ['Integer', 'Integer', { validationRange: { max: 12 } }],
  ],
  [
    'a decimal kept as text',
    ['Decimal', 'Decimal', { min: '0.5', max: '9.5', step: '0.1' }],
    ['Decimal', 'Decimal', { validationRange: { min: 0.5, max: 9.5 }, step: '0.1' }],
  ],
  [
    'several lines of text, with no limits',
    ['MultipleTextstring', 'MultipleTextString', { min: 0, max: 0 }],
    ['MultipleTextstring', 'MultipleTextString', {}],
  ],
  [
    'a content picker of several',
    ['MultiNodeTreePicker', 'ContentPicker', { minNumber: 1, maxNumber: 2 }],
    ['MultiNodeTreePicker', 'ContentPicker', { validationLimit: { min: 1, max: 2 } }],
  ],
  [
    'a grid’s areas, what each allows left alone',
    [
      'BlockGrid',
      'BlockGrid',
      {
        blocks: [
          { areas: [{ alias: 'a', minAllowed: 0, specifiedAllowance: [{ minAllowed: 1 }] }] },
        ],
      },
    ],
    [
      'BlockGrid',
      'BlockGrid',
      {
        blocks: [
          {
            areas: [
              { alias: 'a', specifiedAllowance: [{ minAllowed: 1 }], validationLimit: { min: 0 } },
            ],
          },
        ],
      },
    ],
  ],
  label('INT', 'Label.Integer'),
  label('BIGINT', 'Label.BigInt'),
  label('DECIMAL', 'Label.Decimal'),
  label('DATE', 'Label.DateTime'),
  label('DATETIME', 'Label.DateTime'),
  label('TIME', 'Label.Time'),
  label('TEXT', 'Label.Text'),
  label('JSON', 'Label.Text'),
  label('STRING', 'Label'),
]

const OLDER = CASES.map(([, was]) => `Umbraco.${was[0]}`)

describe('a data type in Umbraco 19’s format', () => {
  test.each(CASES)('%s', (_name, was, now) => {
    const converted = currentDataType(of(was))
    expect(converted).toEqual(of(now))
    expect(currentDataType(converted)).toBe(converted)
  })

  test('reads as 18.2’s client needs it, and saves back as it was', () => {
    for (const [name, , now] of CASES) {
      const older = dataTypeFor18(of(now))
      expect(OLDER, name).toContain(older.editor)
      expect(currentDataType(older), name).toEqual(of(now))
    }
  })

  test('an editor nothing changed in, and the built-in ones, are left as they are', () => {
    const text = of(['TextBox', 'TextBox', { maxChars: 3 }])
    expect(currentDataType(text)).toBe(text)
    for (const type of DEFAULT_DATA_TYPES) {
      const own = { editor: type.editorAlias, config: type.config ?? {} }
      expect(currentDataType(own), type.alias).toBe(own)
    }
  })

  test('a screen of the site’s own is kept', () => {
    const own: DataTypeSettings = {
      editor: 'Umbraco.Slider',
      editorUi: 'My.Slider',
      config: { enableRange: true },
    }
    expect(currentDataType(own)).toEqual({
      editor: 'Umbraco.Slider.Range',
      editorUi: 'My.Slider',
      config: {},
    })
  })
})
