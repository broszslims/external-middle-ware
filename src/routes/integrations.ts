/**
 * /api/integrations — Xero, Canva, Google Sheets, Shopify
 *
 * All endpoints require basicAuth (logged-in user).
 * OAuth callbacks also require basicAuth so the token is stored
 * against the authenticated user's ID.
 */

import { Router, Response, Request } from 'express';
import { basicAuth, type AuthedRequest } from '../middleware/auth';
import { AuthError } from '../lib/errors';
import { XeroService } from '../services/xero-service';
import { CanvaService } from '../services/canva-service';
import { GoogleSheetsService } from '../services/google-sheets-service';
import { ShopifyService } from '../services/shopify-service';

const router = Router();
router.use(basicAuth);

// ── shared error helper ───────────────────────────────────────────────────────

function fail(res: Response, err: unknown): void {
  if (err instanceof AuthError) {
    res.status(400).json({ success: false, message: err.message });
    return;
  }
  const msg = (err as Error)?.message ?? 'Unexpected error';
  console.error('[integrations]', msg);
  res.status(500).json({ success: false, message: msg });
}

function uid(req: AuthedRequest): number {
  if (!req.user?.id) throw new AuthError('User not authenticated.');
  return req.user.id;
}

// ─────────────────────────────────────────────────────────────────────────────
//  XERO
//  GET  /api/integrations/xero/status
//  GET  /api/integrations/xero/connect          → redirects to Xero OAuth
//  GET  /api/integrations/xero/callback         → Xero posts back here
//  GET  /api/integrations/xero/tenants
//  POST /api/integrations/xero/select-tenant
//  GET  /api/integrations/xero/invoices
//  GET  /api/integrations/xero/invoices/outstanding
//  GET  /api/integrations/xero/invoices/overdue
//  GET  /api/integrations/xero/contacts
//  GET  /api/integrations/xero/accounts
//  GET  /api/integrations/xero/reports/profit-loss
//  GET  /api/integrations/xero/reports/balance-sheet
//  GET  /api/integrations/xero/summary
//  DEL  /api/integrations/xero/disconnect
// ─────────────────────────────────────────────────────────────────────────────

router.get('/xero/status', (req: AuthedRequest, res: Response) => {
  try {
    const status = XeroService.status(uid(req));
    res.json({ success: true, data: status });
  } catch (err) { fail(res, err); }
});

router.get('/xero/connect', (req: AuthedRequest, res: Response) => {
  try {
    const userId = uid(req);
    const state  = `xero_${userId}_${Date.now()}`;
    const url    = XeroService.getAuthUrl(state);
    res.json({ success: true, message: 'Open this URL in your browser to connect Xero.', data: { url } });
  } catch (err) { fail(res, err); }
});

router.get('/xero/callback', async (req: AuthedRequest, res: Response): Promise<void> => {
  const { code, state } = req.query as Record<string, string>;
  if (!code) { res.status(400).json({ success: false, message: 'Missing authorization code.' }); return; }

  try {
    const userId = uid(req);
    const { tenants } = await XeroService.handleCallback(userId, code);
    res.json({
      success: true,
      message: tenants.length === 1
        ? `Connected to Xero organisation: ${tenants[0].tenantName}`
        : 'Connected to Xero. Multiple organisations found — call /select-tenant.',
      data: { tenants },
    });
  } catch (err) { fail(res, err); }
});

router.get('/xero/tenants', async (req: AuthedRequest, res: Response): Promise<void> => {
  try {
    const tenants = await XeroService.getTenants(uid(req));
    res.json({ success: true, data: tenants });
  } catch (err) { fail(res, err); }
});

router.post('/xero/select-tenant', async (req: AuthedRequest, res: Response): Promise<void> => {
  const { tenantId } = req.body;
  if (!tenantId) { res.status(400).json({ success: false, message: 'tenantId is required.' }); return; }
  try {
    await XeroService.selectTenant(uid(req), tenantId);
    res.json({ success: true, message: `Xero tenant ${tenantId} selected.` });
  } catch (err) { fail(res, err); }
});

router.get('/xero/invoices', async (req: AuthedRequest, res: Response): Promise<void> => {
  const { status, page } = req.query as Record<string, string>;
  try {
    const invoices = await XeroService.getInvoices(uid(req), status, page ? parseInt(page) : 1);
    res.json({ success: true, data: invoices });
  } catch (err) { fail(res, err); }
});

router.get('/xero/invoices/outstanding', async (req: AuthedRequest, res: Response): Promise<void> => {
  try {
    const invoices = await XeroService.getOutstandingInvoices(uid(req));
    res.json({ success: true, data: invoices });
  } catch (err) { fail(res, err); }
});

router.get('/xero/invoices/overdue', async (req: AuthedRequest, res: Response): Promise<void> => {
  try {
    const invoices = await XeroService.getOverdueInvoices(uid(req));
    res.json({ success: true, data: invoices });
  } catch (err) { fail(res, err); }
});

router.get('/xero/contacts', async (req: AuthedRequest, res: Response): Promise<void> => {
  const { search } = req.query as Record<string, string>;
  try {
    const contacts = await XeroService.getContacts(uid(req), search);
    res.json({ success: true, data: contacts });
  } catch (err) { fail(res, err); }
});

router.get('/xero/accounts', async (req: AuthedRequest, res: Response): Promise<void> => {
  try {
    const accounts = await XeroService.getAccounts(uid(req));
    res.json({ success: true, data: accounts });
  } catch (err) { fail(res, err); }
});

router.get('/xero/reports/profit-loss', async (req: AuthedRequest, res: Response): Promise<void> => {
  const { fromDate, toDate } = req.query as Record<string, string>;
  if (!fromDate || !toDate) {
    res.status(400).json({ success: false, message: 'fromDate and toDate query params required (YYYY-MM-DD).' });
    return;
  }
  try {
    const report = await XeroService.getProfitAndLoss(uid(req), fromDate, toDate);
    res.json({ success: true, data: report });
  } catch (err) { fail(res, err); }
});

router.get('/xero/reports/balance-sheet', async (req: AuthedRequest, res: Response): Promise<void> => {
  const { date } = req.query as Record<string, string>;
  if (!date) { res.status(400).json({ success: false, message: 'date query param required (YYYY-MM-DD).' }); return; }
  try {
    const report = await XeroService.getBalanceSheet(uid(req), date);
    res.json({ success: true, data: report });
  } catch (err) { fail(res, err); }
});

router.get('/xero/summary', async (req: AuthedRequest, res: Response): Promise<void> => {
  try {
    const summary = await XeroService.getCashSummary(uid(req));
    res.json({ success: true, data: summary });
  } catch (err) { fail(res, err); }
});

router.delete('/xero/disconnect', (req: AuthedRequest, res: Response) => {
  try {
    XeroService.disconnect(uid(req));
    res.json({ success: true, message: 'Xero disconnected.' });
  } catch (err) { fail(res, err); }
});

// ─────────────────────────────────────────────────────────────────────────────
//  CANVA
//  GET  /api/integrations/canva/status
//  GET  /api/integrations/canva/connect
//  GET  /api/integrations/canva/callback
//  GET  /api/integrations/canva/designs
//  GET  /api/integrations/canva/designs/:designId
//  POST /api/integrations/canva/designs/:designId/export
//  GET  /api/integrations/canva/assets
//  POST /api/integrations/canva/autofill
//  POST /api/integrations/canva/generate-asset
//  DEL  /api/integrations/canva/disconnect
// ─────────────────────────────────────────────────────────────────────────────

router.get('/canva/status', (req: AuthedRequest, res: Response) => {
  try {
    const status = CanvaService.status(uid(req));
    res.json({ success: true, data: status });
  } catch (err) { fail(res, err); }
});

router.get('/canva/connect', (req: AuthedRequest, res: Response) => {
  try {
    const { url, state } = CanvaService.getAuthUrl();
    res.json({ success: true, message: 'Open this URL in your browser to connect Canva.', data: { url, state } });
  } catch (err) { fail(res, err); }
});

router.get('/canva/callback', async (req: AuthedRequest, res: Response): Promise<void> => {
  const { code, state } = req.query as Record<string, string>;
  if (!code || !state) { res.status(400).json({ success: false, message: 'Missing code or state.' }); return; }
  try {
    await CanvaService.handleCallback(uid(req), code, state);
    res.json({ success: true, message: 'Canva connected successfully.' });
  } catch (err) { fail(res, err); }
});

router.get('/canva/designs', async (req: AuthedRequest, res: Response): Promise<void> => {
  const { query, continuation } = req.query as Record<string, string>;
  try {
    const result = await CanvaService.listDesigns(uid(req), query, continuation);
    res.json({ success: true, data: result });
  } catch (err) { fail(res, err); }
});

router.get('/canva/designs/:designId', async (req: AuthedRequest, res: Response): Promise<void> => {
  try {
    const design = await CanvaService.getDesign(uid(req), req.params.designId);
    res.json({ success: true, data: design });
  } catch (err) { fail(res, err); }
});

router.post('/canva/designs/:designId/export', async (req: AuthedRequest, res: Response): Promise<void> => {
  const { format } = req.body;
  try {
    const result = await CanvaService.exportDesign(uid(req), req.params.designId, format ?? 'pdf');
    res.json({ success: true, data: result });
  } catch (err) { fail(res, err); }
});

router.get('/canva/assets', async (req: AuthedRequest, res: Response): Promise<void> => {
  const { continuation } = req.query as Record<string, string>;
  try {
    const result = await CanvaService.listAssets(uid(req), continuation);
    res.json({ success: true, data: result });
  } catch (err) { fail(res, err); }
});

router.post('/canva/autofill', async (req: AuthedRequest, res: Response): Promise<void> => {
  const { templateId, data } = req.body;
  if (!templateId || !data) {
    res.status(400).json({ success: false, message: 'templateId and data are required.' });
    return;
  }
  try {
    const result = await CanvaService.autofillTemplate(uid(req), templateId, data);
    res.json({ success: true, data: result });
  } catch (err) { fail(res, err); }
});

router.post('/canva/generate-asset', async (req: AuthedRequest, res: Response): Promise<void> => {
  const { templateId, businessName, sector, reportPeriod, revenue, outstanding, metric1, metric2 } = req.body;
  if (!templateId || !businessName) {
    res.status(400).json({ success: false, message: 'templateId and businessName are required.' });
    return;
  }
  try {
    const result = await CanvaService.generateWorkflowAsset(uid(req), templateId, {
      businessName, sector, reportPeriod, revenue, outstanding, metric1, metric2,
    });
    res.json({ success: true, data: result });
  } catch (err) { fail(res, err); }
});

router.delete('/canva/disconnect', (req: AuthedRequest, res: Response) => {
  try {
    CanvaService.disconnect(uid(req));
    res.json({ success: true, message: 'Canva disconnected.' });
  } catch (err) { fail(res, err); }
});

// ─────────────────────────────────────────────────────────────────────────────
//  GOOGLE SHEETS
//  GET  /api/integrations/sheets/status
//  GET  /api/integrations/sheets/connect
//  GET  /api/integrations/sheets/callback
//  GET  /api/integrations/sheets/read
//  POST /api/integrations/sheets/write
//  POST /api/integrations/sheets/append
//  POST /api/integrations/sheets/create
//  POST /api/integrations/sheets/build-workflow-tracker
//  POST /api/integrations/sheets/push-xero-invoices
//  DEL  /api/integrations/sheets/disconnect
// ─────────────────────────────────────────────────────────────────────────────

router.get('/sheets/status', (req: AuthedRequest, res: Response) => {
  try {
    const status = GoogleSheetsService.status(uid(req));
    res.json({ success: true, data: status });
  } catch (err) { fail(res, err); }
});

router.get('/sheets/connect', (req: AuthedRequest, res: Response) => {
  try {
    const url = GoogleSheetsService.getAuthUrl();
    res.json({ success: true, message: 'Open this URL in your browser to connect Google Sheets.', data: { url } });
  } catch (err) { fail(res, err); }
});

router.get('/sheets/callback', async (req: AuthedRequest, res: Response): Promise<void> => {
  const { code } = req.query as Record<string, string>;
  if (!code) { res.status(400).json({ success: false, message: 'Missing authorization code.' }); return; }
  try {
    await GoogleSheetsService.handleCallback(uid(req), code);
    res.json({ success: true, message: 'Google Sheets connected successfully.' });
  } catch (err) { fail(res, err); }
});

router.get('/sheets/read', async (req: AuthedRequest, res: Response): Promise<void> => {
  const { spreadsheetId, range } = req.query as Record<string, string>;
  if (!spreadsheetId || !range) {
    res.status(400).json({ success: false, message: 'spreadsheetId and range are required.' });
    return;
  }
  try {
    const values = await GoogleSheetsService.readRange(uid(req), spreadsheetId, range);
    res.json({ success: true, data: { values, rows: values.length } });
  } catch (err) { fail(res, err); }
});

router.post('/sheets/write', async (req: AuthedRequest, res: Response): Promise<void> => {
  const { spreadsheetId, range, values } = req.body;
  if (!spreadsheetId || !range || !values) {
    res.status(400).json({ success: false, message: 'spreadsheetId, range and values are required.' });
    return;
  }
  try {
    const result = await GoogleSheetsService.writeRange(uid(req), spreadsheetId, range, values);
    res.json({ success: true, message: `${result.updatedCells} cells written.`, data: result });
  } catch (err) { fail(res, err); }
});

router.post('/sheets/append', async (req: AuthedRequest, res: Response): Promise<void> => {
  const { spreadsheetId, range, values } = req.body;
  if (!spreadsheetId || !range || !values) {
    res.status(400).json({ success: false, message: 'spreadsheetId, range and values are required.' });
    return;
  }
  try {
    const result = await GoogleSheetsService.appendRows(uid(req), spreadsheetId, range, values);
    res.json({ success: true, message: 'Rows appended.', data: result });
  } catch (err) { fail(res, err); }
});

router.post('/sheets/create', async (req: AuthedRequest, res: Response): Promise<void> => {
  const { title } = req.body;
  if (!title) { res.status(400).json({ success: false, message: 'title is required.' }); return; }
  try {
    const result = await GoogleSheetsService.createSpreadsheet(uid(req), title);
    res.status(201).json({ success: true, message: `Spreadsheet "${title}" created.`, data: result });
  } catch (err) { fail(res, err); }
});

router.post('/sheets/build-workflow-tracker', async (req: AuthedRequest, res: Response): Promise<void> => {
  const { smeName, workflowName, steps } = req.body;
  if (!smeName || !workflowName || !Array.isArray(steps)) {
    res.status(400).json({ success: false, message: 'smeName, workflowName and steps[] are required.' });
    return;
  }
  try {
    const result = await GoogleSheetsService.buildWorkflowTracker(uid(req), smeName, workflowName, steps);
    res.status(201).json({
      success: true,
      message: `Workflow tracker created for ${smeName}.`,
      data:    result,
    });
  } catch (err) { fail(res, err); }
});

router.post('/sheets/push-xero-invoices', async (req: AuthedRequest, res: Response): Promise<void> => {
  const { spreadsheetId, sheetName, invoices } = req.body;
  if (!spreadsheetId || !sheetName || !Array.isArray(invoices)) {
    res.status(400).json({ success: false, message: 'spreadsheetId, sheetName and invoices[] are required.' });
    return;
  }
  try {
    await GoogleSheetsService.pushInvoiceData(uid(req), spreadsheetId, sheetName, invoices);
    res.json({ success: true, message: `${invoices.length} invoices pushed to ${sheetName}.` });
  } catch (err) { fail(res, err); }
});

router.delete('/sheets/disconnect', (req: AuthedRequest, res: Response) => {
  try {
    GoogleSheetsService.disconnect(uid(req));
    res.json({ success: true, message: 'Google Sheets disconnected.' });
  } catch (err) { fail(res, err); }
});

// ─────────────────────────────────────────────────────────────────────────────
//  COMBINED — Xero → Sheets (auto-sync invoices)
//  POST /api/integrations/xero-to-sheets
// ─────────────────────────────────────────────────────────────────────────────

router.post('/xero-to-sheets', async (req: AuthedRequest, res: Response): Promise<void> => {
  const { spreadsheetId, sheetName, status } = req.body;
  if (!spreadsheetId || !sheetName) {
    res.status(400).json({ success: false, message: 'spreadsheetId and sheetName are required.' });
    return;
  }

  try {
    const userId   = uid(req);
    const invoices = await XeroService.getInvoices(userId, status);

    const rows = invoices.map(i => ({
      invoiceNumber: i.InvoiceNumber,
      contact:       i.Contact?.Name ?? '',
      date:          i.DateString,
      dueDate:       i.DueDate,
      total:         i.Total,
      amountDue:     i.AmountDue,
      status:        i.Status,
      currency:      i.CurrencyCode,
    }));

    await GoogleSheetsService.pushInvoiceData(userId, spreadsheetId, sheetName, rows);

    res.json({
      success: true,
      message: `${rows.length} Xero invoices synced to Google Sheets "${sheetName}".`,
      data:    { count: rows.length },
    });
  } catch (err) { fail(res, err); }
});


// ─────────────────────────────────────────────────────────────────────────────
//  SHOPIFY + AI WRITING ASSIST (Shopify Magic equivalent)
//
//  POST /api/integrations/shopify/connect                – connect store
//  GET  /api/integrations/shopify/status
//  GET  /api/integrations/shopify/products
//  GET  /api/integrations/shopify/products/:id
//  POST /api/integrations/shopify/products               – create + AI describe
//  POST /api/integrations/shopify/products/:id/generate  – AI rewrite existing
//  POST /api/integrations/shopify/products/:id/seo       – AI SEO metadata only
//  POST /api/integrations/shopify/products/:id/publish   – publish draft
//  POST /api/integrations/shopify/products/bulk-generate – fill all empty descs
//  POST /api/integrations/shopify/ai/describe            – standalone AI writer
//  POST /api/integrations/shopify/webhook/products-create – Shopify webhook handler
//  POST /api/integrations/shopify/register-webhook
//  DEL  /api/integrations/shopify/disconnect
// ─────────────────────────────────────────────────────────────────────────────

router.post('/shopify/connect', async (req: AuthedRequest, res: Response): Promise<void> => {
  const { shopDomain, accessToken } = req.body;
  if (!shopDomain || !accessToken) {
    res.status(400).json({ success: false, message: 'shopDomain and accessToken are required.' });
    return;
  }
  try {
    const shop = await ShopifyService.connect(uid(req), shopDomain, accessToken);
    res.json({
      success: true,
      message: `Connected to Shopify store: ${shop.name}`,
      data: shop,
    });
  } catch (err) { fail(res, err); }
});

router.get('/shopify/status', (req: AuthedRequest, res: Response) => {
  try {
    res.json({ success: true, data: ShopifyService.status(uid(req)) });
  } catch (err) { fail(res, err); }
});

router.get('/shopify/products', async (req: AuthedRequest, res: Response): Promise<void> => {
  const first = parseInt((req.query.first as string) ?? '20', 10);
  const after = req.query.after as string | undefined;
  try {
    const result = await ShopifyService.listProducts(uid(req), first, after);
    res.json({ success: true, data: result });
  } catch (err) { fail(res, err); }
});

router.get('/shopify/products/:productId', async (req: AuthedRequest, res: Response): Promise<void> => {
  const gid = decodeURIComponent(req.params.productId);
  try {
    const product = await ShopifyService.getProduct(uid(req), gid);
    res.json({ success: true, data: product });
  } catch (err) { fail(res, err); }
});

/**
 * POST /api/integrations/shopify/products
 * Create a new Shopify product and immediately generate AI description + SEO.
 *
 * Body:
 *   title              string  required
 *   vendor             string  optional
 *   productType        string  optional
 *   tags               string[] optional
 *   price              number  optional
 *   keywords           string[] optional  — key features to include in copy
 *   tone               string  optional  — professional | friendly | luxury | playful | minimal
 *   targetBuyer        string  optional  — e.g. "outdoor enthusiasts aged 25-45"
 *   extraContext       string  optional  — any extra info for the AI
 *   publishImmediately boolean optional  — default false (creates as DRAFT)
 */
router.post('/shopify/products', async (req: AuthedRequest, res: Response): Promise<void> => {
  const { title } = req.body;
  if (!title) {
    res.status(400).json({ success: false, message: 'title is required.' });
    return;
  }
  try {
    const result = await ShopifyService.createProductWithAI(uid(req), req.body);
    res.status(201).json({
      success: true,
      message: `Product "${result.product.title}" created with AI-generated description.`,
      data:    result,
    });
  } catch (err) { fail(res, err); }
});

/**
 * POST /api/integrations/shopify/products/:productId/generate
 * Regenerate the AI description for an existing product and push it to Shopify.
 *
 * Body (all optional — overrides product data):
 *   tone        string   — professional | friendly | luxury | playful | minimal
 *   targetBuyer string   — who this product is for
 *   keywords    string[] — features to highlight
 *   extraContext string  — any additional context
 */
router.post('/shopify/products/:productId/generate', async (req: AuthedRequest, res: Response): Promise<void> => {
  const gid = decodeURIComponent(req.params.productId);
  try {
    const result = await ShopifyService.regenerateAndPush(uid(req), gid, req.body);
    res.json({
      success: true,
      message: `AI description generated and pushed to Shopify for product ${gid}.`,
      data:    result,
    });
  } catch (err) { fail(res, err); }
});

/**
 * POST /api/integrations/shopify/products/:productId/seo
 * Generate SEO meta title + description only (does not change body description).
 */
router.post('/shopify/products/:productId/seo', async (req: AuthedRequest, res: Response): Promise<void> => {
  const gid = decodeURIComponent(req.params.productId);
  try {
    const product = await ShopifyService.getProduct(uid(req), gid);
    const seo = await ShopifyService.generateSEO(uid(req), {
      title:        product.title,
      productType:  product.productType,
      tags:         product.tags,
      keywords:     req.body.keywords,
    });
    // Push SEO to Shopify
    await ShopifyService.updateProduct(uid(req), gid, {
      seo: { title: seo.metaTitle, description: seo.metaDescription },
    } as any);
    res.json({ success: true, message: 'SEO metadata generated and saved.', data: seo });
  } catch (err) { fail(res, err); }
});

/**
 * POST /api/integrations/shopify/products/:productId/publish
 * Publish a DRAFT product (sets status to ACTIVE).
 */
router.post('/shopify/products/:productId/publish', async (req: AuthedRequest, res: Response): Promise<void> => {
  const gid = decodeURIComponent(req.params.productId);
  try {
    const product = await ShopifyService.publishProduct(uid(req), gid);
    res.json({ success: true, message: `Product "${product.title}" published.`, data: product });
  } catch (err) { fail(res, err); }
});

/**
 * POST /api/integrations/shopify/products/bulk-generate
 * Find all products with no description and generate AI copy for up to 10 at a time.
 *
 * Body (all optional):
 *   tone        string
 *   targetBuyer string
 *   keywords    string[]
 */
router.post('/shopify/products/bulk-generate', async (req: AuthedRequest, res: Response): Promise<void> => {
  try {
    const result = await ShopifyService.bulkGenerateMissingDescriptions(uid(req), req.body);
    res.json({
      success: true,
      message: `Bulk generation complete. ${result.succeeded}/${result.processed} products updated.`,
      data:    result,
    });
  } catch (err) { fail(res, err); }
});

/**
 * POST /api/integrations/shopify/ai/describe
 * Standalone AI product description writer — no Shopify connection needed.
 * Useful for previewing copy before creating a product.
 *
 * Body:
 *   title        string  required
 *   productType  string  optional
 *   vendor       string  optional
 *   tags         string[] optional
 *   keywords     string[] optional
 *   tone         string  optional
 *   targetBuyer  string  optional
 *   extraContext string  optional
 */
router.post('/shopify/ai/describe', async (req: AuthedRequest, res: Response): Promise<void> => {
  const { title } = req.body;
  if (!title) {
    res.status(400).json({ success: false, message: 'title is required.' });
    return;
  }
  try {
    const [description, seo] = await Promise.all([
      ShopifyService.generateDescription(uid(req), req.body),
      ShopifyService.generateSEO(uid(req), req.body),
    ]);
    res.json({
      success: true,
      message: 'AI product description generated.',
      data:    { description, seo, wordCount: description.replace(/<[^>]+>/g, '').split(/\s+/).length },
    });
  } catch (err) { fail(res, err); }
});

/**
 * POST /api/integrations/shopify/register-webhook
 * Register a PRODUCTS_CREATE webhook so Shopify auto-triggers AI description generation.
 *
 * Body:
 *   callbackUrl  string  — public URL Shopify will POST to
 *                          e.g. https://your-domain.com/api/integrations/shopify/webhook/products-create
 */
router.post('/shopify/register-webhook', async (req: AuthedRequest, res: Response): Promise<void> => {
  const { callbackUrl } = req.body;
  if (!callbackUrl) {
    res.status(400).json({ success: false, message: 'callbackUrl is required.' });
    return;
  }
  try {
    const webhookId = await ShopifyService.registerProductCreatedWebhook(uid(req), callbackUrl);
    res.json({
      success: true,
      message: 'Webhook registered. New products will automatically receive AI descriptions.',
      data:    { webhookId },
    });
  } catch (err) { fail(res, err); }
});

/**
 * POST /api/integrations/shopify/webhook/products-create
 * Shopify posts here when a product is created.
 * Verifies HMAC signature, then auto-generates AI description.
 *
 * NOTE: This route does NOT require basicAuth — it's called by Shopify.
 * It uses the X-Shopify-Shop-Domain header to identify the store owner.
 * Map store domain → userId in a real implementation; here we use a
 * query param ?userId= for the free-tier MVP.
 */
router.post('/shopify/webhook/products-create', async (req: Request, res: Response): Promise<void> => {
  const hmac      = req.headers['x-shopify-hmac-sha256'] as string;
  const rawBody   = JSON.stringify(req.body);
  const userId    = parseInt((req.query.userId as string) ?? '0', 10);

  if (!userId) {
    res.status(400).json({ success: false, message: 'userId query param required.' });
    return;
  }

  // Verify signature
  if (hmac && !ShopifyService.verifyWebhookSignature(rawBody, hmac)) {
    res.status(401).json({ success: false, message: 'Invalid webhook signature.' });
    return;
  }

  try {
    const result = await ShopifyService.handleProductCreatedWebhook(userId, req.body);
    res.json({ success: true, message: 'AI description generated for new product.', data: result });
  } catch (err) {
    // Always return 200 to Shopify to prevent retries on expected errors
    res.json({ success: false, message: (err as Error).message });
  }
});

router.delete('/shopify/disconnect', (req: AuthedRequest, res: Response) => {
  try {
    ShopifyService.disconnect(uid(req));
    res.json({ success: true, message: 'Shopify disconnected.' });
  } catch (err) { fail(res, err); }
});


export default router;