// Session tokens: a signed, expiring note of who signed in. No session table to keep: the
// signature is the proof. `payload.signature`, both base64url; HMAC-SHA256 with SESSION_SECRET.

const encoder = new TextEncoder();
const SESSION_DAYS = 30;

const base64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromBase64url = (text) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

async function hmacKey(secret) {
  return crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

/** HMAC-SHA256 of `text` as hex: how IP addresses are kept, so the raw address is never stored. */
export async function keyedHash(secret, text) {
  const signature = await crypto.subtle.sign('HMAC', await hmacKey(secret), encoder.encode(text));
  return [...new Uint8Array(signature)].map((byte) => byte.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

/** A token for `user` ({ id, name }), valid for 30 days. */
export async function issueSession(secret, user, now = Date.now()) {
  const payload = base64url(encoder.encode(JSON.stringify({ sub: user.id, name: user.name, exp: Math.floor(now / 1000) + SESSION_DAYS * 86400 })));
  const signature = await crypto.subtle.sign('HMAC', await hmacKey(secret), encoder.encode(payload));
  return `${payload}.${base64url(signature)}`;
}

/** The user a token names, or null when it is malformed, forged or expired. */
export async function readSession(secret, token, now = Date.now()) {
  if (typeof token !== 'string' || token.length > 2048) return null;
  const [payload, signature, extra] = token.split('.');
  if (!payload || !signature || extra !== undefined) return null;
  let valid = false;
  try {
    valid = await crypto.subtle.verify('HMAC', await hmacKey(secret), fromBase64url(signature), encoder.encode(payload));
  } catch {
    return null;
  }
  if (!valid) return null;
  try {
    const claims = JSON.parse(new TextDecoder().decode(fromBase64url(payload)));
    if (typeof claims.sub !== 'string' || !(claims.exp > now / 1000)) return null;
    return { id: claims.sub, name: String(claims.name ?? '') };
  } catch {
    return null;
  }
}

/** A random hex string, for OAuth state. */
export function randomHex(bytes = 16) {
  return [...crypto.getRandomValues(new Uint8Array(bytes))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * The household an address belongs to. An IPv4 address is one household (often one router).
 * An IPv6 household usually gets a whole /64, and a device can pick any address inside it, so
 * the first four groups are the household.
 */
export function household(ip) {
  if (!ip) return 'unknown';
  if (!ip.includes(':')) return ip;
  const [head, tail = ''] = ip.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return `${groups.slice(0, 4).map((group) => parseInt(group || '0', 16).toString(16)).join(':')}::/64`;
}
