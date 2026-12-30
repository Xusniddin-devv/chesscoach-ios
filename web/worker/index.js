// Runs only for /assets/* and /api/* (run_worker_first in wrangler.jsonc).
//
// /api/session checks a Google or Apple ID token and returns the account's user id (session.js).
// /api/pro/* is the cached Lichess broadcast / streamer / FIDE proxy behind Pro games (pro.js).
// /api/email and /api/email/* are the opt-in weekly report by email; the cron sends it (weekly.js).
// /api/profile is the coach's setup per signed-in account, so a new browser skips onboarding (profile.js).
//
// /assets/*: the SPA fallback answers any missing path with index.html and a 200, so a file that
// isn't there yet (a deploy still spreading across the edge) came back as HTML under a .js name,
// and the service worker precached that page as the app bundle for good. A missing asset is a
// 404 instead: the worker's install fails and tries again on the next visit.
import { handlePro } from './pro.js'
import { handleProfile } from './profile.js'
import { handleSession } from './session.js'
import { handleEmail, sendWeekly } from './weekly.js'

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url)
    if (pathname.startsWith('/api/')) {
      if (pathname === '/api/session') return handleSession(request, env, { waitUntil: (p) => ctx.waitUntil(p) })
      if (pathname.startsWith('/api/pro/')) return handlePro(request, ctx, { token: env.LICHESS_TOKEN })
      if (pathname === '/api/email' || pathname.startsWith('/api/email/')) return handleEmail(request, env)
      if (pathname === '/api/profile') return handleProfile(request, env)
      return new Response(JSON.stringify({ error: 'not_found' }), {
        status: 404,
        headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
      })
    }
    const res = await env.ASSETS.fetch(request)
    if (res.ok && (res.headers.get('content-type') ?? '').startsWith('text/html')) {
      return new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store' } })
    }
    return res
  },

  /** The weekly report (cron in wrangler.jsonc). */
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(sendWeekly(env))
  },
}
