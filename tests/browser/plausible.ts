/**
 * Story 602: a stand-in for Plausible the browser suite's site counts with — its script, which
 * marks the page it ran in and sends each page it is told of as Plausible's does (story 626), and
 * its Stats API, answering every question with the same figures.
 */

/** A page view the stand-in's script sent. */
export interface PlausibleEvent {
  n: string
  u: string
  d: string
}

/** Plausible's manual script, as far as Crombolo uses it: the calls queued before it, then each. */
function standInScript(origin: string): string {
  return `document.documentElement.dataset.counted = "yes";
(function () {
  var domain = document.currentScript && document.currentScript.getAttribute('data-domain');
  var queued = (window.plausible && window.plausible.q) || [];
  function send(name, options) {
    var body = JSON.stringify({ n: name, u: (options && options.u) || location.href, d: domain });
    fetch(${JSON.stringify(`${origin}/api/event`)}, { method: 'POST', body: body, mode: 'no-cors', keepalive: true });
  }
  window.plausible = send;
  for (var i = 0; i < queued.length; i++) send(queued[i][0], queued[i][1]);
})();
`
}

export function servePlausible(port: number, events: PlausibleEvent[] = []) {
  return Bun.serve({
    port,
    hostname: '127.0.0.1',
    async fetch(request) {
      const url = new URL(request.url)
      if (url.pathname === '/js/script.manual.js')
        return new Response(standInScript(url.origin), {
          headers: { 'content-type': 'text/javascript', 'access-control-allow-origin': '*' },
        })
      if (url.pathname === '/api/event' && request.method === 'POST') {
        events.push(JSON.parse(await request.text()) as PlausibleEvent)
        return new Response('ok', { status: 202, headers: { 'access-control-allow-origin': '*' } })
      }
      if (url.pathname !== '/api/v2/query' || request.method !== 'POST')
        return new Response('Not Found', { status: 404 })
      const body = (await request.json()) as { dimensions?: string[]; date_range: string[] }
      const dimension = body.dimensions?.[0]
      const rows = (pairs: Array<[string[], number[]]>) =>
        Response.json({ results: pairs.map(([dimensions, metrics]) => ({ dimensions, metrics })) })
      if (dimension === 'time:day') {
        const from = new Date(`${body.date_range[0]}T00:00:00Z`)
        const to = new Date(`${body.date_range[1]}T00:00:00Z`)
        const days: Array<[string[], number[]]> = []
        for (let day = from; day <= to; day = new Date(day.getTime() + 86_400_000))
          days.push([[day.toISOString().slice(0, 10)], [(day.getUTCDate() * 7) % 23]])
        return rows(days)
      }
      if (dimension === 'visit:source')
        return rows([
          [['Google'], [41]],
          [['Direct / None'], [22]],
          [['Facebook'], [9]],
        ])
      if (dimension === 'visit:device')
        return rows([
          [['Mobile'], [44]],
          [['Desktop'], [28]],
        ])
      if (dimension === 'event:hostname')
        return rows([
          [
            ['', '/'],
            [120, 80],
          ],
          [
            ['', '/no-such-page'],
            [12, 10],
          ],
        ])
      return rows([[[], [1985, 1469]]])
    },
  })
}
