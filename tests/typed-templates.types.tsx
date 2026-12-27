/**
 * Story 499: a template is typed from its type's definition. Nothing here runs;
 * `tsc --noEmit` (in `bun run check`) is the test.
 */
import type {
  BlockListValue,
  BlockProps,
  MediaWithCrops,
  PageProps,
  PublishedContent,
} from '@crombolo/crombolo'
import {
  blockType,
  composition,
  dataType,
  mediaPicker,
  menuItem,
  pageType,
  richtext,
  seoFields,
  tags,
  textstring,
  trueFalse,
} from '@crombolo/crombolo/schema'

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false
const same = <A, B>(_same: Equal<A, B>) => {}

const hero = blockType({
  name: 'Hero',
  properties: { heading: { type: textstring, name: 'Heading', mandatory: true } },
})
const tone = blockType({ name: 'Tone', properties: { dark: { type: trueFalse, name: 'Dark' } } })
const quote = blockType({ name: 'Quote', properties: { body: { type: richtext, name: 'Body' } } })

const sections = dataType({
  name: 'Sections',
  editor: 'Umbraco.BlockList',
  blocks: [{ element: hero, settings: tone }, { element: quote }],
})
const onePicture = dataType({
  name: 'One picture',
  editor: 'Umbraco.MediaPicker3',
  config: { multiple: false },
})
const stars = dataType<1 | 2 | 3>({ name: 'Stars', editor: 'Acme.Stars' })
const mystery = dataType({ name: 'Mystery', editor: 'Acme.Mystery' })

/** Story 904: a block type of another, and of one that ships, has their properties. */
const quotedHero = blockType({
  name: 'Quoted hero',
  compositions: [hero, menuItem],
  properties: { source: { type: textstring, name: 'Source' } },
})
export function Quoted({ content }: BlockProps<typeof quotedHero>) {
  same<Parameters<typeof content.value>[0], 'heading' | 'link' | 'label' | 'children' | 'source'>(
    true,
  )
  // @ts-expect-error none of them has it
  content.value('title')
}

const byline = composition({
  name: 'Byline',
  properties: { author: { type: textstring, name: 'Author' } },
})

const blogPost = pageType({
  name: 'Blog post',
  compositions: [byline, seoFields],
  properties: { title: { type: textstring, name: 'Title', mandatory: true } },
  tabs: [
    {
      name: 'Content',
      properties: {
        tags: { type: tags, name: 'Tags' },
        picture: { type: onePicture, name: 'Picture' },
        gallery: { type: mediaPicker, name: 'Gallery' },
      },
      groups: [{ name: 'More', properties: { sections: { type: sections, name: 'Sections' } } }],
    },
  ],
  groups: [
    {
      name: 'Rating',
      properties: {
        stars: { type: stars, name: 'Stars' },
        mystery: { type: mystery, name: 'Mystery' },
      },
    },
  ],
})

export function Template({ model }: PageProps<typeof blogPost>) {
  same<typeof title, string>(true)
  const title = model.value('title')
  same<typeof tagged, string[] | undefined>(true)
  const tagged = model.value('tags')
  same<typeof picture, Promise<MediaWithCrops | null> | undefined>(true)
  const picture = model.value('picture')
  same<typeof author, string | undefined>(true)
  const author = model.value('author')
  same<typeof seoTitle, string | undefined>(true)
  const seoTitle = model.value('seoTitle')
  same<typeof starred, 1 | 2 | 3 | undefined>(true)
  const starred = model.value('stars')
  same<typeof unknownValue, unknown>(true)
  const unknownValue = model.value('mystery')

  const blocks = model.value('sections')
  if (blocks)
    for (const block of blocks) {
      // Each block's content takes its own type's aliases.
      same<Parameters<(typeof block.content)['value']>[0], 'body' | 'heading'>(true)
      same<ReturnType<NonNullable<typeof block.settings>['value']>, boolean | undefined>(true)
    }
  same<NonNullable<typeof blocks> extends BlockListValue<infer _Item> ? true : false, true>(true)

  // @ts-expect-error the type has no such property
  model.value('titel')
  // @ts-expect-error nor does text() take one
  model.text('subtitle')
  return title
}

/** A typed page fits where any page is taken, and a partial asks for properties alone. */
export function Partial({ model }: PageProps<{ title: string }>) {
  return model.value('title')
}
export function Uses(props: PageProps<typeof blogPost>) {
  const any: PublishedContent = props.model
  return [any, Partial(props)]
}

export function Block({ content, settings }: BlockProps<typeof hero, typeof tone>) {
  same<ReturnType<typeof content.value<'heading'>>, string>(true)
  // @ts-expect-error a block has only its own properties
  content.value('title')
  return settings?.value('dark')
}
