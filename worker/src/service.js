// The Symbology AI service; index.js is the Worker entry. It signs visitors in with GitHub or
// Google, keeps the Claude API key, and runs "Describe it" designs on the server: the model
// proposes a style, the library draws it and reads it back, and only a verified style is
// returned. Each account, and each household address, gets DAILY_LIMIT designs a day.
//
//   GET  /auth/github/start, /auth/google/start   sign in (redirects to the provider)
//   GET  /auth/github/callback, /auth/google/callback
//   GET  /me                                      who is signed in, and today's allowance
//   POST /design { format, data, prompt, logo? }  one design; counts against the allowance
//
// Configuration (wrangler.toml [vars] and secrets): SITE_URL, SITE_ORIGIN, GITHUB_CLIENT_ID,
// GOOGLE_CLIENT_ID, MODEL; secrets ANTHROPIC_API_KEY, GITHUB_CLIENT_SECRET,
// GOOGLE_CLIENT_SECRET, SESSION_SECRET, IP_SALT. Binding DB (D1, schema.sql).

import { createDesigner, FORMATS } from '../../js/ai.js';
import { loadQr } from '../../js/qr.js';
import { styledBarcode, styledQr } from '../../js/style.js';
import { d1Store, DAILY_LIMIT, summary, today } from './quota.js';
import { household, issueSession, keyedHash, randomHex, readSession } from './session.js';

const DEFAULT_MODEL = 'claude-opus-5-5';
/** Stands in for the visitor's logo: the size and shape decide whether a logo fits, not the image. */
const PLACEHOLDER_LOGO = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#000"/></svg>';
const STATE_COOKIE = 'symbology_oauth';

const PROVIDERS = {
  github: {
    authorize: 'https://github.com/login/oauth/authorize',
    scope: 'read:user',
    clientId: (env) => env.GITHUB_CLIENT_ID,
    clientSecret: (env) => env.GITHUB_CLIENT_SECRET,
    async user(env, code, redirectUri, fetcher) {
      const token = await fetcher('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: JSON.stringify({ client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET, code, redirect_uri: redirectUri }),
      }).then((response) => response.json());
      if (!token.access_token) throw new Error(token.error_description ?? 'GitHub did not sign you in');
      const profile = await fetcher('https://api.github.com/user', {
        headers: { authorization: `Bearer ${token.access_token}`, accept: 'application/vnd.github+json', 'user-agent': 'symbology-ai' },
      }).then((response) => response.json());
      if (!profile.id) throw new Error('GitHub did not say who you are');
      return { id: `github:${profile.id}`, name: profile.login ?? 'GitHub user' };
    },
  },
  google: {
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    scope: 'openid profile',
    clientId: (env) => env.GOOGLE_CLIENT_ID,
    clientSecret: (env) => env.GOOGLE_CLIENT_SECRET,
    async user(env, code, redirectUri, fetcher) {
      const token = await fetcher('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, redirect_uri: redirectUri, grant_type: 'authorization_code' }),
      }).then((response) => response.json());
      if (!token.access_token) throw new Error(token.error_description ?? 'Google did not sign you in');
      const profile = await fetcher('https://openidconnect.googleapis.com/v1/userinfo', { headers: { authorization: `Bearer ${token.access_token}` } }).then((response) => response.json());
      if (!profile.sub) throw new Error('Google did not say who you are');
      return { id: `google:${profile.sub}`, name: profile.given_name ?? profile.name ?? 'Google user' };
    },
  },
};

/**
 * Build the handler. `wasm` is the compiled engine (or pass `qr`, a loadQr() instance); `store`
 * defaults to D1 (env.DB); `fetch` is used for the providers and Claude; `now` is the clock.
 */
export function createService({ wasm, qr, store, fetch: fetcher = (...args) => globalThis.fetch(...args), now = () => Date.now() } = {}) {
  let qrPromise = qr ? Promise.resolve(qr) : null;

  async function handle(request, env) {
    const url = new URL(request.url);
    const cors = {
      'access-control-allow-origin': env.SITE_ORIGIN,
      'access-control-allow-headers': 'authorization, content-type',
      'access-control-allow-methods': 'GET, POST, OPTIONS',
      'access-control-max-age': '86400',
      vary: 'origin',
    };
    const json = (status, body, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...cors, ...headers } });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    const db = store ?? d1Store(env.DB);
    // Local testing only: sign in as a test account without an OAuth app. Off unless DEV_SIGN_IN
    // is "true", which only .dev.vars sets; a deployed Worker never has it.
    if (url.pathname === '/auth/dev/start' && request.method === 'GET') {
      if (env.DEV_SIGN_IN !== 'true') return json(404, { error: 'Not found' });
      const user = { id: `dev:${url.searchParams.get('as') || 'tester'}`, name: url.searchParams.get('as') || 'local tester' };
      await db.upsertUser(user, new Date(now()).toISOString());
      return backToSite(env, { session: await issueSession(env.SESSION_SECRET, user, now()) });
    }
    const auth = url.pathname.match(/^\/auth\/(github|google)\/(start|callback)$/);
    if (auth && request.method === 'GET') return auth[2] === 'start' ? start(env, url, auth[1]) : callback(env, url, auth[1], request, db);

    const user = await readSession(env.SESSION_SECRET, (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, ''), now());
    if (url.pathname === '/me' && request.method === 'GET') {
      if (!user) return json(401, { error: 'Sign in to use Symbology AI.' });
      const { day, resetsAt } = today(now());
      const subjects = await subjectsFor(env, request, user);
      return json(200, { user, quota: summary(await db.counts(day, subjects), DAILY_LIMIT, resetsAt) });
    }
    if (url.pathname === '/design' && request.method === 'POST') {
      if (!user) return json(401, { error: 'Sign in to use Symbology AI.' });
      return design(env, request, user, db, json);
    }
    return json(404, { error: 'Not found' });
  }

  function start(env, url, name) {
    const provider = PROVIDERS[name];
    if (!provider.clientId(env)) return backToSite(env, { error: `${name} sign-in is not set up yet` });
    const state = randomHex();
    const target = new URL(provider.authorize);
    target.search = new URLSearchParams({ client_id: provider.clientId(env), redirect_uri: `${url.origin}/auth/${name}/callback`, scope: provider.scope, state, response_type: 'code' });
    return new Response(null, {
      status: 302,
      headers: { location: target.toString(), 'set-cookie': `${STATE_COOKIE}=${state}; Path=/auth; Max-Age=600; HttpOnly; Secure; SameSite=Lax` },
    });
  }

  async function callback(env, url, name, request, db) {
    const cookie = (request.headers.get('cookie') ?? '').split(/;\s*/).find((part) => part.startsWith(`${STATE_COOKIE}=`))?.slice(STATE_COOKIE.length + 1);
    const state = url.searchParams.get('state');
    const code = url.searchParams.get('code');
    const clear = `${STATE_COOKIE}=; Path=/auth; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
    if (!code || !state || state !== cookie) return backToSite(env, { error: 'Sign-in expired or was interrupted; try again.' }, clear);
    try {
      const user = await PROVIDERS[name].user(env, code, `${url.origin}/auth/${name}/callback`, fetcher);
      await db.upsertUser(user, new Date(now()).toISOString());
      return backToSite(env, { session: await issueSession(env.SESSION_SECRET, user, now()) }, clear);
    } catch (error) {
      return backToSite(env, { error: `Could not sign in: ${error.message}` }, clear);
    }
  }

  /** Back to the demo. The token rides in the fragment, which browsers never send to a server. */
  function backToSite(env, { session, error }, cookie) {
    const fragment = session ? `ai-session=${encodeURIComponent(session)}` : `ai-error=${encodeURIComponent(error)}`;
    const headers = { location: `${env.SITE_URL}#${fragment}`, 'cache-control': 'no-store' };
    if (cookie) headers['set-cookie'] = cookie;
    return new Response(null, { status: 302, headers });
  }

  async function subjectsFor(env, request, user) {
    const address = household(request.headers.get('cf-connecting-ip') ?? '');
    return [`user:${user.id}`, `ip:${await keyedHash(env.IP_SALT, address)}`];
  }

  async function design(env, request, user, db, json) {
    let body;
    try {
      body = await request.json();
    } catch {
      return json(400, { error: 'Send JSON: { format, data, prompt }.' });
    }
    const { format, data, prompt, logo } = body ?? {};
    if (!FORMATS.includes(format)) return json(400, { error: `format: one of ${FORMATS.join(', ')}` });
    if (typeof data !== 'string' || !data.trim() || data.length > 213) return json(400, { error: 'data: the content to encode, up to 213 characters' });
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 1000) return json(400, { error: 'prompt: a brief of up to 1000 characters' });
    const placement = format === 'qr' && logo && typeof logo === 'object' ? { size: Number(logo.size) || 0.22, shape: logo.shape === 'square' ? 'square' : 'circle', svg: PLACEHOLDER_LOGO } : null;

    // Content the format cannot hold would fail every proposal: refuse it before spending anything.
    const instance = await (qrPromise ??= loadQr(wasm));
    const check = format === 'qr' ? styledQr(instance, data, placement ? { logo: placement } : {}, { verify: false }) : styledBarcode(instance, format, data, {}, { verify: false });
    if (!check.report.ok) return json(422, { error: check.report.errors[0] ?? 'That content cannot be drawn in this format.' });

    const { day, resetsAt } = today(now());
    const subjects = await subjectsFor(env, request, user);
    const claim = await db.claim(day, subjects, DAILY_LIMIT);
    if (!claim.taken) return json(429, { error: `That's today's ${DAILY_LIMIT} designs used. More tomorrow.`, quota: summary(claim.used, DAILY_LIMIT, resetsAt) });

    try {
      const designer = createDesigner({
        provider: 'anthropic',
        model: env.MODEL || DEFAULT_MODEL,
        apiKey: env.ANTHROPIC_API_KEY,
        fetch: withFallbacks(fetcher),
        qr: instance,
        maxTokens: 16000,
        timeoutMs: 120_000,
      });
      const result = await designer.generate({ format, data, prompt, logo: placement ?? undefined });
      const style = structuredClone(result.style);
      if (style.logo) style.logo = { size: style.logo.size, shape: style.logo.shape, ...(style.logo.padding != null ? { padding: style.logo.padding } : {}), ...(style.logo.plate ? { plate: style.logo.plate } : {}) };
      return json(200, { style, score: result.report.score, attempts: result.attempts.length, quota: summary(claim.used, DAILY_LIMIT, resetsAt) });
    } catch (error) {
      // Nothing usable came back, so the design does not count.
      const used = await db.refund(day, subjects);
      const last = error.attempts?.at(-1);
      const why = last?.errors?.[0] ?? last?.error ?? error.message;
      return json(502, { error: `No scannable design this time (${why}). It did not count against today's designs.`, quota: summary(used, DAILY_LIMIT, resetsAt) });
    }
  }

  return { fetch: (request, env) => handle(request, env) };
}

/**
 * Ask Claude to fall back to a suitable model when it declines a request, instead of failing
 * the design (server-side fallback, beta). Only Messages API calls are changed.
 */
export function withFallbacks(fetcher) {
  return (url, init = {}) => {
    if (!String(url).endsWith('/messages') || init.method !== 'POST') return fetcher(url, init);
    const body = JSON.parse(init.body);
    return fetcher(url, {
      ...init,
      headers: { ...init.headers, 'anthropic-beta': 'server-side-fallback-2026-07-01' },
      body: JSON.stringify({ ...body, fallbacks: 'default' }),
    });
  };
}
