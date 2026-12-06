import { type PageProps, type PublishedElement, SeoHead } from '@crombolo/crombolo'
import type { homePage } from './homePage.type.ts'

export default function HomePage(props: PageProps<typeof homePage>) {
  const { model } = props
  // An element picker always yields a list, as Umbraco's converter does, even
  // where the data type allows a single pick.
  const quotes = (model.value('quotes') ?? []) as PublishedElement[]
  return (
    <html lang="en">
      <head>
        <SeoHead {...props} />
      </head>
      <body>
        <main>
          <h1>{model.text('title')}</h1>
          <div>{model.html('bodyText')}</div>
          {quotes.map((quote) => (
            <blockquote>
              <p>{quote.text('body')}</p>
              {quote.text('attribution') ? <cite>{quote.text('attribution')}</cite> : null}
            </blockquote>
          ))}
        </main>
      </body>
    </html>
  )
}
