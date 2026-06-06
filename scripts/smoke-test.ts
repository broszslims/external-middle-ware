/**
 * Smoke tests for the platform API. Runs against a local dev server.
 *
 * Usage:
 *   PowerShell:
 *     $env:BASE_URL="http://localhost:3000"
 *     $env:PRO_USER="pro@test.com:password"
 *     $env:FREE_USER="free@test.com:password"
 *     npm run test:smoke
 */

/// <reference types="node" />

const BASE = process.env.BASE_URL ?? 'http://localhost:8080';
// ... rest of the file unchanged
const PRO = process.env.PRO_USER ?? 'pro@test.com:password';
const FREE = process.env.FREE_USER ?? 'free@test.com:password';

let passed = 0;
let failed = 0;

function authHeader(creds: string) {
  return 'Basic ' + Buffer.from(creds).toString('base64');
}

async function check(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    console.log(`✓ ${name}`);
    passed++;
  } catch (err) {
    console.log(`✗ ${name}\n    ${(err as Error).message}`);
    failed++;
  }
}

async function hit(path: string, opts: { auth?: string; method?: string; body?: any } = {}) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (opts.auth) headers['Authorization'] = authHeader(opts.auth);
  const res = await fetch(`${BASE}${path}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

function expect(actual: any, expected: any, label: string) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${label}: expected ${e}, got ${a}`);
}

async function main() {
  // ── Tools catalog ───────────────────────────────────────────────────────
  await check('Public catalog returns all 8 tools', async () => {
    const { status, json } = await hit('/api/tools/catalog');
    expect(status, 200, 'status');
    if (json.count !== 8) throw new Error(`expected 8 tools, got ${json.count}`);
  });

  await check('FREE user sees only free-tier tools', async () => {
    const { status, json } = await hit('/api/tools', { auth: FREE });
    expect(status, 200, 'status');
    if (json.subscriptionTier !== 'FREE') throw new Error(`tier wrong: ${json.subscriptionTier}`);
    const ids = json.tools.map((t: any) => t.id);
    if (!ids.includes('google-sheets')) throw new Error('google-sheets missing');
    if (ids.includes('zapier')) throw new Error('zapier should not be visible to FREE');
  });

  await check('Pro user sees all 8 tools', async () => {
    const { json } = await hit('/api/tools', { auth: PRO });
    if (json.count !== 8) throw new Error(`expected 8, got ${json.count}`);
  });

  // ── Subscription gating ─────────────────────────────────────────────────
  await check('FREE user blocked from Xero connect (403)', async () => {
    const { status, json } = await hit('/api/integrations/xero/connect', { auth: FREE, method: 'POST' });
    expect(status, 403, 'status');
    if (json.code !== 'subscription_required') throw new Error('wrong error code');
  });

  await check('Pro user can request Xero OAuth URL', async () => {
    const { status, json } = await hit('/api/integrations/xero/connect', { auth: PRO, method: 'POST' });
    expect(status, 200, 'status');
    if (json.kind !== 'redirect') throw new Error('expected kind=redirect');
    if (!json.url?.startsWith('https://login.xero.com/')) throw new Error(`bad url: ${json.url}`);
  });

  // ── Provider registry ───────────────────────────────────────────────────
  await check('Integration list returns 4 providers', async () => {
    const { json } = await hit('/api/integrations', { auth: PRO });
    if (json.providers?.length !== 4) throw new Error(`expected 4, got ${json.providers?.length}`);
  });

  await check('Unknown provider returns 404', async () => {
    const { status } = await hit('/api/integrations/bogus/status', { auth: PRO });
    expect(status, 404, 'status');
  });

  // ── Market data ─────────────────────────────────────────────────────────
  await check('Market dashboard returns indicator bundle', async () => {
    const { status, json } = await hit('/api/market/dashboard');
    expect(status, 200, 'status');
    if (!json.indicators) throw new Error('missing indicators');
  });

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('Unexpected error:', err);
  process.exit(1);
});