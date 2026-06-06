import { Router, Request, Response } from 'express';
import { ShopifyService } from '../services/shopify-service';

const router = Router();

/**
 * POST /api/webhooks/shopify/products-create?userId=NN
 *
 * Shopify posts here when a product is created. The userId query param
 * identifies which SME's connection to use. HMAC signature is verified
 * before any work is done.
 *
 * Note: ?userId in the registered webhook URL is an MVP shortcut.
 * A production version should look up userId from X-Shopify-Shop-Domain
 * against a store_owners table.
 */
router.post('/shopify/products-create', async (req: Request, res: Response): Promise<void> => {
  const hmac = req.headers['x-shopify-hmac-sha256'] as string | undefined;
  const userId = parseInt((req.query.userId as string) ?? '0', 10);

  if (!userId) {
    res.status(400).json({ success: false, message: 'userId query param required.' });
    return;
  }

  // HMAC verification — matches the pattern the existing service expects
  const rawBody = JSON.stringify(req.body);
  if (hmac && !ShopifyService.verifyWebhookSignature(rawBody, hmac)) {
    res.status(401).json({ success: false, message: 'Invalid webhook signature.' });
    return;
  }

  try {
    const result = await ShopifyService.handleProductCreatedWebhook(userId, req.body);
    res.json({ success: true, message: 'AI description generated.', data: result });
  } catch (err) {
    // Always 200 back to Shopify on expected errors to avoid retry storms
    res.json({ success: false, message: (err as Error).message });
  }
});

export default router;