import type { Request, Response, NextFunction } from 'express';
import bcrypt from 'bcryptjs';
import { getSupabase } from '../lib/supabase';
import type { User } from '../types';

/**
 * Express request augmented with the authenticated user.
 */
export interface AuthedRequest extends Request {
  user?: User;
}

/**
 * Middleware that validates the {@code Authorization: Basic <base64>} header
 * against the {@code public.users} table. On success, attaches {@code req.user}.
 *
 * <p>Mirrors the combined behaviour of Spring's {@code BasicAuthenticationFilter}
 * + {@code SiipUserDetailsService.loadUserByUsername} + {@code AuthService.login}.</p>
 */
export async function basicAuth(
  req: AuthedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Basic ')) {
    res.status(401)
       .set('WWW-Authenticate', 'Basic realm="SIIP-Auth"')
       .json({ success: false, message: 'Authentication required.' });
    return;
  }

  try {
    const decoded = Buffer.from(authHeader.slice(6).trim(), 'base64').toString('utf-8');
    const idx = decoded.indexOf(':');
    if (idx === -1) {
      res.status(401).json({ success: false, message: 'Malformed Basic credentials.' });
      return;
    }
    const email = decoded.slice(0, idx);
    const password = decoded.slice(idx + 1);

    const supabase = getSupabase();
    const { data, error } = await supabase
      .from('users')
      .select('*')
      .ilike('email', email)
      .maybeSingle();

    if (error || !data) {
      res.status(401).json({ success: false, message: 'Invalid credentials.' });
      return;
    }

    const user = data as User;
    if (user.status === 'Inactive') {
      res.status(401).json({ success: false, message: 'Account is inactive.' });
      return;
    }
    if (user.auth_type !== 'Email / Password' || !user.password_hash) {
      res.status(401).json({ success: false, message: 'Account does not support password auth.' });
      return;
    }

    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) {
      res.status(401).json({ success: false, message: 'Invalid credentials.' });
      return;
    }

    req.user = user;
    next();
  } catch (err) {
    console.error('Auth middleware error:', err);
    res.status(500).json({ success: false, message: 'Authentication failed.' });
  }
}

/**
 * Authorization helper — equivalent to Spring's {@code @PreAuthorize("hasRole('ADMIN')")}.
 * Users with the {@code AI Advisory} module flag are treated as admins.
 */
export function requireAdmin(
  req: AuthedRequest,
  res: Response,
  next: NextFunction
): void {
  if (!req.user) {
    res.status(401).json({ success: false, message: 'Authentication required.' });
    return;
  }
  // BEFORE

// AFTER
const isAdmin = req.user.module?.split(',').map(m => m.trim()).includes('ADMIN') ?? false;
  if (!isAdmin) {
    res.status(403).json({ success: false, message: 'Access denied. Admin role required.' });
    return;
  }
  next();
}
