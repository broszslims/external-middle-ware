/**
 * Google Sheets Integration Service (corrected)
 *
 * Fixes vs previous version:
 *  1. Proactive access-token refresh before every API call. The googleapis
 *     client only auto-refreshes when a refresh_token is set; when it is
 *     missing (or the token row was overwritten) every call after ~1 hour
 *     failed with 401 invalid_credentials. We now detect expiry via
 *     tokenStore.isExpired(), refresh explicitly, persist the new token,
 *     and throw a clear "reconnect" error when no refresh_token exists.
 *  2. Scope verification in handleCallback. Google now shows granular
 *     consent checkboxes — a user can complete OAuth while UNCHECKING the
 *     Sheets permission. We reject the connection immediately instead of
 *     letting create/read fail later with PERMISSION_DENIED.
 *  3. spreadsheetId normalisation. readRange/getSpreadsheetInfo previously
 *     failed with 404 "Requested entity was not found" whenever the caller
 *     pasted a full https://docs.google.com/spreadsheets/d/<id>/edit URL.
 *     We now accept either the bare ID or the full URL.
 *  4. createSpreadsheet now throws if Google returns no spreadsheetId
 *     (previously returned { id: '' } which broke every follow-up call),
 *     and requests only the fields it needs.
 *  5. Google API errors are mapped to actionable messages (token revoked →
 *     reconnect, Sheets API disabled in the Cloud project, insufficient
 *     scopes, file not found / no access) instead of surfacing raw
 *     GaxiosError JSON to the route layer.
 *  6. readRange no longer requires a range: when omitted it reads the
 *     first sheet of the workbook.
 *  7. pushInvoiceData off-by-one fixed (TOTAL row referenced one empty row
 *     and was written one row lower than intended).
 *
 * Env vars required:
 *   GOOGLE_CLIENT_ID
 *   GOOGLE_CLIENT_SECRET
 *   GOOGLE_REDIRECT_URI    e.g. https://<host>/api/integrations/sheets/callback
 */

import { google } from 'googleapis';
import type { OAuth2Client } from 'googleapis-common';
import { tokenStore, type StoredToken } from '../lib/token-store';
import { AuthError } from '../lib/errors';

const SHEETS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets';

const SCOPES = [
  SHEETS_SCOPE,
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

function createOAuth2Client(): OAuth2Client {
  const { clientId, clientSecret, redirectUri } = cfg();
  return new google.auth.OAuth2(clientId, clientSecret, redirectUri);
}

/**
 * Accepts either a bare spreadsheet ID or a full Google Sheets URL
 * (https://docs.google.com/spreadsheets/d/<ID>/edit#gid=0) and returns the ID.
 */
function normalizeSpreadsheetId(input: string): string {
  const trimmed = (input ?? '').trim();
  const m = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (m) return m[1];
  if (!/^[a-zA-Z0-9-_]{10,}$/.test(trimmed)) {
    throw new AuthError(`"${trimmed}" is not a valid spreadsheet ID or Google Sheets URL.`);
  }
  return trimmed;
}

/**
 * Builds an authenticated OAuth2 client for the user, refreshing the access
 * token first if it is (about to be) expired, and persisting any rotated
 * credentials back to the token store.
 */
async function getAuthedClient(userId: number): Promise<OAuth2Client> {
  const token = await tokenStore.get('google', userId);
  if (!token) {
    throw new AuthError('Google Sheets not connected. Please connect via /api/integrations/sheets/connect');
  }

  const auth = createOAuth2Client();
  auth.setCredentials({
    access_token:  token.accessToken,
    refresh_token: token.refreshToken,
    expiry_date:   token.expiresAt,
  });

  // Persist rotated credentials whenever the SDK refreshes mid-request.
  auth.on('tokens', (tokens) => {
    const updated: StoredToken = {
      accessToken:  tokens.access_token  ?? token.accessToken,
      refreshToken: tokens.refresh_token ?? token.refreshToken,
      expiresAt:    tokens.expiry_date   ?? token.expiresAt,
      extra:        token.extra,
    };
    tokenStore.set('google', userId, updated).catch((e) =>
      console.error('[sheets] failed to persist refreshed token:', e)
    );
  });

  // Proactive refresh — the SDK will NOT refresh on its own if the stored
  // row has no refresh_token, so fail loudly with a fixable message.
  if (tokenStore.isExpired(token)) {
    if (!token.refreshToken) {
      throw new AuthError('Google Sheets session expired and no refresh token is stored. Please reconnect via /api/integrations/sheets/connect');
    }
    try {
      // getAccessToken() refreshes when expiry_date has passed and fires the
      // 'tokens' event above, which persists the new access token.
      await auth.getAccessToken();
    } catch {
      throw new AuthError('Google rejected the stored refresh token (revoked or expired). Please reconnect via /api/integrations/sheets/connect');
    }
  }

  return auth;
}

function sheetsApi(auth: OAuth2Client) {
  return google.sheets({ version: 'v4', auth });
}

/** Maps raw Google API errors to actionable messages for the route layer. */
function asSheetsError(err: unknown): Error {
  const e = err as { code?: number; message?: string; errors?: { message?: string; reason?: string }[] };
  const detail = e?.errors?.[0]?.message ?? e?.message ?? 'Unknown Google API error';

  switch (e?.code) {
    case 401:
      return new AuthError('Google access token is invalid or revoked. Please reconnect via /api/integrations/sheets/connect');
    case 403:
      if (/has not been used|is disabled/i.test(detail)) {
        return new Error('The Google Sheets API is disabled for this Google Cloud project. Enable it at https://console.cloud.google.com/apis/library/sheets.googleapis.com and retry.');
      }
      if (/insufficient/i.test(detail)) {
        return new AuthError('The connected Google account did not grant the Sheets permission. Disconnect and reconnect, keeping the Google Sheets checkbox ticked on the consent screen.');
      }
      return new Error(`Google denied access to this spreadsheet: ${detail}`);
    case 404:
      return new Error('Spreadsheet not found. Check the spreadsheet ID/URL and that the connected Google account has access to it.');
    case 429:
      return new Error('Google Sheets API rate limit reached (300 requests/min). Please retry shortly.');
    default:
      return err instanceof Error ? err : new Error(detail);
  }
}

// ─── public API ──────────────────────────────────────────────────────────────

export class GoogleSheetsService {

  /** Step 1 — Build the OAuth2 authorization URL */
  static getAuthUrl(state?: string): string {
    const auth = createOAuth2Client();
    return auth.generateAuthUrl({
      access_type:            'offline',
      scope:                  SCOPES,
      prompt:                 'consent',       // force refresh_token issuance
      include_granted_scopes: true,
      state,
    });
  }

  /** Step 2 — Exchange auth code for tokens (verifying granted scopes) */
  static async handleCallback(userId: number, code: string): Promise<void> {
    const auth = createOAuth2Client();
    const { tokens } = await auth.getToken(code);

    if (!tokens.access_token) {
      throw new AuthError('Google did not return an access token. Please retry the connection.');
    }

    // Granular consent: the user may have unticked the Sheets checkbox.
    const granted = (tokens.scope ?? '').split(/\s+/);
    if (!granted.includes(SHEETS_SCOPE)) {
      throw new AuthError('The Google Sheets permission was not granted. Please reconnect and keep the "See, edit, create and delete your spreadsheets" checkbox ticked.');
    }

    await tokenStore.set('google', userId, {
      accessToken:  tokens.access_token,
      refreshToken: tokens.refresh_token ?? undefined,
      expiresAt:    tokens.expiry_date   ?? Date.now() + 3600_000,
      extra:        { scope: tokens.scope },
    });
  }

  static async disconnect(userId: number): Promise<void> {
    await tokenStore.delete('google', userId);
  }

  static async status(userId: number): Promise<{ connected: boolean; expiresAt?: string }> {
    const token = await tokenStore.get('google', userId);
    if (!token) return { connected: false };
    return {
      connected: true,
      expiresAt: new Date(token.expiresAt).toISOString(),
    };
  }

  // ── Read operations ─────────────────────────────────────────────────────────

  /**
   * Read a range of cells. `spreadsheetId` may be a bare ID or a full URL.
   * If `range` is omitted, the entire first sheet is read.
   */
  static async readRange(userId: number, spreadsheetId: string, range?: string) {
    const id   = normalizeSpreadsheetId(spreadsheetId);
    const auth = await getAuthedClient(userId);
    const api  = sheetsApi(auth);

    try {
      let effectiveRange = range;
      if (!effectiveRange) {
        const meta = await api.spreadsheets.get({
          spreadsheetId: id,
          fields: 'sheets.properties.title',
        });
        const firstTitle = meta.data.sheets?.[0]?.properties?.title;
        if (!firstTitle) throw new Error('Spreadsheet has no sheets to read.');
        // Quote the title so names with spaces/apostrophes work as a range.
        effectiveRange = `'${firstTitle.replace(/'/g, "''")}'`;
      }

      const res = await api.spreadsheets.values.get({
        spreadsheetId: id,
        range: effectiveRange,
      });
      return res.data.values ?? [];
    } catch (err) {
      throw asSheetsError(err);
    }
  }

  /** Get spreadsheet metadata (title, sheets list) */
  static async getSpreadsheetInfo(userId: number, spreadsheetId: string) {
    const id   = normalizeSpreadsheetId(spreadsheetId);
    const auth = await getAuthedClient(userId);
    const api  = sheetsApi(auth);
    try {
      const res = await api.spreadsheets.get({
        spreadsheetId: id,
        fields: 'spreadsheetId,spreadsheetUrl,properties.title,sheets.properties',
      });
      return res.data;
    } catch (err) {
      throw asSheetsError(err);
    }
  }

  // ── Write operations ────────────────────────────────────────────────────────

  /** Write rows to a range (overwrites) */
  static async writeRange(
    userId:         number,
    spreadsheetId:  string,
    range:          string,
    values:         (string | number | boolean | null)[][]
  ) {
    const id   = normalizeSpreadsheetId(spreadsheetId);
    const auth = await getAuthedClient(userId);
    const api  = sheetsApi(auth);
    try {
      const res = await api.spreadsheets.values.update({
        spreadsheetId:    id,
        range,
        valueInputOption: 'USER_ENTERED',   // allows formulas
        requestBody:      { values },
      });
      return res.data;
    } catch (err) {
      throw asSheetsError(err);
    }
  }

  /** Append rows after the last row of data in the given range/sheet */
  static async appendRows(
    userId:         number,
    spreadsheetId:  string,
    range:          string,
    values:         (string | number | boolean | null)[][]
  ) {
    const id   = normalizeSpreadsheetId(spreadsheetId);
    const auth = await getAuthedClient(userId);
    const api  = sheetsApi(auth);
    try {
      const res = await api.spreadsheets.values.append({
        spreadsheetId:    id,
        range,
        valueInputOption: 'USER_ENTERED',
        insertDataOption: 'INSERT_ROWS',
        requestBody:      { values },
      });
      return res.data;
    } catch (err) {
      throw asSheetsError(err);
    }
  }

  // ── Create operations ───────────────────────────────────────────────────────

  /** Create a new spreadsheet and return its ID and URL */
  static async createSpreadsheet(userId: number, title: string): Promise<{ id: string; url: string }> {
    if (!title?.trim()) throw new Error('A spreadsheet title is required.');

    const auth = await getAuthedClient(userId);
    const api  = sheetsApi(auth);
    try {
      const res = await api.spreadsheets.create({
        requestBody: { properties: { title: title.trim() } },
        fields:      'spreadsheetId,spreadsheetUrl',
      });

      const id = res.data.spreadsheetId;
      if (!id) {
        // Never return { id: '' } — every follow-up call would 404.
        throw new Error('Google did not return a spreadsheet ID for the new file.');
      }
      return {
        id,
        url: res.data.spreadsheetUrl ?? `https://docs.google.com/spreadsheets/d/${id}`,
      };
    } catch (err) {
      throw asSheetsError(err);
    }
  }

  /** Create a new tab (sheet) inside an existing spreadsheet */
  static async addSheet(userId: number, spreadsheetId: string, sheetTitle: string) {
    const id   = normalizeSpreadsheetId(spreadsheetId);
    const auth = await getAuthedClient(userId);
    const api  = sheetsApi(auth);
    try {
      await api.spreadsheets.batchUpdate({
        spreadsheetId: id,
        requestBody: {
          requests: [{ addSheet: { properties: { title: sheetTitle } } }],
        },
      });
    } catch (err) {
      throw asSheetsError(err);
    }
  }

  // ── SIIP Workflow Templates ─────────────────────────────────────────────────

  /**
   * Build a complete AI Workflow Tracker spreadsheet for an SME:
   * Dashboard / Tasks / Progress tabs. Returns the URL the SME can open.
   */
  static async buildWorkflowTracker(
    userId:       number,
    smeName:      string,
    workflowName: string,
    steps:        WorkflowStep[]
  ): Promise<{ spreadsheetId: string; url: string }> {
    const auth = await getAuthedClient(userId);
    const api  = sheetsApi(auth);

    // 1. Create workbook (reuse this authed client — no second auth round-trip)
    let id: string; let url: string;
    try {
      const created = await api.spreadsheets.create({
        requestBody: { properties: { title: `${smeName} — ${workflowName} Tracker` } },
        fields:      'spreadsheetId,spreadsheetUrl,sheets.properties.sheetId',
      });
      if (!created.data.spreadsheetId) throw new Error('Google did not return a spreadsheet ID.');
      id  = created.data.spreadsheetId;
      url = created.data.spreadsheetUrl ?? `https://docs.google.com/spreadsheets/d/${id}`;

      // 2. Rename default sheet to Dashboard and add the other tabs
      const firstSheetId = created.data.sheets?.[0]?.properties?.sheetId ?? 0;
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
    } catch (err) {
      throw asSheetsError(err);
    }

    const today = new Date().toLocaleDateString('en-CA');

    // 3. Dashboard tab
    await GoogleSheetsService.writeRange(userId, id, 'Dashboard!A1', [
      ['SIIP AI Workflow Tracker'],
      ['Business',   smeName],
      ['Workflow',   workflowName],
      ['Generated',  today],
      [],
      ['SUMMARY'],
      ['Total Steps',   steps.length],
      ['Completed',     '=COUNTIF(Tasks!E:E,"Done")'],
      ['In Progress',   '=COUNTIF(Tasks!E:E,"In Progress")'],
      ['Not Started',   '=COUNTIF(Tasks!E:E,"Not Started")'],
      ['% Complete',    '=IF(B7=0,0,ROUND(B8/B7*100,1))&"%"'],
      [],
      ['NEXT ACTION',   '=IFERROR(INDEX(Tasks!B:B,MATCH("In Progress",Tasks!E:E,0)),"All done!")'],
    ]);

    // 4. Tasks tab — headers + step rows
    const taskRows: (string | number | null)[][] = [
      ['#', 'Step', 'Tool Required', 'Owner', 'Status', 'Notes'],
    ];
    steps.forEach((s, i) => {
      taskRows.push([i + 1, s.action, s.tool ?? '', s.owner ?? '', 'Not Started', '']);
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
   * Writes header + data starting at A1, then a TOTAL row immediately below.
   */
  static async pushInvoiceData(
    userId:        number,
    spreadsheetId: string,
    sheetName:     string,
    invoices:      InvoiceRow[]
  ) {
    const rows: (string | number | null)[][] = [
      ['Invoice #', 'Contact', 'Date', 'Due Date', 'Total', 'Amount Due', 'Status', 'Currency'],
      ...invoices.map(i => [
        i.invoiceNumber, i.contact, i.date, i.dueDate,
        i.total, i.amountDue, i.status, i.currency,
      ]),
    ];

    await GoogleSheetsService.writeRange(userId, spreadsheetId, `${sheetName}!A1`, rows);

    // Data occupies rows 1..rows.length (row 1 is the header).
    const lastDataRow = rows.length;
    const totalRow    = lastDataRow + 1;
    await GoogleSheetsService.writeRange(userId, spreadsheetId, `${sheetName}!A${totalRow}`, [
      ['TOTAL', '', '', '', `=SUM(E2:E${lastDataRow})`, `=SUM(F2:F${lastDataRow})`, '', ''],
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