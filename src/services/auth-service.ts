import bcrypt from 'bcryptjs';
import { getSupabase } from '../lib/supabase';
import { AuthError } from '../lib/errors';
import { toUserDto, type AuthResponse, type User, type UserDto } from '../types';

const BCRYPT_ROUNDS = 10;

/**
 * Mirrors the Spring Boot {@code AuthService}.
 */
export class AuthService {

  // ── Register ───────────────────────────────────────────────────────────────

  static async register(req: {
    email: string;
    password: string;
    contactName: string;
    organization?: string;
    category?: string;
    titleRole?: string;
    module?: string;
  }): Promise<UserDto> {
    const supabase = getSupabase();

    const { data: existing } = await supabase
      .from('users')
      .select('id')
      .ilike('email', req.email)
      .maybeSingle();

    if (existing) {
      throw new AuthError('An account with this email already exists.');
    }

    const passwordHash = await bcrypt.hash(req.password, BCRYPT_ROUNDS);

    const { data, error } = await supabase
      .from('users')
      .insert({
        email: req.email.toLowerCase(),
        contact_name: req.contactName,
        organization: req.organization ?? '—',
        category: req.category ?? 'General',
        title_role: req.titleRole ?? null,
        module: req.module ?? 'USE_CASE_PRIORTIZATION',
        auth_type: 'Email / Password',
        password_hash: passwordHash,
        status: 'Pending',
      })
      .select()
      .single();

    if (error || !data) {
      throw new AuthError(error?.message ?? 'Registration failed.');
    }

    return toUserDto(data as User);
  }

  // ── Login ──────────────────────────────────────────────────────────────────

  static async login(req: {
    email: string;
    password: string;
  }): Promise<AuthResponse> {
    const supabase = getSupabase();

    const { data, error } = await supabase
      .from('users')
      .select('*')
      .ilike('email', req.email)
      .maybeSingle();

    if (error || !data) {
      console.warn('[login] user not found:', req.email, 'error:', error?.message);
      throw new AuthError('Invalid email or password.');
    }

    const user = data as User;
    console.log('[login] found user:', {
      id: user.id,
      email: user.email,
      status: user.status,
      auth_type: user.auth_type,
      hash_prefix: user.password_hash?.substring(0, 7),
      hash_length: user.password_hash?.length,
    });

    if (user.status === 'Inactive') {
      throw new AuthError('Account is inactive. Contact your administrator.');
    }
    if (user.auth_type !== 'Email / Password') {
      throw new AuthError(`This account uses ${user.auth_type} authentication.`);
    }
    if (!user.password_hash) {
      throw new AuthError('Account has no password configured.');
    }

    const ok = await bcrypt.compare(req.password, user.password_hash);
    console.log('[login] bcrypt.compare result:', ok);

    if (!ok) {
      throw new AuthError('Invalid email or password.');
    }

    const credential = `${req.email}:${req.password}`;
    const token = Buffer.from(credential, 'utf-8').toString('base64');

    return {
      scheme: 'Basic',
      token,
      user: toUserDto(user),
    };
  }

  // ── Change Password ────────────────────────────────────────────────────────

  static async changePassword(
    email: string,
    currentPassword: string,
    newPassword: string
  ): Promise<void> {
    const supabase = getSupabase();

    const { data, error } = await supabase
      .from('users')
      .select('*')
      .ilike('email', email)
      .maybeSingle();

    if (error || !data) {
      throw new AuthError('User not found.');
    }

    const user = data as User;
    if (!user.password_hash) {
      throw new AuthError('Password change not available for this account.');
    }

    const ok = await bcrypt.compare(currentPassword, user.password_hash);
    if (!ok) {
      throw new AuthError('Current password is incorrect.');
    }

    const newHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);

    const { error: updateError } = await supabase
      .from('users')
      .update({
        password_hash: newHash,
        updated_at: new Date().toISOString(),
      })
      .eq('id', user.id);

    if (updateError) {
      throw new AuthError(`Failed to update password: ${updateError.message}`);
    }
  }
}