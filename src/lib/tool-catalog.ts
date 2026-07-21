export type SubscriptionTier = 'FREE' | 'WORKFLOW_AUTOMATION' | 'ENTERPRISE';
export type ToolCategory = 'ecommerce' | 'finance' | 'productivity' | 'design' | 'automation' | 'ai_workflow';
export type AccessMode = 'oauth_connect' | 'external_link';

export interface Tool {
  id: string;                              // stable slug
  name: string;
  tagline: string;
  category: ToolCategory;
  logoUrl: string;                          // hosted in /public or CDN
  websiteUrl: string;
  freeTier: 'yes' | 'trial_only' | 'self_hosted_only';
  freeTierNote: string;                     // honest description
  requiredTiers: SubscriptionTier[];        // who can see this tool
  accessMode: AccessMode;                   // how the user reaches it
  connectPath?: string;                     // for OAuth tools — our existing integration route
  launchUrl?: string;                       // for external tools — open in new tab
  helpUrl: string;                          // SIPP/SIIP guidance for this tool
}

export const TOOL_CATALOG: Tool[] = [
  // ── Already-integrated tools (OAuth via existing services) ──────────────
  {
    id: 'shopify',
    name: 'Shopify',
    tagline: 'E-commerce platform with AI-assisted product copy',
    category: 'ecommerce',
    logoUrl: '/logos/shopify.svg',
    websiteUrl: 'https://www.shopify.com',
    freeTier: 'trial_only',
    freeTierNote: '3-day free trial, then paid plans from $1/mo (intro) or $39/mo standard.',
    requiredTiers: ['WORKFLOW_AUTOMATION', 'ENTERPRISE'],
    accessMode: 'oauth_connect',
    connectPath: '/api/integrations/shopify/connect',
    helpUrl: '/help/tools/shopify',
  },
  {
    id: 'xero',
    name: 'Xero',
    tagline: 'Small-business accounting and bookkeeping',
    category: 'finance',
    logoUrl: '/logos/xero.svg',
    websiteUrl: 'https://www.xero.com',
    freeTier: 'trial_only',
    freeTierNote: '30-day free trial, then paid plans only.',
    requiredTiers: ['WORKFLOW_AUTOMATION', 'ENTERPRISE'],
    accessMode: 'oauth_connect',
    connectPath: '/api/integrations/xero/connect',
    helpUrl: '/help/tools/xero',
  },
  {
    id: 'google-sheets',
    name: 'Google Sheets',
    tagline: 'Free spreadsheets for trackers and operational data',
    category: 'productivity',
    logoUrl: '/logos/google-sheets.svg',
    websiteUrl: 'https://sheets.google.com',
    freeTier: 'yes',
    freeTierNote: 'Free with a Google account.',
    requiredTiers: ['FREE', 'WORKFLOW_AUTOMATION', 'ENTERPRISE'],
    accessMode: 'oauth_connect',
    connectPath: '/api/integrations/sheets/connect',
    helpUrl: '/help/tools/google-sheets',
  },
  {
    id: 'canva',
    name: 'Canva',
    tagline: 'Design with AI-assisted templates and copy',
    category: 'design',
    logoUrl: '/logos/canva.svg',
    websiteUrl: 'https://www.canva.com',
    freeTier: 'yes',
    freeTierNote: 'Free tier with full design tools; Canva Pro adds AI features and brand kit.',
    requiredTiers: ['FREE', 'WORKFLOW_AUTOMATION', 'ENTERPRISE'],
    accessMode: 'oauth_connect',
    connectPath: '/api/integrations/canva/connect',
    helpUrl: '/help/tools/canva',
  },

  // ── External automation platforms (deep link, no OAuth wiring needed) ───
  {
    id: 'zapier',
    name: 'Zapier',
    tagline: 'Connect apps and automate tasks without code',
    category: 'automation',
    logoUrl: '/logos/zapier.svg',
    websiteUrl: 'https://zapier.com',
    freeTier: 'yes',
    freeTierNote: 'Free tier: 100 tasks/month, two-step Zaps.',
    requiredTiers: ['WORKFLOW_AUTOMATION', 'ENTERPRISE'],
    accessMode: 'external_link',
    launchUrl: 'https://zapier.com/sign-up',
    helpUrl: '/help/tools/zapier',
  },
  {
    id: 'n8n',
    name: 'n8n',
    tagline: 'Open-source workflow automation, self-hostable',
    category: 'automation',
    logoUrl: '/logos/n8n.svg',
    websiteUrl: 'https://n8n.io',
    freeTier: 'self_hosted_only',
    freeTierNote: 'Self-hosted is free under the Sustainable Use License. n8n Cloud is paid.',
    requiredTiers: ['WORKFLOW_AUTOMATION', 'ENTERPRISE'],
    accessMode: 'external_link',
    launchUrl: 'https://n8n.io/cloud',
    helpUrl: '/help/tools/n8n',
  },
  {
    id: 'flowise',
    name: 'Flowise',
    tagline: 'Drag-and-drop builder for AI agents and chatbots',
    category: 'ai_workflow',
    logoUrl: '/logos/flowise.svg',
    websiteUrl: 'https://flowiseai.com',
    freeTier: 'self_hosted_only',
    freeTierNote: 'Self-hosted is free (Apache 2.0). Cloud hosting has paid plans.',
    requiredTiers: ['WORKFLOW_AUTOMATION', 'ENTERPRISE'],
    accessMode: 'external_link',
    launchUrl: 'https://flowiseai.com',
    helpUrl: '/help/tools/flowise',
  },
  {
    id: 'openclaw',
    name: 'OpenClaw',
    tagline: 'Open-source framework for AI-agent workflows',
    category: 'ai_workflow',
    logoUrl: '/logos/openclaw.svg',
    websiteUrl: 'https://openclaw.im',
    freeTier: 'yes',
    freeTierNote: 'Open-source and free; self-host or run locally.',
    requiredTiers: ['WORKFLOW_AUTOMATION', 'ENTERPRISE'],
    accessMode: 'external_link',
    launchUrl: 'https://openclaw.im',
    helpUrl: '/help/tools/openclaw',
  },
];

/**
 * A tool is "Free" on the SIIP platform when its access gate includes the
 * FREE tier — regardless of the vendor's own pricing (`freeTier`). This is
 * what the Free/Paid badge on the tools page should read, so that e.g. Zapier
 * (which has a vendor free plan) still shows as Paid on SIIP.
 */
export function isFreeOnPlatform(tool: Tool): boolean {
  return tool.requiredTiers.includes('FREE');
}

/** Tool decorated with platform-derived pricing fields for the frontend. */
export type ToolView = Tool & {
  isFreeOnPlatform: boolean;
  pricingLabel: 'Free' | 'Paid';
};

export function toToolView(tool: Tool): ToolView {
  const free = isFreeOnPlatform(tool);
  return { ...tool, isFreeOnPlatform: free, pricingLabel: free ? 'Free' : 'Paid' };
}

export function getToolsForTier(tier: SubscriptionTier): Tool[] {
  return TOOL_CATALOG.filter(t => t.requiredTiers.includes(tier));
}

export function getToolById(id: string): Tool | undefined {
  return TOOL_CATALOG.find(t => t.id === id);
}

// ── tier comparison helpers ───────────────────────────────────────────────
const TIER_RANK: Record<SubscriptionTier, number> = {
  FREE: 0,
  WORKFLOW_AUTOMATION: 1,
  ENTERPRISE: 2,
};

export function isValidTier(value: unknown): value is SubscriptionTier {
  return typeof value === 'string' && value in TIER_RANK;
}

export function tierMeets(actual: SubscriptionTier, required: SubscriptionTier): boolean {
  return TIER_RANK[actual] >= TIER_RANK[required];
}

export function normaliseTier(value: unknown): SubscriptionTier {
  return isValidTier(value) ? value : 'FREE';
}