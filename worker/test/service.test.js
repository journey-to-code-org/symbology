// The AI service with an in-memory store and scripted GitHub, Google and Claude (no network).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadQr } from '../../js/qr.js';
import { createService, withFallbacks } from '../src/service.js';
import { memoryStore } from '../src/quota.js';
import { household, issueSession, readSession } from '../src/session.js';

const wasmPath = process.env.SYMBOLOGY_WASM ?? fileURLToPath(new URL('../../target/wasm32-unknown-unknown/release/symbology.wasm', import.meta.url));
const qr = await loadQr(readFileSync(wasmPath));
const env = {
  SITE_URL: 'https://site.test/symbology/',
  SITE_ORIGIN: 'https://site.test',
  GITHUB_CLIENT_ID: 'gh-id',
  GITHUB_CLIENT_SECRET: 'gh-secret',
  GOOGLE_CLIENT_ID: 'g-id',
  GOOGLE_CLIENT_SECRET: 'g-secret',
  SESSION_SECRET: 'session-secret',
  IP_SALT: 'ip-salt',
  ANTHROPIC_API_KEY: 'sk-ant-server',
};
const NOW = Date.parse('2026-11-30T12:00:00Z');
const goodStyle = JSON.stringify({ modules: { shape: 'dot', scale: 0.9 }, colors: { foreground: { type: 'linear', stops: ['#0b2545', '#5a1e3c'] }, background: '#fffaf0' } });

/** Scripted providers: GitHub and Google sign-in, and Claude replies in turn. */
function fakeNet(replies = [goodStyle]) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    if (String(url).startsWith('https://github.com/login/oauth/access_token')) return reply({ access_token: 'gh-token' });
    if (String(url) === 'https://api.github.com/user') return reply({ id: 42, login: 'octo' });
    if (String(url) === 'https://oauth2.googleapis.com/token') return reply({ access_token: 'g-token' });
    if (String(url) === 'https://openidconnect.googleapis.com/v1/userinfo') return reply({ sub: '777', given_name: 'Ada' });
    if (String(url) === 'https://api.anthropic.com/v1/messages') {
      const count = calls.filter((call) => call.url === String(url)).length;
      return reply({ content: [{ type: 'text', text: replies[Math.min(count - 1, replies.length - 1)] }], stop_reason: 'end_turn' });
    }
    return reply({ error: 'unexpected' }, 500);
  };
  return { fetch, calls };
}

function setup(replies) {
  const store = memoryStore();
  const net = fakeNet(replies);
  const service = createService({ qr, store, fetch: net.fetch, now: () => NOW });
  const call = (path, { method = 'GET', token, ip = '203.0.113.7', body, cookie } = {}) =>
    service.fetch(new Request(`https://ai.test${path}`, {
      method,
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), 'cf-connecting-ip': ip, ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      redirect: 'manual',
    }), env);
  return { store, net, call };
}

async function signIn(call, provider = 'github') {
  const start = await call(`/auth/${provider}/start`);
  assert.equal(start.status, 302);
  const state = new URL(start.headers.get('location')).searchParams.get('state');
  const cookie = start.headers.get('set-cookie').split(';')[0];
  const back = await call(`/auth/${provider}/callback?code=abc&state=${state}`, { cookie });
  const location = new URL(back.headers.get('location'));
  return decodeURIComponent(location.hash.replace('#ai-session=', ''));
}

const design = (call, token, extra = {}) => call('/design', { method: 'POST', token, body: { format: 'qr', data: 'https://example.com/jane', prompt: 'navy and plum', ...extra } });

test('GitHub and Google sign-in end on the site with a session in the fragment', async () => {
  const { call, store } = setup();
  const start = await call('/auth/github/start');
  const target = new URL(start.headers.get('location'));
  assert.equal(target.origin + target.pathname, 'https://github.com/login/oauth/authorize');
  assert.equal(target.searchParams.get('client_id'), 'gh-id');
  assert.equal(target.searchParams.get('redirect_uri'), 'https://ai.test/auth/github/callback');
  assert.match(start.headers.get('set-cookie'), /HttpOnly; Secure; SameSite=Lax/);

  const github = await signIn(call, 'github');
  assert.deepEqual(await readSession(env.SESSION_SECRET, github, NOW), { id: 'github:42', name: 'octo' });
  const google = await signIn(call, 'google');
  assert.deepEqual(await readSession(env.SESSION_SECRET, google, NOW), { id: 'google:777', name: 'Ada' });
  assert.deepEqual([...store.users.keys()], ['github:42', 'google:777']);
});

test('a callback without the matching state cookie is refused', async () => {
  const { call } = setup();
  const start = await call('/auth/github/start');
  const state = new URL(start.headers.get('location')).searchParams.get('state');
  const forged = await call(`/auth/github/callback?code=abc&state=${state}`, { cookie: 'symbology_oauth=someone-else' });
  assert.match(decodeURIComponent(new URL(forged.headers.get('location')).hash), /#ai-error=Sign-in expired/);
});

test('sessions are signed and expire', async () => {
  const token = await issueSession('secret', { id: 'github:1', name: 'a' }, NOW);
  assert.ok(await readSession('secret', token, NOW));
  assert.equal(await readSession('other-secret', token, NOW), null, 'a different key cannot read it');
  const [payload, signature] = token.split('.');
  const tampered = `${btoa(JSON.stringify({ sub: 'github:2', exp: 9e9 })).replace(/=+$/, '')}.${signature}`;
  assert.equal(await readSession('secret', tampered, NOW), null, 'a changed payload fails the signature');
  assert.equal(await readSession('secret', token, NOW + 31 * 86400_000), null, 'after 30 days it has expired');
  assert.equal(await readSession('secret', `${payload}`, NOW), null);
});

test('a design comes back verified, with Claude called with the server key and fallbacks', async () => {
  const { call, net } = setup();
  const token = await signIn(call);
  const me = await (await call('/me', { token })).json();
  assert.deepEqual(me.quota, { limit: 3, used: 0, left: 3, resetsAt: '2026-12-01T00:00:00.000Z' });
  const response = await design(call, token);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('access-control-allow-origin'), 'https://site.test');
  const result = await response.json();
  assert.equal(result.style.modules.shape, 'dot');
  assert.equal(result.quota.left, 2);
  const claude = net.calls.find((entry) => entry.url === 'https://api.anthropic.com/v1/messages');
  assert.equal(claude.init.headers['x-api-key'], 'sk-ant-server');
  assert.equal(claude.init.headers['anthropic-beta'], 'server-side-fallback-2026-07-01');
  const body = JSON.parse(claude.init.body);
  assert.equal(body.model, 'claude-opus-5-5');
  assert.equal(body.fallbacks, 'default');
  assert.match(body.messages[0].content, /Brief: navy and plum/);
});

test('three a day per account, and per household across accounts', async () => {
  const { call } = setup();
  const octo = await signIn(call, 'github');
  for (let i = 0; i < 3; i++) assert.equal((await design(call, octo)).status, 200);
  const fourth = await design(call, octo);
  assert.equal(fourth.status, 429);
  assert.equal((await fourth.json()).quota.left, 0);

  // A new account from the same household gets nothing more today.
  const ada = await signIn(call, 'google');
  assert.equal((await design(call, ada)).status, 429);
  assert.equal((await (await call('/me', { token: ada })).json()).quota.left, 0);
  // Another address in the same IPv6 /64 is the same household.
  assert.equal(household('2001:db8:1:2:aaaa::1'), household('2001:db8:1:2:bbbb:cccc:dddd:eeee'));
  assert.notEqual(household('2001:db8:1:2::1'), household('2001:db8:1:3::1'));

  // The same account from another household is still out: the account's own three are used.
  assert.equal((await design(call, octo, undefined)).status, 429);
  const elsewhere = await call('/design', { method: 'POST', token: octo, ip: '198.51.100.9', body: { format: 'qr', data: 'https://example.com', prompt: 'x' } });
  assert.equal(elsewhere.status, 429);
  // A fresh account in a fresh household starts at three.
  const fresh = await call('/design', { method: 'POST', token: await issueSession(env.SESSION_SECRET, { id: 'github:9', name: 'n' }, NOW), ip: '198.51.100.9', body: { format: 'code128', data: 'TICKET-42', prompt: 'a wristband' } });
  assert.equal(fresh.status, 200);
  assert.equal((await fresh.json()).quota.left, 2);
});

test('nothing is spent on content that cannot be drawn, or when the model never gets it right', async () => {
  const { call, net } = setup([JSON.stringify({ colors: { foreground: '#eeeeee', background: '#ffffff' } })]);
  const token = await signIn(call);
  const bad = await call('/design', { method: 'POST', token, body: { format: 'ean13', data: '123', prompt: 'x' } });
  assert.equal(bad.status, 422);
  assert.match((await bad.json()).error, /12 digits/);
  assert.equal(net.calls.filter((entry) => entry.url.includes('anthropic')).length, 0, 'Claude was not called');

  const failed = await design(call, token);
  assert.equal(failed.status, 502);
  const body = await failed.json();
  assert.match(body.error, /did not count/);
  assert.equal(body.quota.left, 3, 'the use was given back');
});

test('the service refuses what it should', async () => {
  const { call } = setup();
  assert.equal((await call('/me')).status, 401);
  assert.equal((await design(call, 'not-a-token')).status, 401);
  const token = await signIn(call);
  assert.equal((await call('/design', { method: 'POST', token, body: { format: 'pdf417', data: 'x', prompt: 'y' } })).status, 400);
  assert.equal((await call('/design', { method: 'POST', token, body: { format: 'qr', data: 'x', prompt: '' } })).status, 400);
  assert.equal((await call('/design', { method: 'POST', token, body: { format: 'qr', data: 'x'.repeat(214), prompt: 'y' } })).status, 400);
  const preflight = await call('/design', { method: 'OPTIONS' });
  assert.equal(preflight.status, 204);
  assert.match(preflight.headers.get('access-control-allow-headers'), /authorization/);
  // The visitor's logo image never reaches the server: only its size and shape, and back only those.
  const withLogo = await (await design(call, token, { logo: { size: 0.2, shape: 'square', svg: '<svg>ignored</svg>' } })).json();
  assert.equal(withLogo.style.logo.size, 0.2);
  assert.equal(withLogo.style.logo.shape, 'square');
  assert.equal(withLogo.style.logo.svg, undefined, 'no image goes back either');
});

test('the test-only sign-in is off unless DEV_SIGN_IN is "true"', async () => {
  const { call } = setup();
  assert.equal((await call('/auth/dev/start')).status, 404);
  const store = memoryStore();
  const service = createService({ qr, store, fetch: fakeNet().fetch, now: () => NOW });
  const response = await service.fetch(new Request('https://ai.test/auth/dev/start?as=ada', { redirect: 'manual' }), { ...env, DEV_SIGN_IN: 'true' });
  const token = decodeURIComponent(new URL(response.headers.get('location')).hash.replace('#ai-session=', ''));
  assert.deepEqual(await readSession(env.SESSION_SECRET, token, NOW), { id: 'dev:ada', name: 'ada' });
});

test('withFallbacks only changes Messages API calls', async () => {
  const seen = [];
  const wrapped = withFallbacks(async (url, init) => seen.push({ url, init }));
  await wrapped('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { a: '1' }, body: JSON.stringify({ model: 'm' }) });
  await wrapped('https://example.com/other', { method: 'POST', body: '{}' });
  assert.equal(JSON.parse(seen[0].init.body).fallbacks, 'default');
  assert.equal(seen[0].init.headers.a, '1');
  assert.equal(seen[1].init.body, '{}');
});
