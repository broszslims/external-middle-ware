/**
 * /api/integrations/:provider/* — read/write operations against connected accounts.
 *
 * All endpoints require basicAuth; tier gating is applied per provider.
 */

import { Router, Response } from 'express';
import { basicAuth, type AuthedRequest } from '../middleware/auth';
import { requireSubscription } from '../middleware/subscription';
import { XeroService } from '../services/xero-service';
import { CanvaService } from '../services/canva-service';
import { GoogleSheetsService } from '../services/google-sheets-service';
import { ShopifyService } from '../services/shopify-service';

const router = Router();
router.use(basicAuth);

function uid(req: AuthedRequest): number {
  if (!req.user?.id) throw new Error('User not authenticated.');
  return req.user.id;
}
const ok = (res: Response, data: unknown) => res.json({ success: true, data });
const fail = (res: Response, err: unknown, code = 500) =>
  res.status(code).json({ success: false, message: (err as Error)?.message ?? 'Unexpected error' });

const gateWorkflow = requireSubscription('WORKFLOW_AUTOMATION', 'ENTERPRISE');
const gateFree = requireSubscription('FREE', 'WORKFLOW_AUTOMATION', 'ENTERPRISE');

// ─── XERO ────────────────────────────────────────────────────────────────
router.get('/xero/tenants', gateWorkflow, async (req: AuthedRequest, res) => {
  try { ok(res, await XeroService.getTenants(uid(req))); } catch (e) { fail(res, e); }
});
router.post('/xero/select-tenant', gateWorkflow, async (req: AuthedRequest, res) => {
  try {
    await XeroService.selectTenant(uid(req), req.body.tenantId);
    ok(res, { message: 'Tenant selected.' });
  } catch (e) { fail(res, e); }
});
router.get('/xero/invoices', gateWorkflow, async (req: AuthedRequest, res) => {
  const status = req.query.status as string | undefined;
  const page = req.query.page ? Number(req.query.page) : 1;
  try { ok(res, await XeroService.getInvoices(uid(req), status, page)); } catch (e) { fail(res, e); }
});
router.get('/xero/invoices/outstanding', gateWorkflow, async (req: AuthedRequest, res) => {
  try { ok(res, await XeroService.getOutstandingInvoices(uid(req))); } catch (e) { fail(res, e); }
});
router.get('/xero/invoices/overdue', gateWorkflow, async (req: AuthedRequest, res) => {
  try { ok(res, await XeroService.getOverdueInvoices(uid(req))); } catch (e) { fail(res, e); }
});
router.get('/xero/contacts', gateWorkflow, async (req: AuthedRequest, res) => {
  try { ok(res, await XeroService.getContacts(uid(req), req.query.search as string | undefined)); } catch (e) { fail(res, e); }
});
router.get('/xero/accounts', gateWorkflow, async (req: AuthedRequest, res) => {
  try { ok(res, await XeroService.getAccounts(uid(req))); } catch (e) { fail(res, e); }
});
router.get('/xero/reports/profit-loss', gateWorkflow, async (req: AuthedRequest, res) => {
  const { fromDate, toDate } = req.query as Record<string, string>;
  if (!fromDate || !toDate) return fail(res, new Error('fromDate and toDate are required'), 400);
  try { ok(res, await XeroService.getProfitAndLoss(uid(req), fromDate, toDate)); } catch (e) { fail(res, e); }
});
router.get('/xero/reports/balance-sheet', gateWorkflow, async (req: AuthedRequest, res) => {
  const date = req.query.date as string;
  if (!date) return fail(res, new Error('date is required'), 400);
  try { ok(res, await XeroService.getBalanceSheet(uid(req), date)); } catch (e) { fail(res, e); }
});
router.get('/xero/summary', gateWorkflow, async (req: AuthedRequest, res) => {
  try { ok(res, await XeroService.getCashSummary(uid(req))); } catch (e) { fail(res, e); }
});

// ─── SHOPIFY ─────────────────────────────────────────────────────────────
router.get('/shopify/products', gateWorkflow, async (req: AuthedRequest, res) => {
  const first = req.query.first ? Number(req.query.first) : 20;
  const after = req.query.after as string | undefined;
  try { ok(res, await ShopifyService.listProducts(uid(req), first, after)); } catch (e) { fail(res, e); }
});
router.get('/shopify/products/:id', gateWorkflow, async (req: AuthedRequest, res) => {
  try { ok(res, await ShopifyService.getProduct(uid(req), req.params.id)); } catch (e) { fail(res, e); }
});
router.post('/shopify/products', gateWorkflow, async (req: AuthedRequest, res) => {
  try { ok(res, await ShopifyService.createProductWithAI(uid(req), req.body)); } catch (e) { fail(res, e); }
});
router.patch('/shopify/products/:id', gateWorkflow, async (req: AuthedRequest, res) => {
  try { ok(res, await ShopifyService.updateProduct(uid(req), req.params.id, req.body)); } catch (e) { fail(res, e); }
});
router.post('/shopify/products/:id/generate', gateWorkflow, async (req: AuthedRequest, res) => {
  try { ok(res, await ShopifyService.generateDescription(uid(req), req.body)); } catch (e) { fail(res, e); }
});
router.post('/shopify/products/:id/seo', gateWorkflow, async (req: AuthedRequest, res) => {
  try { ok(res, await ShopifyService.generateSEO(uid(req), req.body)); } catch (e) { fail(res, e); }
});
router.post('/shopify/products/:id/publish', gateWorkflow, async (req: AuthedRequest, res) => {
  try { ok(res, await ShopifyService.publishProduct(uid(req), req.params.id)); } catch (e) { fail(res, e); }
});
router.post('/shopify/products/:id/regenerate', gateWorkflow, async (req: AuthedRequest, res) => {
  try { ok(res, await ShopifyService.regenerateAndPush(uid(req), req.params.id, req.body)); } catch (e) { fail(res, e); }
});
router.post('/shopify/products/bulk-generate', gateWorkflow, async (req: AuthedRequest, res) => {
  try { ok(res, await ShopifyService.bulkGenerateMissingDescriptions(uid(req), req.body)); } catch (e) { fail(res, e); }
});
router.post('/shopify/register-webhook', gateWorkflow, async (req: AuthedRequest, res) => {
  try { ok(res, await ShopifyService.registerProductCreatedWebhook(uid(req), req.body.callbackUrl)); } catch (e) { fail(res, e); }
});

// ─── CANVA ───────────────────────────────────────────────────────────────
router.get('/canva/designs', gateWorkflow, async (req: AuthedRequest, res) => {
  const q = req.query.q as string | undefined;
  const token = req.query.continuationToken as string | undefined;
  try { ok(res, await CanvaService.listDesigns(uid(req), q, token)); } catch (e) { fail(res, e); }
});
router.get('/canva/designs/:id', gateWorkflow, async (req: AuthedRequest, res) => {
  try { ok(res, await CanvaService.getDesign(uid(req), req.params.id)); } catch (e) { fail(res, e); }
});
router.post('/canva/designs/:id/export', gateWorkflow, async (req: AuthedRequest, res) => {
  const format = req.body.format ?? 'pdf';
  try { ok(res, await CanvaService.exportDesign(uid(req), req.params.id, format)); } catch (e) { fail(res, e); }
});
router.get('/canva/assets', gateWorkflow, async (req: AuthedRequest, res) => {
  try { ok(res, await CanvaService.listAssets(uid(req), req.query.continuationToken as string | undefined)); } catch (e) { fail(res, e); }
});
router.post('/canva/autofill', gateWorkflow, async (req: AuthedRequest, res) => {
  try { ok(res, await CanvaService.autofillTemplate(uid(req), req.body.templateId, req.body.fillData)); } catch (e) { fail(res, e); }
});
router.post('/canva/generate-asset', gateWorkflow, async (req: AuthedRequest, res) => {
  try { ok(res, await CanvaService.generateWorkflowAsset(uid(req), req.body.templateId, req.body.smeData)); } catch (e) { fail(res, e); }
});

// ─── GOOGLE SHEETS ───────────────────────────────────────────────────────
router.get('/sheets/read', gateFree, async (req: AuthedRequest, res) => {
  const { spreadsheetId, range } = req.query as Record<string, string>;
  if (!spreadsheetId || !range) return fail(res, new Error('spreadsheetId and range are required'), 400);
  try { ok(res, await GoogleSheetsService.readRange(uid(req), spreadsheetId, range)); } catch (e) { fail(res, e); }
});
router.get('/sheets/info', gateFree, async (req: AuthedRequest, res) => {
  const spreadsheetId = req.query.spreadsheetId as string;
  if (!spreadsheetId) return fail(res, new Error('spreadsheetId is required'), 400);
  try { ok(res, await GoogleSheetsService.getSpreadsheetInfo(uid(req), spreadsheetId)); } catch (e) { fail(res, e); }
});
router.post('/sheets/write', gateFree, async (req: AuthedRequest, res) => {
  const { spreadsheetId, range, values } = req.body;
  try { ok(res, await GoogleSheetsService.writeRange(uid(req), spreadsheetId, range, values)); } catch (e) { fail(res, e); }
});
router.post('/sheets/append', gateFree, async (req: AuthedRequest, res) => {
  const { spreadsheetId, range, values } = req.body;
  try { ok(res, await GoogleSheetsService.appendRows(uid(req), spreadsheetId, range, values)); } catch (e) { fail(res, e); }
});
router.post('/sheets/create', gateFree, async (req: AuthedRequest, res) => {
  try { ok(res, await GoogleSheetsService.createSpreadsheet(uid(req), req.body.title)); } catch (e) { fail(res, e); }
});
router.post('/sheets/add-sheet', gateFree, async (req: AuthedRequest, res) => {
  const { spreadsheetId, sheetTitle } = req.body;
  try { ok(res, await GoogleSheetsService.addSheet(uid(req), spreadsheetId, sheetTitle)); } catch (e) { fail(res, e); }
});

export default router;