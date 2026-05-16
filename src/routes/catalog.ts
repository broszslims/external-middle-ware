import { Router, Response } from 'express';
import { basicAuth, requireAdmin, type AuthedRequest } from '../middleware/auth';
import { AuthError } from '../lib/errors';
import {
  TrainingCatalogService,
  UseCaseCatalogService,
  WorkflowCatalogService,
} from '../services/catalog-service';
import {
  createTrainingResourceSchema,
  updateTrainingResourceSchema,
  createUseCaseTemplateSchema,
  updateUseCaseTemplateSchema,
  createWorkflowTemplateSchema,
  updateWorkflowTemplateSchema,
} from '../lib/validation';

const router = Router();

// ─────────────────────────────────────────────────────────────────────────────
//  Helpers
// ─────────────────────────────────────────────────────────────────────────────

function fail(res: Response, err: unknown): void {
  if (err instanceof AuthError) {
    const msg = err.message;
    if (msg.includes('not found')) {
      res.status(404).json({ success: false, message: msg });
      return;
    }
    res.status(400).json({ success: false, message: msg });
    return;
  }
  console.error('[catalog] unhandled error:', err);
  res.status(500).json({ success: false, message: 'An unexpected error occurred.' });
}

function pageParams(req: AuthedRequest) {
  return {
    page: Math.max(0, parseInt((req.query.page as string) ?? '0', 10)),
    size: Math.min(100, Math.max(1, parseInt((req.query.size as string) ?? '20', 10))),
  };
}

function parseId(raw: string, res: Response): number | null {
  const id = parseInt(raw, 10);
  if (isNaN(id)) {
    res.status(400).json({ success: false, message: 'Invalid ID.' });
    return null;
  }
  return id;
}

// ─────────────────────────────────────────────────────────────────────────────
//  MODULE: AI_TRAINING
//  Table: catalog_training_resources
//
//  GET    /api/catalog/training                 – list (public read, auth optional)
//  GET    /api/catalog/training/:id             – single resource
//  POST   /api/catalog/training                 – create  [ADMIN]
//  PUT    /api/catalog/training/:id             – update  [ADMIN]
//  PATCH  /api/catalog/training/:id/status      – status  [ADMIN]
//  DELETE /api/catalog/training/:id             – delete  [ADMIN]
// ─────────────────────────────────────────────────────────────────────────────

router.get('/training', async (req: AuthedRequest, res: Response): Promise<void> => {
  const { page, size } = pageParams(req);
  const status = req.query.status as string | undefined;
  const sector = req.query.sector as string | undefined;

  try {
    const result = await TrainingCatalogService.list(page, size, status, sector);
    res.json({ success: true, message: 'OK', data: result });
  } catch (err) {
    fail(res, err);
  }
});

router.get('/training/:id', async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseId(req.params.id, res);
  if (id === null) return;

  try {
    const item = await TrainingCatalogService.getOne(id);
    res.json({ success: true, message: 'OK', data: item });
  } catch (err) {
    fail(res, err);
  }
});

router.post('/training', basicAuth, requireAdmin, async (req: AuthedRequest, res: Response): Promise<void> => {
  const parsed = createTrainingResourceSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: parsed.error.errors.map((e) => e.message).join('; '),
      errors: parsed.error.errors,
    });
    return;
  }

  try {
    const item = await TrainingCatalogService.create(parsed.data);
    res.status(201).json({ success: true, message: 'Training resource created.', data: item });
  } catch (err) {
    fail(res, err);
  }
});

router.put('/training/:id', basicAuth, requireAdmin, async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseId(req.params.id, res);
  if (id === null) return;

  const parsed = updateTrainingResourceSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: parsed.error.errors.map((e) => e.message).join('; '),
      errors: parsed.error.errors,
    });
    return;
  }

  try {
    const item = await TrainingCatalogService.update(id, parsed.data);
    res.json({ success: true, message: `Training resource #${id} updated.`, data: item });
  } catch (err) {
    fail(res, err);
  }
});

router.patch('/training/:id/status', basicAuth, requireAdmin, async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseId(req.params.id, res);
  if (id === null) return;

  const { status } = req.body;
  if (!['DRAFT', 'PUBLISHED', 'ARCHIVED'].includes(status)) {
    res.status(400).json({ success: false, message: 'Status must be DRAFT, PUBLISHED, or ARCHIVED.' });
    return;
  }

  try {
    const item = await TrainingCatalogService.update(id, { status });
    res.json({ success: true, message: `Training resource #${id} status set to ${status}.`, data: item });
  } catch (err) {
    fail(res, err);
  }
});

router.delete('/training/:id', basicAuth, requireAdmin, async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseId(req.params.id, res);
  if (id === null) return;

  try {
    await TrainingCatalogService.delete(id);
    res.status(204).send();
  } catch (err) {
    fail(res, err);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
//  MODULE: USE_CASE_PRIORTIZATION
//  Table: catalog_use_case_templates
//
//  GET    /api/catalog/use-cases                – list (auth required)
//  GET    /api/catalog/use-cases/:id            – single template
//  POST   /api/catalog/use-cases                – create  [ADMIN]
//  PUT    /api/catalog/use-cases/:id            – update  [ADMIN]
//  PATCH  /api/catalog/use-cases/:id/status     – status  [ADMIN]
//  DELETE /api/catalog/use-cases/:id            – delete  [ADMIN]
// ─────────────────────────────────────────────────────────────────────────────

router.get('/use-cases', basicAuth, async (req: AuthedRequest, res: Response): Promise<void> => {
  const { page, size } = pageParams(req);
  const status     = req.query.status     as string | undefined;
  const sector     = req.query.sector     as string | undefined;
  const complexity = req.query.complexity as string | undefined;

  try {
    const result = await UseCaseCatalogService.list(page, size, status, sector, complexity);
    res.json({ success: true, message: 'OK', data: result });
  } catch (err) {
    fail(res, err);
  }
});

router.get('/use-cases/:id', basicAuth, async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseId(req.params.id, res);
  if (id === null) return;

  try {
    const item = await UseCaseCatalogService.getOne(id);
    res.json({ success: true, message: 'OK', data: item });
  } catch (err) {
    fail(res, err);
  }
});

router.post('/use-cases', basicAuth, requireAdmin, async (req: AuthedRequest, res: Response): Promise<void> => {
  const parsed = createUseCaseTemplateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: parsed.error.errors.map((e) => e.message).join('; '),
      errors: parsed.error.errors,
    });
    return;
  }

  try {
    const item = await UseCaseCatalogService.create(parsed.data);
    res.status(201).json({ success: true, message: 'Use case template created.', data: item });
  } catch (err) {
    fail(res, err);
  }
});

router.put('/use-cases/:id', basicAuth, requireAdmin, async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseId(req.params.id, res);
  if (id === null) return;

  const parsed = updateUseCaseTemplateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: parsed.error.errors.map((e) => e.message).join('; '),
      errors: parsed.error.errors,
    });
    return;
  }

  try {
    const item = await UseCaseCatalogService.update(id, parsed.data);
    res.json({ success: true, message: `Use case template #${id} updated.`, data: item });
  } catch (err) {
    fail(res, err);
  }
});

router.patch('/use-cases/:id/status', basicAuth, requireAdmin, async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseId(req.params.id, res);
  if (id === null) return;

  const { status } = req.body;
  if (!['DRAFT', 'PUBLISHED', 'ARCHIVED'].includes(status)) {
    res.status(400).json({ success: false, message: 'Status must be DRAFT, PUBLISHED, or ARCHIVED.' });
    return;
  }

  try {
    const item = await UseCaseCatalogService.update(id, { status });
    res.json({ success: true, message: `Use case template #${id} status set to ${status}.`, data: item });
  } catch (err) {
    fail(res, err);
  }
});

router.delete('/use-cases/:id', basicAuth, requireAdmin, async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseId(req.params.id, res);
  if (id === null) return;

  try {
    await UseCaseCatalogService.delete(id);
    res.status(204).send();
  } catch (err) {
    fail(res, err);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
//  MODULE: WORKFLOW_AUTOMATION
//  Table: catalog_workflow_templates
//
//  GET    /api/catalog/workflows                – list (public read)
//  GET    /api/catalog/workflows/:id            – single template
//  POST   /api/catalog/workflows                – create  [ADMIN]
//  PUT    /api/catalog/workflows/:id            – update  [ADMIN]
//  PATCH  /api/catalog/workflows/:id/status     – status  [ADMIN]
//  DELETE /api/catalog/workflows/:id            – delete  [ADMIN]
// ─────────────────────────────────────────────────────────────────────────────

router.get('/workflows', async (req: AuthedRequest, res: Response): Promise<void> => {
  const { page, size } = pageParams(req);
  const status     = req.query.status     as string | undefined;
  const sector     = req.query.sector     as string | undefined;
  const complexity = req.query.complexity as string | undefined;

  try {
    const result = await WorkflowCatalogService.list(page, size, status, sector, complexity);
    res.json({ success: true, message: 'OK', data: result });
  } catch (err) {
    fail(res, err);
  }
});

router.get('/workflows/:id', async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseId(req.params.id, res);
  if (id === null) return;

  try {
    const item = await WorkflowCatalogService.getOne(id);
    res.json({ success: true, message: 'OK', data: item });
  } catch (err) {
    fail(res, err);
  }
});

router.post('/workflows', basicAuth, requireAdmin, async (req: AuthedRequest, res: Response): Promise<void> => {
  const parsed = createWorkflowTemplateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: parsed.error.errors.map((e) => e.message).join('; '),
      errors: parsed.error.errors,
    });
    return;
  }

  try {
    const item = await WorkflowCatalogService.create(parsed.data);
    res.status(201).json({ success: true, message: 'Workflow template created.', data: item });
  } catch (err) {
    fail(res, err);
  }
});

router.put('/workflows/:id', basicAuth, requireAdmin, async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseId(req.params.id, res);
  if (id === null) return;

  const parsed = updateWorkflowTemplateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: parsed.error.errors.map((e) => e.message).join('; '),
      errors: parsed.error.errors,
    });
    return;
  }

  try {
    const item = await WorkflowCatalogService.update(id, parsed.data);
    res.json({ success: true, message: `Workflow template #${id} updated.`, data: item });
  } catch (err) {
    fail(res, err);
  }
});

router.patch('/workflows/:id/status', basicAuth, requireAdmin, async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseId(req.params.id, res);
  if (id === null) return;

  const { status } = req.body;
  if (!['DRAFT', 'PUBLISHED', 'ARCHIVED'].includes(status)) {
    res.status(400).json({ success: false, message: 'Status must be DRAFT, PUBLISHED, or ARCHIVED.' });
    return;
  }

  try {
    const item = await WorkflowCatalogService.update(id, { status });
    res.json({ success: true, message: `Workflow template #${id} status set to ${status}.`, data: item });
  } catch (err) {
    fail(res, err);
  }
});

router.delete('/workflows/:id', basicAuth, requireAdmin, async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseId(req.params.id, res);
  if (id === null) return;

  try {
    await WorkflowCatalogService.delete(id);
    res.status(204).send();
  } catch (err) {
    fail(res, err);
  }
});

export default router;