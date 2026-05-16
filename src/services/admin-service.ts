import bcrypt from 'bcryptjs';
import { getSupabase } from '../lib/supabase';
import { AuthError } from '../lib/errors';
import { toUserDto, type User, type UserDto, type UserStatus } from '../types';

const BCRYPT_ROUNDS = 10;

/** Shape passed to createUser — admin supplies all fields including initial password. */
export interface CreateUserRequest {
  email: string;
  password: string;
  contactName: string;
  organization: string;
  category: string;
  titleRole?: string;
  module: string;
  status: UserStatus;
  authType?: string;
}

/** Shape passed to updateUser — all writable fields except password. */
export interface UpdateUserRequest {
  email?: string;
  contactName?: string;
  organization?: string;
  category?: string;
  titleRole?: string | null;
  module?: string;
  status?: UserStatus;
  authType?: string;
}

export interface PaginatedUsers {
  content: UserDto[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
  last: boolean;
}

// ─────────────────────────────────────────────────────────────────────────────

export class AdminService {

  // ── List users (paginated + optional filters) ──────────────────────────────

  static async listUsers(
    page: number,
    size: number,
    statusFilter?: string,
    search?: string
  ): Promise<PaginatedUsers> {
    const supabase = getSupabase();
    const from = page * size;
    const to = from + size - 1;

    let query = supabase
      .from('users')
      .select('*', { count: 'exact' })
      .order('id', { ascending: true })
      .range(from, to);

    if (statusFilter) {
      query = query.eq('status', statusFilter);
    }

    if (search) {
      // ilike across contact_name, email, organisation
      query = query.or(
        `contact_name.ilike.%${search}%,email.ilike.%${search}%,organization.ilike.%${search}%`
      );
    }

    const { data, error, count } = await query;

    if (error) {
      throw new AuthError(`Failed to list users: ${error.message}`);
    }

    const users = (data ?? []) as User[];
    const total = count ?? 0;

    return {
      content: users.map(toUserDto),
      page,
      size,
      totalElements: total,
      totalPages: Math.ceil(total / size),
      last: total <= to + 1,
    };
  }

  // ── Get single user ────────────────────────────────────────────────────────

  static async getUser(id: number): Promise<UserDto> {
    const supabase = getSupabase();

    const { data, error } = await supabase
      .from('users')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (error || !data) {
      throw new AuthError(`User #${id} not found.`);
    }

    return toUserDto(data as User);
  }

  // ── Create user ────────────────────────────────────────────────────────────

  static async createUser(req: CreateUserRequest): Promise<UserDto> {
    const supabase = getSupabase();

    // Duplicate-email guard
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
        email: req.email.toLowerCase().trim(),
        contact_name: req.contactName,
        organization: req.organization,
        category: req.category,
        title_role: req.titleRole ?? null,
        module: req.module,
        auth_type: req.authType ?? 'Email / Password',
        password_hash: passwordHash,
        status: req.status,
      })
      .select()
      .single();

    if (error || !data) {
      throw new AuthError(error?.message ?? 'Failed to create user.');
    }

    return toUserDto(data as User);
  }

  // ── Update user ────────────────────────────────────────────────────────────

  static async updateUser(id: number, req: UpdateUserRequest): Promise<UserDto> {
    const supabase = getSupabase();

    // Confirm user exists first
    const { data: existing, error: fetchErr } = await supabase
      .from('users')
      .select('id, email')
      .eq('id', id)
      .maybeSingle();

    if (fetchErr || !existing) {
      throw new AuthError(`User #${id} not found.`);
    }

    // If e-mail is changing, guard for duplicates
    if (req.email && req.email.toLowerCase() !== (existing as any).email?.toLowerCase()) {
      const { data: clash } = await supabase
        .from('users')
        .select('id')
        .ilike('email', req.email)
        .neq('id', id)
        .maybeSingle();

      if (clash) {
        throw new AuthError('Another account already uses this email address.');
      }
    }

    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (req.email        !== undefined) patch['email']         = req.email.toLowerCase().trim();
    if (req.contactName  !== undefined) patch['contact_name']  = req.contactName;
    if (req.organization !== undefined) patch['organization']  = req.organization;
    if (req.category     !== undefined) patch['category']      = req.category;
    if (req.titleRole    !== undefined) patch['title_role']    = req.titleRole;
    if (req.module       !== undefined) patch['module']        = req.module;
    if (req.status       !== undefined) patch['status']        = req.status;
    if (req.authType     !== undefined) patch['auth_type']     = req.authType;

    const { data, error } = await supabase
      .from('users')
      .update(patch)
      .eq('id', id)
      .select()
      .single();

    if (error || !data) {
      throw new AuthError(error?.message ?? 'Failed to update user.');
    }

    return toUserDto(data as User);
  }

  // ── Patch status only ──────────────────────────────────────────────────────

  static async setStatus(id: number, status: UserStatus): Promise<UserDto> {
    const supabase = getSupabase();

    const { data, error } = await supabase
      .from('users')
      .update({ status, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single();

    if (error || !data) {
      throw new AuthError(error?.message ?? `Failed to update status for user #${id}.`);
    }

    return toUserDto(data as User);
  }

  // ── Admin reset password ───────────────────────────────────────────────────

  static async resetPassword(id: number, newPassword: string): Promise<void> {
    const supabase = getSupabase();

    const { data: existing } = await supabase
      .from('users')
      .select('id')
      .eq('id', id)
      .maybeSingle();

    if (!existing) {
      throw new AuthError(`User #${id} not found.`);
    }

    const newHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);

    const { error } = await supabase
      .from('users')
      .update({ password_hash: newHash, updated_at: new Date().toISOString() })
      .eq('id', id);

    if (error) {
      throw new AuthError(`Failed to reset password: ${error.message}`);
    }
  }

  // ── Delete user ────────────────────────────────────────────────────────────

  static async deleteUser(id: number): Promise<void> {
    const supabase = getSupabase();

    // Confirm the row exists before deleting so we can return a meaningful error
    const { data: existing } = await supabase
      .from('users')
      .select('id')
      .eq('id', id)
      .maybeSingle();

    if (!existing) {
      throw new AuthError(`User #${id} not found.`);
    }

    const { error } = await supabase
      .from('users')
      .delete()
      .eq('id', id);

    if (error) {
      throw new AuthError(`Failed to delete user: ${error.message}`);
    }
  }
}
