import type { PageProps, PublishedContent } from '@crombolo/crombolo'
import { formatDate } from '../shared/dates.ts'
import { Layout } from '../shared/layout.tsx'
import { PageHeader } from '../shared/page-header.tsx'
import { Pager } from '../shared/pager.tsx'
import type { blogList } from './blogList.type.ts'

const tagsOf = (post: PublishedContent) => (post.value('tags') ?? []) as string[]

const newestFirst = (a: PublishedContent, b: PublishedContent) =>
  String(b.value('publishDate')).localeCompare(String(a.value('publishDate')))

/** The posts below this page, newest first, narrowed by `?tag=` and paged by `?page=`. */
export default async function BlogList(props: PageProps<typeof blogList>) {
  const { model, nav, searchParams, dictionary, culture } = props
  const query = await searchParams
  const tag = typeof query.tag === 'string' ? query.tag : undefined
  const perPage = Number(model.value('postsPerPage')) || 5
  const posts = nav
    .children(model)
    .filter((post) => !tag || tagsOf(post).includes(tag))
    .sort(newestFirst)
  const pages = Math.max(1, Math.ceil(posts.length / perPage))
  const page = Math.min(pages, Math.max(1, Number.parseInt(String(query.page), 10) || 1))
  const shown = posts.slice((page - 1) * perPage, page * perPage)
  const tagged = (name: string) => `${model.url}?tag=${encodeURIComponent(name)}`
  const href = (n: number) => `${tag ? `${tagged(tag)}&` : `${model.url}?`}page=${n}`
  const allTags = [...new Set(nav.children(model).flatMap(tagsOf))].sort()

  return (
    <Layout {...props}>
      <PageHeader model={model} />
      <div class="page-column">
        <nav class="filter-bar" aria-label={dictionary('blog.tags')}>
          <a class="chip" href={model.url} aria-current={tag ? undefined : 'true'}>
            {dictionary('blog.all')}
          </a>
          {allTags.map((name) => (
            <a class="chip" href={tagged(name)} aria-current={name === tag ? 'true' : undefined}>
              {name}
            </a>
          ))}
        </nav>
        <ol>
          {shown.map(async (post) => {
            const image = (await post.media('image'))[0]
            return (
              <li class="grid grid-cols-1 gap-4 border-t border-line py-6 sm:grid-cols-[minmax(0,15rem)_1fr] sm:gap-6">
                {image ? (
                  <img class="rounded" src={image.cropUrl({ width: 480, height: 320 })} alt="" />
                ) : null}
                <div>
                  <p class="eyebrow">{formatDate(post.value('publishDate'), culture)}</p>
                  <h2 class="font-serif text-2xl/snug font-bold">
                    <a class="text-ink no-underline hover:text-green" href={post.url}>
                      {post.text('title')}
                    </a>
                  </h2>
                  <p class="mt-2">{post.text('excerpt')}</p>
                </div>
              </li>
            )
          })}
        </ol>
        <Pager
          page={page}
          pages={pages}
          href={href}
          labels={{
            newer: dictionary('blog.newer'),
            older: dictionary('blog.older'),
            position: `${dictionary('blog.page')} ${page} / ${pages}`,
          }}
        />
      </div>
    </Layout>
  )
}
