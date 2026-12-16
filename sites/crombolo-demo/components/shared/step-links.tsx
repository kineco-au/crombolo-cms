import type { PageProps, PublishedContent } from '@crombolo/crombolo'

type Props = Pick<PageProps, 'model' | 'nav' | 'dictionary'>

/** The pages of the guide this one is in, the first of them first; none where it is in no guide. */
export function stepsOf({ model, nav }: Pick<Props, 'model' | 'nav'>): PublishedContent[] {
  const parent = nav.parent(model)
  const first = model.value('steps') ? model : parent?.value('steps') ? parent : undefined
  return first ? [first, ...nav.children(first)] : []
}

const isWayIn = (step: PublishedContent) => Boolean(step.value('wayIn'))

/** The guide's pages, with this one marked and the ways in together under their heading. */
export function StepMenu({ model, nav, dictionary }: Props) {
  const steps = stepsOf({ model, nav })
  const firstWay = steps.findIndex(isWayIn)
  return (
    <nav aria-label={dictionary('steps.label')}>
      <ol class="border-l border-line lg:sticky lg:top-6">
        {steps.map((step, n) => (
          <li>
            {n === firstWay ? (
              <span class="block ps-4.5 pe-4 py-1.5 text-muted">{dictionary('steps.ways')}</span>
            ) : null}
            <a
              class={`-ml-px block border-l-3 border-transparent py-1.5 pe-4 text-ink no-underline hover:text-terracotta aria-[current=page]:border-terracotta aria-[current=page]:font-semibold aria-[current=page]:text-terracotta ${isWayIn(step) ? 'ps-8' : 'ps-4'}`}
              href={step.url}
              aria-current={step.key === model.key ? 'page' : undefined}
            >
              {step.name}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  )
}

/**
 * Buttons to the steps before and after this one. The ways in are one step between them: the
 * step before has no next, as the reader chooses, and the one after goes back past them.
 */
export function StepLinks({ model, nav, dictionary }: Props) {
  const steps = stepsOf({ model, nav })
  const at = steps.findIndex((step) => step.key === model.key)
  if (at < 0) return null
  const next = steps[at + 1]
  return (
    <StepButtons
      labels={{ previous: dictionary('steps.previous'), next: dictionary('steps.next') }}
      previous={steps.slice(0, at).findLast((step) => !isWayIn(step))}
      next={
        isWayIn(model)
          ? steps.slice(at).find((step) => !isWayIn(step))
          : next && isWayIn(next)
            ? undefined
            : next
      }
    />
  )
}

/** A page before and a page after, as buttons. */
export function StepButtons({
  previous,
  next,
  labels,
}: {
  previous?: PublishedContent
  next?: PublishedContent
  labels: { previous: string; next: string }
}) {
  const name = (page: PublishedContent) => page.text('title') || page.name
  return (
    <div class="mt-12 flex flex-wrap justify-between gap-4">
      {previous ? (
        <a class="btn-quiet" rel="prev" href={previous.url}>
          <small class="block text-xs opacity-80">{labels.previous}</small>
          {name(previous)}
        </a>
      ) : null}
      {next ? (
        <a class={`btn-primary ms-auto text-right`} rel="next" href={next.url}>
          <small class="block text-xs opacity-80">{labels.next}</small>
          {name(next)}
        </a>
      ) : null}
    </div>
  )
}
