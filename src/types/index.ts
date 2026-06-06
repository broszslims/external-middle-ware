// ============================================================================
//  Shared types — mirrors com.uvic.siip.* DTOs from the Java project
// ============================================================================

export type UserStatus = 'Active' | 'Pending' | 'Inactive';
export type AuthType = 'Email / Password' | 'Magic Link' | 'OAuth' | 'SSO';

export interface User {
  id: number;
  category: string;
  organization: string;
  contact_name: string;
  title_role: string | null;
  email: string | null;
  status: UserStatus;
  module: string;
  auth_type: AuthType;
  password_hash: string | null;
  subscription_tier: 'FREE' | 'WORKFLOW_AUTOMATION' | 'ENTERPRISE';   // ← add
  created_at: string;
  updated_at: string;
}

export interface UserDto {
  id: number;
  email: string | null;
  contactName: string;
  organization: string;
  titleRole: string | null;
  category: string;
  module: string;
  status: UserStatus;
  authType: AuthType;
  subscriptionTier: 'FREE' | 'WORKFLOW_AUTOMATION' | 'ENTERPRISE';   // ← add
  createdAt: string;
  updatedAt: string;
}

export interface ApiResponse<T = unknown> {
  success: boolean;
  message: string;
  data?: T;
  errors?: unknown;
}

export interface AuthResponse {
  scheme: 'Basic';
  token: string;
  user: UserDto;
}
export function toUserDto(user: User): UserDto {
  return {
    id: user.id,
    email: user.email,
    contactName: user.contact_name,
    organization: user.organization,
    titleRole: user.title_role,
    category: user.category,
    module: user.module,
    status: user.status,
    authType: user.auth_type,
    subscriptionTier: user.subscription_tier,                        // ← add
    createdAt: user.created_at,
    updatedAt: user.updated_at,
  };
}

// ============================================================================
//  Catalog types
// ============================================================================

export type CatalogStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
export type ComplexityLevel = 'LOW' | 'MEDIUM' | 'HIGH';
export type ResourceType =
  | 'WORKSHOP'
  | 'WEBINAR'
  | 'E_LEARNING'
  | 'PEER_CASE_STUDY'
  | 'PRACTICAL_DEMO'
  | 'COACHING';

// ── AI_TRAINING ───────────────────────────────────────────────────────────────

export interface TrainingResource {
  id: number;
  title: string;
  description: string | null;
  topic: string | null;
  resource_type: ResourceType;
  target_audience: string | null;
  duration_hours: number | null;
  content_url: string | null;
  sector: string | null;
  tags: string | null;
  status: CatalogStatus;
  view_count: number;
  created_at: string;
  updated_at: string;
}

export interface TrainingResourceDto {
  id: number;
  title: string;
  description: string | null;
  topic: string | null;
  resourceType: ResourceType;
  targetAudience: string | null;
  durationHours: number | null;
  contentUrl: string | null;
  sector: string | null;
  tags: string[];
  status: CatalogStatus;
  viewCount: number;
  createdAt: string;
  updatedAt: string;
}

// ── USE_CASE_PRIORTIZATION ────────────────────────────────────────────────────

export interface UseCaseTemplate {
  id: number;
  title: string;
  description: string | null;
  sector: string | null;
  workflow_area: string | null;
  complexity: ComplexityLevel;
  estimated_roi: string | null;
  implementation_weeks: number | null;
  tools_required: string | null;
  prerequisites: string | null;
  priority_score: number;
  status: CatalogStatus;
  adoption_count: number;
  created_at: string;
  updated_at: string;
}

export interface UseCaseTemplateDto {
  id: number;
  title: string;
  description: string | null;
  sector: string | null;
  workflowArea: string | null;
  complexity: ComplexityLevel;
  estimatedRoi: string | null;
  implementationWeeks: number | null;
  toolsRequired: string[];
  prerequisites: string | null;
  priorityScore: number;
  status: CatalogStatus;
  adoptionCount: number;
  createdAt: string;
  updatedAt: string;
}

// ── WORKFLOW_AUTOMATION ───────────────────────────────────────────────────────

export interface WorkflowTemplate {
  id: number;
  name: string;
  description: string | null;
  category: string | null;
  sector: string | null;
  steps_json: string | null;
  estimated_hours_saved: number | null;
  complexity: ComplexityLevel;
  tools_required: string | null;
  implementation_owner: string | null;
  status: CatalogStatus;
  adoption_count: number;
  created_at: string;
  updated_at: string;
}

export interface WorkflowTemplateDto {
  id: number;
  name: string;
  description: string | null;
  category: string | null;
  sector: string | null;
  stepsJson: string | null;
  estimatedHoursSaved: number | null;
  complexity: ComplexityLevel;
  toolsRequired: string[];
  implementationOwner: string | null;
  status: CatalogStatus;
  adoptionCount: number;
  createdAt: string;
  updatedAt: string;
}

// ── DTO mappers ───────────────────────────────────────────────────────────────

export function toTrainingResourceDto(r: TrainingResource): TrainingResourceDto {
  return {
    id: r.id,
    title: r.title,
    description: r.description,
    topic: r.topic,
    resourceType: r.resource_type,
    targetAudience: r.target_audience,
    durationHours: r.duration_hours,
    contentUrl: r.content_url,
    sector: r.sector,
    tags: r.tags ? r.tags.split(',').map((t) => t.trim()).filter(Boolean) : [],
    status: r.status,
    viewCount: r.view_count,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function toUseCaseTemplateDto(u: UseCaseTemplate): UseCaseTemplateDto {
  return {
    id: u.id,
    title: u.title,
    description: u.description,
    sector: u.sector,
    workflowArea: u.workflow_area,
    complexity: u.complexity,
    estimatedRoi: u.estimated_roi,
    implementationWeeks: u.implementation_weeks,
    toolsRequired: u.tools_required
      ? u.tools_required.split(',').map((t) => t.trim()).filter(Boolean)
      : [],
    prerequisites: u.prerequisites,
    priorityScore: u.priority_score,
    status: u.status,
    adoptionCount: u.adoption_count,
    createdAt: u.created_at,
    updatedAt: u.updated_at,
  };
}

export function toWorkflowTemplateDto(w: WorkflowTemplate): WorkflowTemplateDto {
  return {
    id: w.id,
    name: w.name,
    description: w.description,
    category: w.category,
    sector: w.sector,
    stepsJson: w.steps_json,
    estimatedHoursSaved: w.estimated_hours_saved,
    complexity: w.complexity,
    toolsRequired: w.tools_required
      ? w.tools_required.split(',').map((t) => t.trim()).filter(Boolean)
      : [],
    implementationOwner: w.implementation_owner,
    status: w.status,
    adoptionCount: w.adoption_count,
    createdAt: w.created_at,
    updatedAt: w.updated_at,
  };
}

// ── Training Videos ───────────────────────────────────────────────────────────

export interface TrainingVideo {
  id: number;
  resource_id: number | null;   // nullable — standalone videos not tied to a resource
  title: string;
  description: string | null;
  provider: string;             // YouTube | Coursera | edX | LinkedIn | Google
  video_url: string;            // embeddable / direct link
  thumbnail_url: string | null;
  duration_minutes: number | null;
  level: string;                // Beginner | Intermediate | Advanced
  topic: string | null;
  sector: string | null;
  is_free: boolean;
  has_certificate: boolean;
  language: string;
  published_year: number | null;
  status: CatalogStatus;
  created_at: string;
  updated_at: string;
}

export interface TrainingVideoDto {
  id: number;
  resourceId: number | null;
  title: string;
  description: string | null;
  provider: string;
  videoUrl: string;
  thumbnailUrl: string | null;
  durationMinutes: number | null;
  level: string;
  topic: string | null;
  sector: string | null;
  isFree: boolean;
  hasCertificate: boolean;
  language: string;
  publishedYear: number | null;
  status: CatalogStatus;
  createdAt: string;
  updatedAt: string;
}

export function toTrainingVideoDto(v: TrainingVideo): TrainingVideoDto {
  return {
    id: v.id,
    resourceId: v.resource_id,
    title: v.title,
    description: v.description,
    provider: v.provider,
    videoUrl: v.video_url,
    thumbnailUrl: v.thumbnail_url,
    durationMinutes: v.duration_minutes,
    level: v.level,
    topic: v.topic,
    sector: v.sector,
    isFree: v.is_free,
    hasCertificate: v.has_certificate,
    language: v.language,
    publishedYear: v.published_year,
    status: v.status,
    createdAt: v.created_at,
    updatedAt: v.updated_at,
  };
}