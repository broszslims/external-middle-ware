import { Router, Request, Response, NextFunction } from 'express';
import { AuthService } from '../services/auth-service';
import { AuthError } from '../lib/errors';
import { basicAuth, type AuthedRequest } from '../middleware/auth';
import {
  loginSchema,
  registerSchema,
  changePasswordSchema,
} from '../lib/validation';
import { toUserDto } from '../types';

const router = Router();

/**
 * Maps a validation/auth error to the right HTTP status, then forwards.
 */
function fail(res: Response, err: unknown): void {
  if (err instanceof AuthError) {
    res.status(401).json({ success: false, message: err.message });
    return;
  }
  console.error(err);
  res.status(500).json({ success: false, message: 'An unexpected error occurred.' });
}

// ── Public ────────────────────────────────────────────────────────────────────

router.get('/health', (_req: Request, res: Response): void => {
  res.json({ success: true, message: 'SIIP Platform Service is running.' });
});

router.post('/register', async (req: Request, res: Response): Promise<void> => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: parsed.error.errors.map((e) => e.message).join('; '),
      errors: parsed.error.errors,
    });
    return;
  }
  try {
    const user = await AuthService.register(parsed.data);
    res.status(201).json({
      success: true,
      message: 'Account created successfully. Awaiting administrator activation.',
      data: user,
    });
  } catch (err) {
    fail(res, err);
  }
});

router.post('/login', async (req: Request, res: Response): Promise<void> => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: parsed.error.errors.map((e) => e.message).join('; '),
      errors: parsed.error.errors,
    });
    return;
  }
  try {
    const result = await AuthService.login(parsed.data);
    res.json({ success: true, message: 'Login successful.', data: result });
  } catch (err) {
    fail(res, err);
  }
});

// ── Protected ─────────────────────────────────────────────────────────────────

router.get('/me', basicAuth, (req: AuthedRequest, res: Response): void => {
  res.json({ success: true, message: 'Authenticated.', data: toUserDto(req.user!) });
});

router.put(
  '/change-password',
  basicAuth,
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const parsed = changePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: parsed.error.errors.map((e) => e.message).join('; '),
        errors: parsed.error.errors,
      });
      return;
    }
    try {
      await AuthService.changePassword(
        req.user!.email!,
        parsed.data.currentPassword,
        parsed.data.newPassword
      );
      res.json({ success: true, message: 'Password updated successfully.' });
    } catch (err) {
      fail(res, err);
    }
  }
);

router.post('/logout', basicAuth, (_req: AuthedRequest, res: Response): void => {
  res.json({
    success: true,
    message: 'Logged out. Discard your Authorization header on the client side.',
  });
});

export default router;
