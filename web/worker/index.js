// Runs only for /assets/* (run_worker_first in wrangler.jsonc). The SPA fallback answers any
// missing path with index.html and a 200, so a file that isn't there yet (a deploy still
// spreading across the edge) came back as HTML under a .js name, and the service worker
// precached that page as the app bundle for good. A missing asset is a 404 instead: the
// worker's install fails and tries again on the next visit.
export default {
  async fetch(request, env) {
    const res = await env.ASSETS.fetch(request)
    if (res.ok && (res.headers.get('content-type') ?? '').startsWith('text/html')) {
      return new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store' } })
    }
    return res
  },
}
