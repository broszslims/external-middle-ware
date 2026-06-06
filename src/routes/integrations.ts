/**
 * /api/integrations — OAuth & credential lifecycle for all providers.
 *
 *   GET  /api/integrations                           List all providers + status
 *   GET  /api/integrations/:provider/status          Connection status
 *   POST /api/integrations/:provider/connect         Start connection (OAuth → URL, credentials → store)
 *   GET  /api/integrations/:provider/callback        OAuth callback target
 *   DEL  /api/integrations/:provider/disconnect      Disconnect
 *
 * Subscription gating: connecting and disconnecting require the provider's
 * `requiredTier` or higher. Status is always readable so the UI can show
 * "subscribe to connect" affordances.
 */

import { Router, Response } from 'express';
import { basicAuth, type AuthedRequest } from '../middleware/auth';
import { requireSubscription } from '../middleware/subscription';
import { getProvider, listProviders, isValidProvider } from '../lib/integration-registry';

const router = Router();

router.use(basicAuth);

function uid(req: AuthedRequest): number {
  if (!req.user?.id) throw new Error('User not authenticated.');
  return req.user.id;
}

function fail(res: Response, err: unknown, code = 500): void {
  const message = (err as Error)?.message ?? 'Unexpected error';
  console.error('[integrations]', message);
  res.status(code).json({ success: false, message });
}

// Lazy subscription gate — read tier off the provider at request time
import { normaliseTier, tierMeets } from '../lib/tool-catalog';

// ...

function gateForProvider(req: AuthedRequest, res: Response, next: () => void) {
  const provider = getProvider(req.params.provider);
  if (!provider) {
    res.status(404).json({ success: false, message: 'Unknown provider' });
    return;
  }
  const tier = normaliseTier(req.user?.subscription_tier);        // ← was subscriptionTier
  if (!tierMeets(tier, provider.requiredTier)) {
    res.status(403).json({
      success: false,
      code: 'subscription_required',
      message: `${provider.name} requires ${provider.requiredTier} or higher.`,
      upgradeUrl: '/billing/upgrade',
    });
    return;
  }
  next();
}

// ── list providers with status ────────────────────────────────────────────
router.get('/', async (req: AuthedRequest, res: Response) => {
  try {
    const userId = uid(req);
    const result = await Promise.all(
      listProviders().map(async (p) => ({
        id: p.id,
        name: p.name,
        connectionMode: p.connectionMode,
        requiredTier: p.requiredTier,
        status: await p.status(userId),
      }))
    );
    res.json({ success: true, providers: result });
  } catch (err) {
    fail(res, err);
  }
});

// ── single provider status ────────────────────────────────────────────────
router.get('/:provider/status', async (req: AuthedRequest, res: Response) => {
  const provider = getProvider(req.params.provider);
  if (!provider) return fail(res, new Error('Unknown provider'), 404);
  try {
    const status = await provider.status(uid(req));
    res.json({ success: true, provider: provider.id, status });
  } catch (err) {
    fail(res, err);
  }
});

// ── connect ───────────────────────────────────────────────────────────────
router.post('/:provider/connect', (req, res, next) => gateForProvider(req as AuthedRequest, res, next),
  async (req: AuthedRequest, res: Response) => {
    const provider = getProvider(req.params.provider)!;
    try {
      const result = await provider.connect(uid(req), req.body);
      res.json({ success: true, provider: provider.id, ...result });
    } catch (err) {
      fail(res, err, 400);
    }
  }
);

// ── OAuth callback ────────────────────────────────────────────────────────
router.get('/:provider/callback', async (req: AuthedRequest, res: Response) => {
  const provider = getProvider(req.params.provider);
  if (!provider) return fail(res, new Error('Unknown provider'), 404);
  const { code, state } = req.query as Record<string, string>;
  if (!code) return fail(res, new Error('Missing authorization code'), 400);
  try {
    await provider.handleCallback(uid(req), code, state);
    res.json({ success: true, provider: provider.id, message: `${provider.name} connected.` });
  } catch (err) {
    fail(res, err);
  }
});

// ── disconnect ────────────────────────────────────────────────────────────
router.delete('/:provider/disconnect',
  (req, res, next) => gateForProvider(req as AuthedRequest, res, next),
  async (req: AuthedRequest, res: Response) => {
    const provider = getProvider(req.params.provider)!;
    try {
      await provider.disconnect(uid(req));
      res.json({ success: true, provider: provider.id, message: `${provider.name} disconnected.` });
    } catch (err) {
      fail(res, err);
    }
  }
);

// Tier hierarchy. Higher index = more access.


export default router;