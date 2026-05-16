import { z } from 'zod';

export const loginSchema = z.object({
  email: z.string().email('Must be a valid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

export const registerSchema = z.object({
  email: z.string().email('Must be a valid email address'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  contactName: z.string().min(1, 'Contact name is required'),
  organization: z.string().optional(),
  category: z.string().optional(),
  titleRole: z.string().optional(),
  module: z.string().optional(),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: z.string().min(8, 'New password must be at least 8 characters'),
});

export const submitUseCaseSchema = z.object({
  title: z.string().min(1, 'Title is required'),
  description: z.string().min(1, 'Description is required'),
  organization: z.string().min(1, 'Organization is required'),
  sector: z.string().optional(),
  module: z.string().optional(),
});

export const createProgramSchema = z.object({
  title: z.string().min(1, 'Title is required'),
  description: z.string().optional(),
  topic: z.string().optional(),
  module: z.string().optional(),
  programType: z.enum(['WORKSHOP', 'E_LEARNING', 'COHORT', 'WEBINAR', 'COACHING']),
  targetAudience: z.string().optional(),
  durationHours: z.number().int().min(1).max(500).optional(),
  maxEnrolments: z.number().int().min(1).optional(),
  contentUrl: z.string().url().optional(),
});

// ── Admin user-management schemas ─────────────────────────────────────────────

const userStatusEnum = z.enum(['Active', 'Pending', 'Inactive'], {
  errorMap: () => ({ message: "Status must be 'Active', 'Pending', or 'Inactive'" }),
});

const authTypeEnum = z.enum(
  ['Email / Password', 'Magic Link', 'OAuth', 'SSO'],
  { errorMap: () => ({ message: "authType must be one of: Email / Password, Magic Link, OAuth, SSO" }) }
);

/**
 * Admin: create a user from scratch.
 * Unlike self-registration, the admin controls status and module assignment.
 */
export const adminCreateUserSchema = z.object({
  email:        z.string().email('Must be a valid email address'),
  password:     z.string().min(8, 'Password must be at least 8 characters'),
  contactName:  z.string().min(1, 'Contact name is required'),
  organization: z.string().min(1, 'Organization is required'),
  category:     z.string().min(1, 'Category is required'),
  titleRole:    z.string().optional(),
  module:       z.string().min(1, 'Module is required'),
  status:       userStatusEnum.default('Pending'),
  authType:     authTypeEnum.optional(),
});

/**
 * Admin: partial update — any combination of writable fields.
 * Password is excluded; use /reset-password for that.
 */
export const adminUpdateUserSchema = z
  .object({
    email:        z.string().email('Must be a valid email address').optional(),
    contactName:  z.string().min(1, 'Contact name cannot be empty').optional(),
    organization: z.string().min(1, 'Organization cannot be empty').optional(),
    category:     z.string().min(1, 'Category cannot be empty').optional(),
    titleRole:    z.string().nullable().optional(),
    module:       z.string().min(1, 'Module cannot be empty').optional(),
    status:       userStatusEnum.optional(),
    authType:     authTypeEnum.optional(),
  })
  .refine((d) => Object.keys(d).length > 0, {
    message: 'At least one field must be provided for update.',
  });

/** Admin: quick status-only patch. */
export const adminSetStatusSchema = z.object({
  status: userStatusEnum,
});

/** Admin: set a new password without knowing the old one. */
export const adminResetPasswordSchema = z.object({
  newPassword: z.string().min(8, 'New password must be at least 8 characters'),
});

// ─────────────────────────────────────────────────────────────────────────────

export const createTemplateSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  description: z.string().optional(),
  category: z.string().optional(),
  sector: z.string().optional(),
  stepsJson: z.string().optional(),
  estimatedHoursSaved: z.number().optional(),
  complexity: z.enum(['LOW', 'MEDIUM', 'HIGH']).optional(),
});

// ── Catalog schemas ───────────────────────────────────────────────────────────

const catalogStatusEnum = z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED'], {
  errorMap: () => ({ message: "Status must be DRAFT, PUBLISHED, or ARCHIVED" }),
});

const complexityEnum = z.enum(['LOW', 'MEDIUM', 'HIGH'], {
  errorMap: () => ({ message: "Complexity must be LOW, MEDIUM, or HIGH" }),
});

const resourceTypeEnum = z.enum(
  ['WORKSHOP', 'WEBINAR', 'E_LEARNING', 'PEER_CASE_STUDY', 'PRACTICAL_DEMO', 'COACHING'],
  { errorMap: () => ({ message: "Invalid resource type" }) }
);

// AI_TRAINING
export const createTrainingResourceSchema = z.object({
  title:          z.string().min(1, 'Title is required'),
  description:    z.string().optional(),
  topic:          z.string().optional(),
  resourceType:   resourceTypeEnum,
  targetAudience: z.string().optional(),
  durationHours:  z.number().int().min(1).max(500).optional(),
  contentUrl:     z.string().url('Must be a valid URL').optional(),
  sector:         z.string().optional(),
  tags:           z.string().optional(),   // comma-separated e.g. "retail,SME,beginner"
  status:         catalogStatusEnum.optional(),
});

export const updateTrainingResourceSchema = z
  .object({
    title:          z.string().min(1).optional(),
    description:    z.string().optional(),
    topic:          z.string().optional(),
    resourceType:   resourceTypeEnum.optional(),
    targetAudience: z.string().optional(),
    durationHours:  z.number().int().min(1).max(500).optional(),
    contentUrl:     z.string().url().optional(),
    sector:         z.string().optional(),
    tags:           z.string().optional(),
    status:         catalogStatusEnum.optional(),
  })
  .refine((d) => Object.keys(d).length > 0, { message: 'At least one field must be provided.' });

// USE_CASE_PRIORTIZATION
export const createUseCaseTemplateSchema = z.object({
  title:               z.string().min(1, 'Title is required'),
  description:         z.string().optional(),
  sector:              z.string().optional(),
  workflowArea:        z.string().optional(),
  complexity:          complexityEnum.optional(),
  estimatedRoi:        z.string().optional(),
  implementationWeeks: z.number().int().min(1).optional(),
  toolsRequired:       z.string().optional(),  // comma-separated
  prerequisites:       z.string().optional(),
  priorityScore:       z.number().min(0).max(100).optional(),
  status:              catalogStatusEnum.optional(),
});

export const updateUseCaseTemplateSchema = z
  .object({
    title:               z.string().min(1).optional(),
    description:         z.string().optional(),
    sector:              z.string().optional(),
    workflowArea:        z.string().optional(),
    complexity:          complexityEnum.optional(),
    estimatedRoi:        z.string().optional(),
    implementationWeeks: z.number().int().min(1).optional(),
    toolsRequired:       z.string().optional(),
    prerequisites:       z.string().optional(),
    priorityScore:       z.number().min(0).max(100).optional(),
    status:              catalogStatusEnum.optional(),
  })
  .refine((d) => Object.keys(d).length > 0, { message: 'At least one field must be provided.' });

// WORKFLOW_AUTOMATION
export const createWorkflowTemplateSchema = z.object({
  name:                 z.string().min(1, 'Name is required'),
  description:          z.string().optional(),
  category:             z.string().optional(),
  sector:               z.string().optional(),
  stepsJson:            z.string().optional(),
  estimatedHoursSaved:  z.number().min(0).optional(),
  complexity:           complexityEnum.optional(),
  toolsRequired:        z.string().optional(),  // comma-separated
  implementationOwner:  z.string().optional(),
  status:               catalogStatusEnum.optional(),
});

export const updateWorkflowTemplateSchema = z
  .object({
    name:                 z.string().min(1).optional(),
    description:          z.string().optional(),
    category:             z.string().optional(),
    sector:               z.string().optional(),
    stepsJson:            z.string().optional(),
    estimatedHoursSaved:  z.number().min(0).optional(),
    complexity:           complexityEnum.optional(),
    toolsRequired:        z.string().optional(),
    implementationOwner:  z.string().optional(),
    status:               catalogStatusEnum.optional(),
  })
  .refine((d) => Object.keys(d).length > 0, { message: 'At least one field must be provided.' });