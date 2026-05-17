/**
 * Shopify Integration Service
 *
 * Free-tier setup (Custom App token — no OAuth needed for single store):
 *   1. Merchant goes to Shopify Admin → Settings → Apps → Develop apps
 *   2. Creates a custom app, grants:  read_products, write_products, read_inventory
 *   3. Copies the Admin API access token  (starts with "shpat_")
 *   4. Calls POST /api/integrations/shopify/connect with { shopDomain, accessToken }
 *
 * AI Writing: Anthropic Claude (Anthropic API key in env) — replicates and
 * extends Shopify Magic with SME-specific prompts, tone control, and SEO output.
 *
 * Env vars:
 *   ANTHROPIC_API_KEY   ← from console.anthropic.com (free tier available)
 *   SHOPIFY_WEBHOOK_SECRET  ← optional, for verifying Shopify webhook payloads
 *
 * Shopify GraphQL API version: 2025-01
 * Rate limit: 40 req/s (REST) | 1000 cost units/s (GraphQL Storefront)
 */

import axios from 'axios';
import crypto from 'crypto';
import Anthropic from '@anthropic-ai/sdk';
import { getSupabase } from '../lib/supabase';
import { AuthError } from '../lib/errors';

const SHOPIFY_API_VERSION = '2025-01';

// ── Anthropic client (lazy init) ─────────────────────────────────────────────

let _anthropic: Anthropic | null = null;
function ai(): Anthropic {
  if (!_anthropic) {
    const key = process.env.ANTHROPIC_API_KEY;
    if (!key) throw new AuthError('ANTHROPIC_API_KEY is not set in .env');
    _anthropic = new Anthropic({ apiKey: key });
  }
  return _anthropic;
}

// ── In-memory connection store (keyed by userId) ──────────────────────────────

interface ShopifyConnection {
  shopDomain:   string;   // e.g. my-store.myshopify.com
  accessToken:  string;   // shpat_xxxxx
  connectedAt:  string;
}

const connections = new Map<number, ShopifyConnection>();

// ── GraphQL helper ───────────────────────────────────────────────────────────

async function gql(conn: ShopifyConnection, query: string, variables?: Record<string, unknown>) {
  const url = `https://${conn.shopDomain}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`;
  const res = await axios.post(
    url,
    { query, variables },
    {
      headers: {
        'X-Shopify-Access-Token': conn.accessToken,
        'Content-Type': 'application/json',
      },
    }
  );

  if (res.data.errors?.length) {
    throw new AuthError(`Shopify API error: ${res.data.errors[0].message}`);
  }
  return res.data.data;
}

function getConn(userId: number): ShopifyConnection {
  const conn = connections.get(userId);
  if (!conn) {
    throw new AuthError('Shopify not connected. Call POST /api/integrations/shopify/connect first.');
  }
  return conn;
}

// ─────────────────────────────────────────────────────────────────────────────
//  Connection management
// ─────────────────────────────────────────────────────────────────────────────

export class ShopifyService {

  /** Connect a store using a custom app access token */
  static async connect(userId: number, shopDomain: string, accessToken: string): Promise<ShopifyShopInfo> {
    // Normalise domain
    const domain = shopDomain.includes('.myshopify.com')
      ? shopDomain.trim()
      : `${shopDomain.trim()}.myshopify.com`;

    // Verify credentials by fetching shop info
    const data = await gql(
      { shopDomain: domain, accessToken, connectedAt: new Date().toISOString() },
      `{ shop { name email myshopifyDomain plan { displayName } } }`
    );

    connections.set(userId, {
      shopDomain:  domain,
      accessToken,
      connectedAt: new Date().toISOString(),
    });

    return data.shop as ShopifyShopInfo;
  }

  static disconnect(userId: number): void {
    connections.delete(userId);
  }

  static status(userId: number): ShopifyStatus {
    const conn = connections.get(userId);
    if (!conn) return { connected: false };
    return {
      connected:   true,
      shopDomain:  conn.shopDomain,
      connectedAt: conn.connectedAt,
    };
  }

  // ─────────────────────────────────────────────────────────────────────────
  //  Products
  // ─────────────────────────────────────────────────────────────────────────

  /** List products (paginated, most recent first) */
  static async listProducts(userId: number, first = 20, after?: string): Promise<ShopifyProductList> {
    const conn = getConn(userId);
    const data = await gql(conn, `
      query ListProducts($first: Int!, $after: String) {
        products(first: $first, after: $after, sortKey: UPDATED_AT, reverse: true) {
          pageInfo { hasNextPage hasPreviousPage startCursor endCursor }
          edges {
            node {
              id title handle status vendor productType
              descriptionHtml
              tags
              images(first: 1) { edges { node { url altText } } }
              variants(first: 1) { edges { node { price sku } } }
              createdAt updatedAt
            }
          }
        }
      }
    `, { first, after });

    return {
      products:  data.products.edges.map((e: any) => e.node) as ShopifyProduct[],
      pageInfo:  data.products.pageInfo,
    };
  }

  /** Get single product by GID */
  static async getProduct(userId: number, productId: string): Promise<ShopifyProduct> {
    const conn = getConn(userId);
    const data = await gql(conn, `
      query GetProduct($id: ID!) {
        product(id: $id) {
          id title handle status vendor productType tags
          descriptionHtml
          seo { title description }
          images(first: 5) { edges { node { url altText } } }
          variants(first: 10) {
            edges { node { id title price compareAtPrice sku inventoryQuantity } }
          }
          createdAt updatedAt
        }
      }
    `, { id: productId });

    if (!data.product) throw new AuthError(`Product ${productId} not found.`);
    return data.product as ShopifyProduct;
  }

  /**
   * Create a new product and IMMEDIATELY generate AI description via Claude.
   * The product is created as DRAFT first, description is generated, then
   * the product is updated and optionally published.
   */
  static async createProductWithAI(
    userId: number,
    input: CreateProductInput
  ): Promise<{ product: ShopifyProduct; generatedDescription: string; seo: SEOResult }> {
    const conn = getConn(userId);

    // Step 1 — create product as DRAFT
    const createData = await gql(conn, `
      mutation CreateProduct($input: ProductInput!) {
        productCreate(input: $input) {
          product {
            id title handle status vendor productType tags
            descriptionHtml
            variants(first: 1) { edges { node { price sku } } }
          }
          userErrors { field message }
        }
      }
    `, {
      input: {
        title:       input.title,
        vendor:      input.vendor       ?? '',
        productType: input.productType  ?? '',
        tags:        input.tags         ?? [],
        status:      'DRAFT',
        variants:    input.price ? [{ price: String(input.price) }] : undefined,
      },
    });

    if (createData.productCreate.userErrors?.length) {
      throw new AuthError(createData.productCreate.userErrors[0].message);
    }

    const product = createData.productCreate.product as ShopifyProduct;

    // Step 2 — generate AI description + SEO
    const [description, seo] = await Promise.all([
      ShopifyService.generateDescription(userId, {
        title:        input.title,
        productType:  input.productType,
        vendor:       input.vendor,
        tags:         input.tags,
        keywords:     input.keywords,
        tone:         input.tone,
        targetBuyer:  input.targetBuyer,
        extraContext: input.extraContext,
      }),
      ShopifyService.generateSEO(userId, {
        title:       input.title,
        productType: input.productType,
        tags:        input.tags,
        keywords:    input.keywords,
      }),
    ]);

    // Step 3 — update product with AI content
    const updateData = await gql(conn, `
      mutation UpdateProduct($input: ProductInput!) {
        productUpdate(input: $input) {
          product {
            id title handle status descriptionHtml
            seo { title description }
            updatedAt
          }
          userErrors { field message }
        }
      }
    `, {
      input: {
        id:          product.id,
        descriptionHtml: description,
        seo: { title: seo.metaTitle, description: seo.metaDescription },
        status: input.publishImmediately ? 'ACTIVE' : 'DRAFT',
      },
    });

    const updatedProduct = updateData.productUpdate.product as ShopifyProduct;

    return {
      product:              updatedProduct,
      generatedDescription: description,
      seo,
    };
  }

  /** Update an existing product */
  static async updateProduct(userId: number, productId: string, input: UpdateProductInput): Promise<ShopifyProduct> {
    const conn = getConn(userId);
    const data = await gql(conn, `
      mutation UpdateProduct($input: ProductInput!) {
        productUpdate(input: $input) {
          product { id title handle status descriptionHtml updatedAt }
          userErrors { field message }
        }
      }
    `, {
      input: {
        id: productId,
        ...input,
      },
    });

    if (data.productUpdate.userErrors?.length) {
      throw new AuthError(data.productUpdate.userErrors[0].message);
    }
    return data.productUpdate.product as ShopifyProduct;
  }

  /** Publish a draft product */
  static async publishProduct(userId: number, productId: string): Promise<ShopifyProduct> {
    return ShopifyService.updateProduct(userId, productId, { status: 'ACTIVE' } as any);
  }

  // ─────────────────────────────────────────────────────────────────────────
  //  AI Writing — Shopify Magic equivalent
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Generate a product description using Claude.
   * Equivalent to Shopify Magic — but with more control over tone, audience, and SEO.
   */
  static async generateDescription(
    userId: number,
    opts: DescriptionOptions
  ): Promise<string> {
    const toneMap: Record<string, string> = {
      professional: 'professional and authoritative',
      friendly:     'friendly and conversational',
      luxury:       'sophisticated and premium',
      playful:      'fun, energetic and approachable',
      minimal:      'clean, concise and direct',
    };

    const tone     = toneMap[opts.tone ?? 'friendly'] ?? opts.tone ?? 'friendly and conversational';
    const audience = opts.targetBuyer ?? 'general consumers and small business owners';
    const tags     = Array.isArray(opts.tags) ? opts.tags.join(', ') : (opts.tags ?? '');
    const keywords = Array.isArray(opts.keywords) ? opts.keywords.join(', ') : (opts.keywords ?? '');

    const prompt = `You are an expert e-commerce copywriter specialising in writing compelling, 
SEO-optimised product descriptions for small and medium businesses.

Write a product description for the following product:

Product Title: ${opts.title}
${opts.productType ? `Product Type: ${opts.productType}` : ''}
${opts.vendor ? `Brand/Vendor: ${opts.vendor}` : ''}
${tags ? `Tags/Categories: ${tags}` : ''}
${keywords ? `Key Features/Keywords to include: ${keywords}` : ''}
${opts.extraContext ? `Additional context: ${opts.extraContext}` : ''}

Requirements:
- Tone: ${tone}
- Target buyer: ${audience}
- Length: 150–250 words
- Include 2–3 short paragraphs
- Highlight key benefits (not just features)
- Include a clear value proposition
- End with a subtle call to action
- Format as clean HTML using only <p>, <ul>, <li>, <strong> tags
- Do NOT include the product title as a heading — start directly with the description
- Do NOT use placeholder text or mention that this is AI-generated

Output only the HTML description, nothing else.`;

    const message = await ai().messages.create({
      model:      'claude-sonnet-4-20250514',
      max_tokens: 600,
      messages:   [{ role: 'user', content: prompt }],
    });

    const text = message.content[0].type === 'text' ? message.content[0].text : '';
    return text.trim();
  }

  /**
   * Generate SEO meta title and description for a product.
   * Returns both optimised for Shopify's SEO fields.
   */
  static async generateSEO(
    _userId: number,
    opts: SEOOptions
  ): Promise<SEOResult> {
    const tags     = Array.isArray(opts.tags)     ? opts.tags.join(', ')     : (opts.tags ?? '');
    const keywords = Array.isArray(opts.keywords) ? opts.keywords.join(', ') : (opts.keywords ?? '');

    const prompt = `You are an SEO specialist for e-commerce stores.

Generate optimised SEO metadata for this Shopify product:
Product Title: ${opts.title}
${opts.productType ? `Type: ${opts.productType}` : ''}
${tags     ? `Tags: ${tags}` : ''}
${keywords ? `Keywords: ${keywords}` : ''}

Return ONLY a JSON object with exactly these two fields (no markdown, no explanation):
{
  "metaTitle": "SEO page title — max 60 chars, include primary keyword near the start",
  "metaDescription": "Meta description — max 155 chars, include a benefit and CTA"
}`;

    const message = await ai().messages.create({
      model:      'claude-sonnet-4-20250514',
      max_tokens: 200,
      messages:   [{ role: 'user', content: prompt }],
    });

    const text = message.content[0].type === 'text' ? message.content[0].text.trim() : '{}';

    try {
      const clean = text.replace(/```json|```/g, '').trim();
      return JSON.parse(clean) as SEOResult;
    } catch {
      return { metaTitle: opts.title.slice(0, 60), metaDescription: '' };
    }
  }

  /**
   * Regenerate the description for an existing product and push it to Shopify.
   * This is the "immediate writing assist on new product additions" endpoint.
   */
  static async regenerateAndPush(
    userId: number,
    productId: string,
    opts?: Partial<DescriptionOptions>
  ): Promise<{ description: string; seo: SEOResult; product: ShopifyProduct }> {
    const product = await ShopifyService.getProduct(userId, productId);

    const descOpts: DescriptionOptions = {
      title:        product.title,
      productType:  product.productType,
      vendor:       product.vendor,
      tags:         product.tags,
      ...opts,
    };

    const [description, seo] = await Promise.all([
      ShopifyService.generateDescription(userId, descOpts),
      ShopifyService.generateSEO(userId, descOpts),
    ]);

    const updated = await ShopifyService.updateProduct(userId, productId, {
      descriptionHtml: description,
      seo: { title: seo.metaTitle, description: seo.metaDescription },
    } as any);

    return { description, seo, product: updated };
  }

  /**
   * Bulk generate descriptions for all products that have no description yet.
   * Processes up to 10 at a time to stay within rate limits.
   * Returns a summary of what was updated.
   */
  static async bulkGenerateMissingDescriptions(
    userId: number,
    opts?: Partial<DescriptionOptions>
  ): Promise<BulkResult> {
    const { products } = await ShopifyService.listProducts(userId, 50);
    const needsDesc = products.filter(
      (p) => !p.descriptionHtml || p.descriptionHtml.trim() === ''
    ).slice(0, 10);   // cap at 10 per call to stay within API limits

    const results: BulkResultItem[] = [];

    for (const product of needsDesc) {
      try {
        const { description, seo } = await ShopifyService.regenerateAndPush(
          userId,
          product.id,
          { title: product.title, productType: product.productType, vendor: product.vendor, tags: product.tags, ...opts }
        );
        results.push({ productId: product.id, title: product.title, success: true, previewChars: description.length });
      } catch (err) {
        results.push({ productId: product.id, title: product.title, success: false, error: (err as Error).message });
      }
    }

    return {
      processed: results.length,
      succeeded: results.filter(r => r.success).length,
      failed:    results.filter(r => !r.success).length,
      results,
    };
  }

  // ─────────────────────────────────────────────────────────────────────────
  //  Webhooks — auto-trigger on new product creation
  // ─────────────────────────────────────────────────────────────────────────

  /** Register a webhook so Shopify notifies SIIP when a product is created */
  static async registerProductCreatedWebhook(userId: number, callbackUrl: string): Promise<string> {
    const conn = getConn(userId);
    const data = await gql(conn, `
      mutation RegisterWebhook($topic: WebhookSubscriptionTopic!, $callbackUrl: URL!) {
        webhookSubscriptionCreate(topic: $topic, webhookSubscription: {
          format: JSON,
          callbackUrl: $callbackUrl
        }) {
          webhookSubscription { id topic endpoint { __typename } }
          userErrors { field message }
        }
      }
    `, {
      topic:       'PRODUCTS_CREATE',
      callbackUrl,
    });

    if (data.webhookSubscriptionCreate.userErrors?.length) {
      throw new AuthError(data.webhookSubscriptionCreate.userErrors[0].message);
    }
    return data.webhookSubscriptionCreate.webhookSubscription.id;
  }

  /** Verify an incoming Shopify webhook payload using HMAC */
  static verifyWebhookSignature(rawBody: string, hmacHeader: string): boolean {
    const secret = process.env.SHOPIFY_WEBHOOK_SECRET;
    if (!secret) return true; // skip verification if no secret configured
    const computed = crypto
      .createHmac('sha256', secret)
      .update(rawBody, 'utf8')
      .digest('base64');
    return crypto.timingSafeEqual(Buffer.from(computed), Buffer.from(hmacHeader));
  }

  /** Handle incoming PRODUCTS_CREATE webhook — auto-generate description */
  static async handleProductCreatedWebhook(
    userId: number,
    payload: ShopifyWebhookProduct,
    opts?: Partial<DescriptionOptions>
  ): Promise<{ description: string; seo: SEOResult }> {
    // Only auto-generate if description is empty
    if (payload.body_html && payload.body_html.trim() !== '') {
      return { description: payload.body_html, seo: { metaTitle: payload.title, metaDescription: '' } };
    }

    const gid = `gid://shopify/Product/${payload.id}`;
    const { description, seo } = await ShopifyService.regenerateAndPush(userId, gid, {
      title:        payload.title,
      productType:  payload.product_type,
      vendor:       payload.vendor,
      tags:         payload.tags?.split(',').map(t => t.trim()),
      ...opts,
    });

    return { description, seo };
  }
}

// ─── Types ───────────────────────────────────────────────────────────────────

export interface ShopifyShopInfo {
  name:             string;
  email:            string;
  myshopifyDomain:  string;
  plan?:            { displayName: string };
}

export interface ShopifyStatus {
  connected:    boolean;
  shopDomain?:  string;
  connectedAt?: string;
}

export interface ShopifyProduct {
  id:              string;
  title:           string;
  handle:          string;
  status:          'ACTIVE' | 'DRAFT' | 'ARCHIVED';
  vendor:          string;
  productType:     string;
  tags:            string[];
  descriptionHtml: string;
  seo?:            { title: string; description: string };
  images?:         { edges: Array<{ node: { url: string; altText: string } }> };
  variants?:       { edges: Array<{ node: { id: string; price: string; sku: string; inventoryQuantity: number } }> };
  createdAt:       string;
  updatedAt:       string;
}

export interface ShopifyProductList {
  products: ShopifyProduct[];
  pageInfo: {
    hasNextPage:     boolean;
    hasPreviousPage: boolean;
    startCursor:     string;
    endCursor:       string;
  };
}

export interface CreateProductInput {
  title:              string;
  vendor?:            string;
  productType?:       string;
  tags?:              string[];
  price?:             number;
  keywords?:          string[];
  tone?:              'professional' | 'friendly' | 'luxury' | 'playful' | 'minimal';
  targetBuyer?:       string;
  extraContext?:      string;
  publishImmediately?: boolean;
}

export interface UpdateProductInput {
  title?:           string;
  descriptionHtml?: string;
  tags?:            string[];
  status?:          'ACTIVE' | 'DRAFT' | 'ARCHIVED';
}

export interface DescriptionOptions {
  title:        string;
  productType?: string;
  vendor?:      string;
  tags?:        string[];
  keywords?:    string[];
  tone?:        string;
  targetBuyer?: string;
  extraContext?: string;
}

export interface SEOOptions {
  title:        string;
  productType?: string;
  tags?:        string[];
  keywords?:    string[];
}

export interface SEOResult {
  metaTitle:       string;
  metaDescription: string;
}

export interface BulkResultItem {
  productId:    string;
  title:        string;
  success:      boolean;
  previewChars?: number;
  error?:       string;
}

export interface BulkResult {
  processed: number;
  succeeded: number;
  failed:    number;
  results:   BulkResultItem[];
}

export interface ShopifyWebhookProduct {
  id:           number;
  title:        string;
  body_html:    string;
  vendor:       string;
  product_type: string;
  tags:         string;
  status:       string;
}