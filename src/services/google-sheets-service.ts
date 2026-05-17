/**
 * Google Sheets Integration Service
 *
 * Free-tier scope (Google Workspace free / personal Gmail):
 *   - OAuth 2.0 with googleapis SDK
 *   - Read sheets data
 *   - Write data / append rows
 *   - Create new spreadsheets
 *   - Inject AI-generated formulas (=AI(), =GEMINI(), custom GPT functions)
 *   - Auto-build workflow tracker from Xero data
 *
 * Env vars required:
 *   GOOGLE_CLIENT_ID
 *   GOOGLE_CLIENT_SECRET
 *   GOOGLE_REDIRECT_URI    e.g. http://localhost:8080/api/integrations/sheets/callback
 *
 * API docs: https://developers.google.com/sheets/api/reference/rest
 * Quota:    300 requests/minute/project (free tier)
 */

import { google, sheets_v4 } from 'googleapis';
import { tokenStore, type StoredToken } from '../lib/token-store';
import { AuthError } from '../lib/errors';

const SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.file',
  'openid',
  'email',
  'profile',
];

// ─── helpers ─────────────────────────────────────────────────────────────────

function cfg() {
  const clientId     = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const redirectUri  = process.env.GOOGLE_REDIRECT_URI;
  if (!clientId || !clientSecret || !redirectUri) {
    throw new AuthError('Google Sheets integration is not configured. Add GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_REDIRECT_URI to .env');
  }
  return { clientId, clientSecret, redirectUri };
}

function createOAuth2Client() {
  const { clientId, clientSecret, redirectUri } = cfg();
  return new google.auth.OAuth2(clientId, clientSecret, redirectUri);
}

async function getAuthedClient(userId: number) {
  const token = tokenStore.get('google', userId);
  if (!token) {
    throw new AuthError('Google Sheets not connected. Please connect via /api/integrations/sheets/connect');
  }

  const auth = createOAuth2Client();
  auth.setCredentials({
    access_token:  token.accessToken,
    refresh_token: token.refreshToken,
    expiry_date:   token.expiresAt,
  });

  // googleapis SDK auto-refreshes using refresh_token
  auth.on('tokens', (tokens) => {
    const updated: StoredToken = {
      accessToken:  tokens.access_token ?? token.accessToken,
      refreshToken: tokens.refresh_token ?? token.refreshToken,
      expiresAt:    tokens.expiry_date   ?? token.expiresAt,
    };
    tokenStore.set('google', userId, updated);
  });

  return auth;
}

function sheets(auth: Awaited<ReturnType<typeof getAuthedClient>>) {
  return google.sheets({ version: 'v4', auth });
}

// ─── public API ──────────────────────────────────────────────────────────────

export class GoogleSheetsService {

  /** Step 1 — Build the OAuth2 authorization URL */
  static getAuthUrl(): string {
    const auth = createOAuth2Client();
    return auth.generateAuthUrl({
      access_type: 'offline',
      scope:       SCOPES,
      prompt:      'consent',   // force refresh_token on every connect
    });
  }

  /** Step 2 — Exchange auth code for tokens */
  static async handleCallback(userId: number, code: string): Promise<void> {
    const auth = createOAuth2Client();
    const { tokens } = await auth.getToken(code);

    tokenStore.set('google', userId, {
      accessToken:  tokens.access_token ?? '',
      refreshToken: tokens.refresh_token ?? undefined,
      expiresAt:    tokens.expiry_date   ?? Date.now() + 3600_000,
    });
  }

  static disconnect(userId: number): void {
    tokenStore.delete('google', userId);
  }

  static status(userId: number): { connected: boolean; expiresAt?: string } {
    const token = tokenStore.get('google', userId);
    if (!token) return { connected: false };
    return {
      connected: true,
      expiresAt: new Date(token.expiresAt).toISOString(),
    };
  }

  // ── Read operations ─────────────────────────────────────────────────────────

  /** Read a range of cells from a spreadsheet */
  static async readRange(userId: number, spreadsheetId: string, range: string) {
    const auth  = await getAuthedClient(userId);
    const api   = sheets(auth);
    const res   = await api.spreadsheets.values.get({ spreadsheetId, range });
    return res.data.values ?? [];
  }

  /** Get spreadsheet metadata (title, sheets list) */
  static async getSpreadsheetInfo(userId: number, spreadsheetId: string) {
    const auth = await getAuthedClient(userId);
    const api  = sheets(auth);
    const res  = await api.spreadsheets.get({
      spreadsheetId,
      fields: 'spreadsheetId,properties.title,sheets.properties',
    });
    return res.data;
  }

  // ── Write operations ────────────────────────────────────────────────────────

  /** Write rows to a range (overwrites) */
  static async writeRange(
    userId:         number,
    spreadsheetId:  string,
    range:          string,
    values:         (string | number | boolean | null)[][]
  ) {
    const auth = await getAuthedClient(userId);
    const api  = sheets(auth);
    const res  = await api.spreadsheets.values.update({
      spreadsheetId,
      range,
      valueInputOption: 'USER_ENTERED',   // allows formulas
      requestBody:      { values },
    });
    return res.data;
  }

  /** Append rows to the end of an existing range */
  static async appendRows(
    userId:         number,
    spreadsheetId:  string,
    range:          string,
    values:         (string | number | boolean | null)[][]
  ) {
    const auth = await getAuthedClient(userId);
    const api  = sheets(auth);
    const res  = await api.spreadsheets.values.append({
      spreadsheetId,
      range,
      valueInputOption: 'USER_ENTERED',
      insertDataOption: 'INSERT_ROWS',
      requestBody:      { values },
    });
    return res.data;
  }

  // ── Create operations ───────────────────────────────────────────────────────

  /** Create a new spreadsheet and return its ID and URL */
  static async createSpreadsheet(userId: number, title: string): Promise<{ id: string; url: string }> {
    const auth = await getAuthedClient(userId);
    const api  = sheets(auth);
    const res  = await api.spreadsheets.create({
      requestBody: { properties: { title } },
    });
    return {
      id:  res.data.spreadsheetId ?? '',
      url: res.data.spreadsheetUrl ?? `https://docs.google.com/spreadsheets/d/${res.data.spreadsheetId}`,
    };
  }

  /**
   * Create a new tab (sheet) inside an existing spreadsheet
   */
  static async addSheet(userId: number, spreadsheetId: string, sheetTitle: string) {
    const auth = await getAuthedClient(userId);
    const api  = sheets(auth);
    await api.spreadsheets.batchUpdate({
      spreadsheetId,
      requestBody: {
        requests: [{
          addSheet: { properties: { title: sheetTitle } },
        }],
      },
    });
  }

  // ── SIIP Workflow Templates ─────────────────────────────────────────────────

  /**
   * Build a complete AI Workflow Tracker spreadsheet for an SME.
   *
   * Creates:
   *  - "Dashboard" tab with summary + AI formulas
   *  - "Tasks" tab with workflow steps
   *  - "Progress" tab with % complete tracker
   *
   * Returns the spreadsheet URL the SME can open directly.
   */
  static async buildWorkflowTracker(
    userId: number,
    smeName: string,
    workflowName: string,
    steps: WorkflowStep[]
  ): Promise<{ spreadsheetId: string; url: string }> {
    const auth = await getAuthedClient(userId);
    const api  = sheets(auth);

    // 1. Create workbook
    const { id, url } = await GoogleSheetsService.createSpreadsheet(
      userId,
      `${smeName} — ${workflowName} Tracker`
    );

    // 2. Rename default sheet to Dashboard
    const info = await api.spreadsheets.get({ spreadsheetId: id, fields: 'sheets.properties' });
    const firstSheetId = info.data.sheets?.[0]?.properties?.sheetId ?? 0;

    await api.spreadsheets.batchUpdate({
      spreadsheetId: id,
      requestBody: {
        requests: [
          { updateSheetProperties: { properties: { sheetId: firstSheetId, title: 'Dashboard' }, fields: 'title' } },
          { addSheet: { properties: { title: 'Tasks' } } },
          { addSheet: { properties: { title: 'Progress' } } },
        ],
      },
    });

    const today = new Date().toLocaleDateString('en-CA');

    // 3. Dashboard tab
    await GoogleSheetsService.writeRange(userId, id, 'Dashboard!A1', [
      ['SIIP AI Workflow Tracker'],
      ['Business',       smeName],
      ['Workflow',       workflowName],
      ['Generated',      today],
      [],
      ['SUMMARY'],
      ['Total Steps',        steps.length],
      ['Completed',          "=COUNTIF(Tasks!E:E,\"Done\")"],
      ['In Progress',        "=COUNTIF(Tasks!E:E,\"In Progress\")"],
      ['Not Started',        "=COUNTIF(Tasks!E:E,\"Not Started\")"],
      ['% Complete',         "=IF(B7=0,0,ROUND(B8/B7*100,1))&\"%\""],
      [],
      ['NEXT ACTION',        "=IFERROR(INDEX(Tasks!B:B,MATCH(\"In Progress\",Tasks!E:E,0)),\"All done!\")"],
    ]);

    // 4. Tasks tab — headers + step rows
    const taskRows: (string | number | null)[][] = [
      ['#', 'Step', 'Tool Required', 'Owner', 'Status', 'Notes'],
    ];
    steps.forEach((s, i) => {
      taskRows.push([
        i + 1,
        s.action,
        s.tool ?? '',
        s.owner ?? '',
        'Not Started',
        '',
      ]);
    });
    await GoogleSheetsService.writeRange(userId, id, 'Tasks!A1', taskRows);

    // 5. Progress tab — weekly tracker
    const progressRows: (string | number | null)[][] = [
      ['Week', 'Date', 'Steps Done', 'Notes'],
    ];
    for (let w = 1; w <= 8; w++) {
      const d = new Date();
      d.setDate(d.getDate() + (w - 1) * 7);
      progressRows.push([`Week ${w}`, d.toLocaleDateString('en-CA'), null, '']);
    }
    await GoogleSheetsService.writeRange(userId, id, 'Progress!A1', progressRows);

    return { spreadsheetId: id, url };
  }

  /**
   * Push Xero invoice data into a sheet for financial reporting.
   * Typical use: auto-populate an SME's invoice tracker every day.
   */
  static async pushInvoiceData(
    userId:        number,
    spreadsheetId: string,
    sheetName:     string,
    invoices:      InvoiceRow[]
  ) {
    // Write headers + rows
    const rows: (string | number | null)[][] = [
      ['Invoice #', 'Contact', 'Date', 'Due Date', 'Total', 'Amount Due', 'Status', 'Currency'],
      ...invoices.map(i => [
        i.invoiceNumber,
        i.contact,
        i.date,
        i.dueDate,
        i.total,
        i.amountDue,
        i.status,
        i.currency,
      ]),
    ];

    await GoogleSheetsService.writeRange(userId, spreadsheetId, `${sheetName}!A1`, rows);

    // Append a totals row
    const lastRow = rows.length + 1;
    await GoogleSheetsService.writeRange(userId, spreadsheetId, `${sheetName}!A${lastRow + 1}`, [
      ['TOTAL', '', '', '', `=SUM(E2:E${lastRow})`, `=SUM(F2:F${lastRow})`, '', ''],
    ]);
  }
}

// ─── types ───────────────────────────────────────────────────────────────────

export interface WorkflowStep {
  action: string;
  tool?:  string;
  owner?: string;
}

export interface InvoiceRow {
  invoiceNumber: string;
  contact:       string;
  date:          string;
  dueDate:       string;
  total:         number;
  amountDue:     number;
  status:        string;
  currency:      string;
}