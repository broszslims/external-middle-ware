import { getSupabase } from '../lib/supabase';
import { AuthError } from '../lib/errors';
import {
  type CatalogStatus,
  type TrainingResource,
  type TrainingResourceDto,
  type TrainingVideo,
  type TrainingVideoDto,
  type UseCaseTemplate,
  type UseCaseTemplateDto,
  type WorkflowTemplate,
  type WorkflowTemplateDto,
  toTrainingResourceDto,
  toTrainingVideoDto,
  toUseCaseTemplateDto,
  toWorkflowTemplateDto,
} from '../types';

// ── Shared pagination helper ──────────────────────────────────────────────────

interface PageMeta {
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
  last: boolean;
}

function pageMeta(page: number, size: number, count: number | null): PageMeta {
  const total = count ?? 0;
  return {
    page,
    size,
    totalElements: total,
    totalPages: Math.ceil(total / size),
    last: total <= page * size + size,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
//  AI_TRAINING — catalog_training_resources
// ─────────────────────────────────────────────────────────────────────────────

export interface CreateTrainingResourceReq {
  title: string;
  description?: string;
  topic?: string;
  resourceType: string;
  targetAudience?: string;
  durationHours?: number;
  contentUrl?: string;
  sector?: string;
  tags?: string;
  status?: CatalogStatus;
}

export interface UpdateTrainingResourceReq {
  title?: string;
  description?: string;
  topic?: string;
  resourceType?: string;
  targetAudience?: string;
  durationHours?: number;
  contentUrl?: string;
  sector?: string;
  tags?: string;
  status?: CatalogStatus;
}

export class TrainingCatalogService {

  static async list(page: number, size: number, status?: string, sector?: string) {
    const supabase = getSupabase();
    const from = page * size;
    const to = from + size - 1;

    let q = supabase
      .from('catalog_training_resources')
      .select('*', { count: 'exact' })
      .order('created_at', { ascending: false })
      .range(from, to);

    if (status) q = q.eq('status', status);
    if (sector) q = q.ilike('sector', `%${sector}%`);

    const { data, error, count } = await q;
    if (error) throw new AuthError(error.message);

    // Fetch all published videos for the resources returned
    const resourceIds = (data ?? []).map((r: any) => r.id);
    let videos: TrainingVideo[] = [];
    if (resourceIds.length > 0) {
      const { data: vData } = await supabase
        .from('catalog_training_videos')
        .select('*')
        .in('resource_id', resourceIds)
        .eq('status', 'PUBLISHED')
        .order('id', { ascending: true });
      videos = (vData ?? []) as TrainingVideo[];
    }

    // Also fetch standalone videos (resource_id IS NULL) when no filter
    const { data: standaloneData } = await supabase
      .from('catalog_training_videos')
      .select('*')
      .is('resource_id', null)
      .eq('status', 'PUBLISHED')
      .order('id', { ascending: true });
    const standaloneVideos = (standaloneData ?? []) as TrainingVideo[];

    return {
      content: (data ?? []).map((r) => ({
        ...toTrainingResourceDto(r as TrainingResource),
        videos: videos
          .filter((v) => v.resource_id === (r as any).id)
          .map(toTrainingVideoDto),
      })),
      standaloneVideos: standaloneVideos.map(toTrainingVideoDto),
      ...pageMeta(page, size, count),
    };
  }

  static async getOne(id: number): Promise<TrainingResourceDto & { videos: TrainingVideoDto[] }> {
    const supabase = getSupabase();
    const { data, error } = await supabase
      .from('catalog_training_resources')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (error || !data) throw new AuthError(`Training resource #${id} not found.`);

    // Increment view count (fire-and-forget)
    supabase
      .from('catalog_training_resources')
      .update({ view_count: (data as TrainingResource).view_count + 1 })
      .eq('id', id)
      .then(() => {});

    // Fetch linked videos
    const { data: vData } = await supabase
      .from('catalog_training_videos')
      .select('*')
      .eq('resource_id', id)
      .order('id', { ascending: true });

    const videos = ((vData ?? []) as TrainingVideo[]).map(toTrainingVideoDto);

    return { ...toTrainingResourceDto(data as TrainingResource), videos };
  }

  // ── Video CRUD ──────────────────────────────────────────────────────────────

  static async listVideos(status?: string, level?: string, topic?: string): Promise<TrainingVideoDto[]> {
    const supabase = getSupabase();
    let q = supabase
      .from('catalog_training_videos')
      .select('*')
      .order('id', { ascending: true });

    if (status) q = q.eq('status', status);
    if (level)  q = q.eq('level', level);
    if (topic)  q = q.ilike('topic', `%${topic}%`);

    const { data, error } = await q;
    if (error) throw new AuthError(error.message);
    return ((data ?? []) as TrainingVideo[]).map(toTrainingVideoDto);
  }

  static async createVideo(v: Omit<TrainingVideo, 'id' | 'created_at' | 'updated_at'>): Promise<TrainingVideoDto> {
    const supabase = getSupabase();
    const { data, error } = await supabase
      .from('catalog_training_videos')
      .insert(v)
      .select()
      .single();

    if (error || !data) throw new AuthError(error?.message ?? 'Failed to create video.');
    return toTrainingVideoDto(data as TrainingVideo);
  }

  static async updateVideo(id: number, patch: Partial<Omit<TrainingVideo, 'id' | 'created_at' | 'updated_at'>>): Promise<TrainingVideoDto> {
    const supabase = getSupabase();
    const { data, error } = await supabase
      .from('catalog_training_videos')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single();

    if (error || !data) throw new AuthError(error?.message ?? `Video #${id} not found.`);
    return toTrainingVideoDto(data as TrainingVideo);
  }

  static async deleteVideo(id: number): Promise<void> {
    const supabase = getSupabase();
    const { error } = await supabase
      .from('catalog_training_videos')
      .delete()
      .eq('id', id);
    if (error) throw new AuthError(error.message);
  }

  static async create(req: CreateTrainingResourceReq): Promise<TrainingResourceDto> {
    const supabase = getSupabase();
    const { data, error } = await supabase
      .from('catalog_training_resources')
      .insert({
        title: req.title,
        description: req.description ?? null,
        topic: req.topic ?? null,
        resource_type: req.resourceType,
        target_audience: req.targetAudience ?? null,
        duration_hours: req.durationHours ?? null,
        content_url: req.contentUrl ?? null,
        sector: req.sector ?? null,
        tags: req.tags ?? null,
        status: req.status ?? 'DRAFT',
        view_count: 0,
      })
      .select()
      .single();

    if (error || !data) throw new AuthError(error?.message ?? 'Failed to create training resource.');
    return toTrainingResourceDto(data as TrainingResource);
  }

  static async update(id: number, req: UpdateTrainingResourceReq): Promise<TrainingResourceDto> {
    const supabase = getSupabase();
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };

    if (req.title           !== undefined) patch['title']           = req.title;
    if (req.description     !== undefined) patch['description']     = req.description;
    if (req.topic           !== undefined) patch['topic']           = req.topic;
    if (req.resourceType    !== undefined) patch['resource_type']   = req.resourceType;
    if (req.targetAudience  !== undefined) patch['target_audience'] = req.targetAudience;
    if (req.durationHours   !== undefined) patch['duration_hours']  = req.durationHours;
    if (req.contentUrl      !== undefined) patch['content_url']     = req.contentUrl;
    if (req.sector          !== undefined) patch['sector']          = req.sector;
    if (req.tags            !== undefined) patch['tags']            = req.tags;
    if (req.status          !== undefined) patch['status']          = req.status;

    const { data, error } = await supabase
      .from('catalog_training_resources')
      .update(patch)
      .eq('id', id)
      .select()
      .single();

    if (error || !data) throw new AuthError(error?.message ?? `Training resource #${id} not found.`);
    return toTrainingResourceDto(data as TrainingResource);
  }

  static async delete(id: number): Promise<void> {
    const supabase = getSupabase();
    const { data: existing } = await supabase
      .from('catalog_training_resources')
      .select('id')
      .eq('id', id)
      .maybeSingle();

    if (!existing) throw new AuthError(`Training resource #${id} not found.`);

    const { error } = await supabase
      .from('catalog_training_resources')
      .delete()
      .eq('id', id);

    if (error) throw new AuthError(error.message);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
//  USE_CASE_PRIORTIZATION — catalog_use_case_templates
// ─────────────────────────────────────────────────────────────────────────────

export interface CreateUseCaseTemplateReq {
  title: string;
  description?: string;
  sector?: string;
  workflowArea?: string;
  complexity?: string;
  estimatedRoi?: string;
  implementationWeeks?: number;
  toolsRequired?: string;
  prerequisites?: string;
  priorityScore?: number;
  status?: CatalogStatus;
}

export interface UpdateUseCaseTemplateReq {
  title?: string;
  description?: string;
  sector?: string;
  workflowArea?: string;
  complexity?: string;
  estimatedRoi?: string;
  implementationWeeks?: number;
  toolsRequired?: string;
  prerequisites?: string;
  priorityScore?: number;
  status?: CatalogStatus;
}

export class UseCaseCatalogService {

  static async list(page: number, size: number, status?: string, sector?: string, complexity?: string) {
    const supabase = getSupabase();
    const from = page * size;
    const to = from + size - 1;

    let q = supabase
      .from('catalog_use_case_templates')
      .select('*', { count: 'exact' })
      .order('priority_score', { ascending: false, nullsFirst: false })
      .range(from, to);

    if (status)     q = q.eq('status', status);
    if (sector)     q = q.ilike('sector', `%${sector}%`);
    if (complexity) q = q.eq('complexity', complexity);

    const { data, error, count } = await q;
    if (error) throw new AuthError(error.message);

    return {
      content: (data ?? []).map((u) => toUseCaseTemplateDto(u as UseCaseTemplate)),
      ...pageMeta(page, size, count),
    };
  }

  static async getOne(id: number): Promise<UseCaseTemplateDto> {
    const supabase = getSupabase();
    const { data, error } = await supabase
      .from('catalog_use_case_templates')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (error || !data) throw new AuthError(`Use case template #${id} not found.`);
    return toUseCaseTemplateDto(data as UseCaseTemplate);
  }

  static async create(req: CreateUseCaseTemplateReq): Promise<UseCaseTemplateDto> {
    const supabase = getSupabase();
    const { data, error } = await supabase
      .from('catalog_use_case_templates')
      .insert({
        title: req.title,
        description: req.description ?? null,
        sector: req.sector ?? null,
        workflow_area: req.workflowArea ?? null,
        complexity: req.complexity ?? 'MEDIUM',
        estimated_roi: req.estimatedRoi ?? null,
        implementation_weeks: req.implementationWeeks ?? null,
        tools_required: req.toolsRequired ?? null,
        prerequisites: req.prerequisites ?? null,
        priority_score: req.priorityScore ?? 0,
        status: req.status ?? 'DRAFT',
        adoption_count: 0,
      })
      .select()
      .single();

    if (error || !data) throw new AuthError(error?.message ?? 'Failed to create use case template.');
    return toUseCaseTemplateDto(data as UseCaseTemplate);
  }

  static async update(id: number, req: UpdateUseCaseTemplateReq): Promise<UseCaseTemplateDto> {
    const supabase = getSupabase();
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };

    if (req.title               !== undefined) patch['title']               = req.title;
    if (req.description         !== undefined) patch['description']         = req.description;
    if (req.sector              !== undefined) patch['sector']              = req.sector;
    if (req.workflowArea        !== undefined) patch['workflow_area']       = req.workflowArea;
    if (req.complexity          !== undefined) patch['complexity']          = req.complexity;
    if (req.estimatedRoi        !== undefined) patch['estimated_roi']       = req.estimatedRoi;
    if (req.implementationWeeks !== undefined) patch['implementation_weeks']= req.implementationWeeks;
    if (req.toolsRequired       !== undefined) patch['tools_required']      = req.toolsRequired;
    if (req.prerequisites       !== undefined) patch['prerequisites']       = req.prerequisites;
    if (req.priorityScore       !== undefined) patch['priority_score']      = req.priorityScore;
    if (req.status              !== undefined) patch['status']              = req.status;

    const { data, error } = await supabase
      .from('catalog_use_case_templates')
      .update(patch)
      .eq('id', id)
      .select()
      .single();

    if (error || !data) throw new AuthError(error?.message ?? `Use case template #${id} not found.`);
    return toUseCaseTemplateDto(data as UseCaseTemplate);
  }

  static async delete(id: number): Promise<void> {
    const supabase = getSupabase();
    const { data: existing } = await supabase
      .from('catalog_use_case_templates')
      .select('id')
      .eq('id', id)
      .maybeSingle();

    if (!existing) throw new AuthError(`Use case template #${id} not found.`);

    const { error } = await supabase
      .from('catalog_use_case_templates')
      .delete()
      .eq('id', id);

    if (error) throw new AuthError(error.message);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
//  WORKFLOW_AUTOMATION — catalog_workflow_templates
// ─────────────────────────────────────────────────────────────────────────────

export interface CreateWorkflowTemplateReq {
  name: string;
  description?: string;
  category?: string;
  sector?: string;
  stepsJson?: string;
  estimatedHoursSaved?: number;
  complexity?: string;
  toolsRequired?: string;
  implementationOwner?: string;
  status?: CatalogStatus;
}

export interface UpdateWorkflowTemplateReq {
  name?: string;
  description?: string;
  category?: string;
  sector?: string;
  stepsJson?: string;
  estimatedHoursSaved?: number;
  complexity?: string;
  toolsRequired?: string;
  implementationOwner?: string;
  status?: CatalogStatus;
}

export class WorkflowCatalogService {

  static async list(page: number, size: number, status?: string, sector?: string, complexity?: string) {
    const supabase = getSupabase();
    const from = page * size;
    const to = from + size - 1;

    let q = supabase
      .from('catalog_workflow_templates')
      .select('*', { count: 'exact' })
      .order('adoption_count', { ascending: false })
      .range(from, to);

    if (status)     q = q.eq('status', status);
    if (sector)     q = q.ilike('sector', `%${sector}%`);
    if (complexity) q = q.eq('complexity', complexity);

    const { data, error, count } = await q;
    if (error) throw new AuthError(error.message);

    return {
      content: (data ?? []).map((w) => toWorkflowTemplateDto(w as WorkflowTemplate)),
      ...pageMeta(page, size, count),
    };
  }

  static async getOne(id: number): Promise<WorkflowTemplateDto> {
    const supabase = getSupabase();
    const { data, error } = await supabase
      .from('catalog_workflow_templates')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (error || !data) throw new AuthError(`Workflow template #${id} not found.`);
    return toWorkflowTemplateDto(data as WorkflowTemplate);
  }

  static async create(req: CreateWorkflowTemplateReq): Promise<WorkflowTemplateDto> {
    const supabase = getSupabase();
    const { data, error } = await supabase
      .from('catalog_workflow_templates')
      .insert({
        name: req.name,
        description: req.description ?? null,
        category: req.category ?? null,
        sector: req.sector ?? null,
        steps_json: req.stepsJson ?? null,
        estimated_hours_saved: req.estimatedHoursSaved ?? null,
        complexity: req.complexity ?? 'MEDIUM',
        tools_required: req.toolsRequired ?? null,
        implementation_owner: req.implementationOwner ?? null,
        status: req.status ?? 'DRAFT',
        adoption_count: 0,
      })
      .select()
      .single();

    if (error || !data) throw new AuthError(error?.message ?? 'Failed to create workflow template.');
    return toWorkflowTemplateDto(data as WorkflowTemplate);
  }

  static async update(id: number, req: UpdateWorkflowTemplateReq): Promise<WorkflowTemplateDto> {
    const supabase = getSupabase();
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };

    if (req.name                !== undefined) patch['name']                 = req.name;
    if (req.description         !== undefined) patch['description']          = req.description;
    if (req.category            !== undefined) patch['category']             = req.category;
    if (req.sector              !== undefined) patch['sector']               = req.sector;
    if (req.stepsJson           !== undefined) patch['steps_json']           = req.stepsJson;
    if (req.estimatedHoursSaved !== undefined) patch['estimated_hours_saved']= req.estimatedHoursSaved;
    if (req.complexity          !== undefined) patch['complexity']           = req.complexity;
    if (req.toolsRequired       !== undefined) patch['tools_required']       = req.toolsRequired;
    if (req.implementationOwner !== undefined) patch['implementation_owner'] = req.implementationOwner;
    if (req.status              !== undefined) patch['status']               = req.status;

    const { data, error } = await supabase
      .from('catalog_workflow_templates')
      .update(patch)
      .eq('id', id)
      .select()
      .single();

    if (error || !data) throw new AuthError(error?.message ?? `Workflow template #${id} not found.`);
    return toWorkflowTemplateDto(data as WorkflowTemplate);
  }

  static async delete(id: number): Promise<void> {
    const supabase = getSupabase();
    const { data: existing } = await supabase
      .from('catalog_workflow_templates')
      .select('id')
      .eq('id', id)
      .maybeSingle();

    if (!existing) throw new AuthError(`Workflow template #${id} not found.`);

    const { error } = await supabase
      .from('catalog_workflow_templates')
      .delete()
      .eq('id', id);

    if (error) throw new AuthError(error.message);
  }
}