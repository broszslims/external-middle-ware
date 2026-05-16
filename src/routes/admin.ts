import { Router, Response } from 'express';
import { basicAuth, requireAdmin, type AuthedRequest } from '../middleware/auth';
import { AuthError } from '../lib/errors';
import { AdminService } from '../services/admin-service';
import {
  adminCreateUserSchema,
  adminUpdateUserSchema,
  adminSetStatusSchema,
  adminResetPasswordSchema,
} from '../lib/validation';

const router = Router();

// All admin routes require authentication AND the admin module flag.
router.use(basicAuth, requireAdmin);

// ─────────────────────────────────────────────────────────────────────────────
//  Helpers
// ─────────────────────────────────────────────────────────────────────────────

function fail(res: Response, err: unknown): void {
  if (err instanceof AuthError) {
    // 404 for "not found" messages, 409 for duplicates, 400 for everything else
    const msg = (err as Error).message;
    if (msg.includes('not found')) {
      res.status(404).json({ success: false, message: msg });
      return;
    }
    if (msg.includes('already exists') || msg.includes('already uses')) {
      res.status(409).json({ success: false, message: msg });
      return;
    }
    res.status(400).json({ success: false, message: msg });
    return;
  }
  console.error('[admin] unhandled error:', err);
  res.status(500).json({ success: false, message: 'An unexpected error occurred.' });
}

// ─────────────────────────────────────────────────────────────────────────────
//  GET /api/admin/users
//
//  Query params:
//    page   (default 0)
//    size   (default 20, max 100)
//    status (optional) – Active | Pending | Inactive
//    search (optional) – partial match on name / email / org
// ─────────────────────────────────────────────────────────────────────────────

router.get('/users', async (req: AuthedRequest, res: Response): Promise<void> => {
  const page   = Math.max(0, parseInt((req.query.page   as string) ?? '0',  10));
  const size   = Math.min(100, Math.max(1, parseInt((req.query.size as string) ?? '20', 10)));
  const status = req.query.status as string | undefined;
  const search = req.query.search as string | undefined;

  try {
    const result = await AdminService.listUsers(page, size, status, search);
    res.json({ success: true, message: 'OK', data: result });
  } catch (err) {
    fail(res, err);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
//  GET /api/admin/users/:id
// ─────────────────────────────────────────────────────────────────────────────

router.get('/users/:id', async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id)) {
    res.status(400).json({ success: false, message: 'Invalid user ID.' });
    return;
  }

  try {
    const user = await AdminService.getUser(id);
    res.json({ success: true, message: 'OK', data: user });
  } catch (err) {
    fail(res, err);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
//  POST /api/admin/users
//
//  Body (all required unless noted):
//    email, password, contactName, organization, category
//    titleRole?  module  status  authType?
// ─────────────────────────────────────────────────────────────────────────────

router.post('/users', async (req: AuthedRequest, res: Response): Promise<void> => {
  const parsed = adminCreateUserSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: parsed.error.errors.map((e) => e.message).join('; '),
      errors: parsed.error.errors,
    });
    return;
  }

  try {
    const user = await AdminService.createUser(parsed.data);
    res.status(201).json({
      success: true,
      message: `User '${user.contactName}' created successfully.`,
      data: user,
    });
  } catch (err) {
    fail(res, err);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
//  PUT /api/admin/users/:id
//
//  Partial update — only supply the fields you want to change.
//  Does NOT touch password_hash (use /reset-password for that).
// ─────────────────────────────────────────────────────────────────────────────

router.put('/users/:id', async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id)) {
    res.status(400).json({ success: false, message: 'Invalid user ID.' });
    return;
  }

  const parsed = adminUpdateUserSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: parsed.error.errors.map((e) => e.message).join('; '),
      errors: parsed.error.errors,
    });
    return;
  }

  try {
    const user = await AdminService.updateUser(id, parsed.data);
    res.json({
      success: true,
      message: `User #${id} updated successfully.`,
      data: user,
    });
  } catch (err) {
    fail(res, err);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
//  PATCH /api/admin/users/:id/status
//
//  Quick status change without touching other fields.
//  Body: { status: "Active" | "Pending" | "Inactive" }
// ─────────────────────────────────────────────────────────────────────────────

router.patch('/users/:id/status', async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id)) {
    res.status(400).json({ success: false, message: 'Invalid user ID.' });
    return;
  }

  const parsed = adminSetStatusSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: parsed.error.errors.map((e) => e.message).join('; '),
      errors: parsed.error.errors,
    });
    return;
  }

  try {
    const user = await AdminService.setStatus(id, parsed.data.status);
    res.json({
      success: true,
      message: `User #${id} status set to '${parsed.data.status}'.`,
      data: user,
    });
  } catch (err) {
    fail(res, err);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
//  PATCH /api/admin/users/:id/reset-password
//
//  Admin sets a new password on behalf of a user (no old-password required).
//  Body: { newPassword: string }
// ─────────────────────────────────────────────────────────────────────────────

router.patch(
  '/users/:id/reset-password',
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) {
      res.status(400).json({ success: false, message: 'Invalid user ID.' });
      return;
    }

    const parsed = adminResetPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: parsed.error.errors.map((e) => e.message).join('; '),
        errors: parsed.error.errors,
      });
      return;
    }

    try {
      await AdminService.resetPassword(id, parsed.data.newPassword);
      res.json({ success: true, message: `Password reset for user #${id}.` });
    } catch (err) {
      fail(res, err);
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
//  DELETE /api/admin/users/:id
//
//  Hard delete. Returns 204 No Content on success.
//  Self-deletion is blocked — an admin cannot delete their own account.
// ─────────────────────────────────────────────────────────────────────────────

router.delete('/users/:id', async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id)) {
    res.status(400).json({ success: false, message: 'Invalid user ID.' });
    return;
  }

  // Prevent the acting admin from deleting their own account
  if (req.user?.id === id) {
    res.status(403).json({
      success: false,
      message: 'You cannot delete your own account.',
    });
    return;
  }

  try {
    await AdminService.deleteUser(id);
    res.status(204).send();
  } catch (err) {
    fail(res, err);
  }
});

export default router;
