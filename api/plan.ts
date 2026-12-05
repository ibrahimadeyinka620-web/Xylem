/**
 * File: api/plan.ts
 * (1) What it does: Vercel serverless function (and backend handler for /api/plan) that accepts
 *     ONLY a dataset's profile summary JSON (never raw CSV rows) and prompts Gemini via
 *     process.env.GEMINI_API_KEY and process.env.GEMINI_MODEL to return a JSON array of cleaning steps.
 * (2) What changes in the app if you edit it: Alters the AI planner prompt, strict profile-only
 *     request guard, Gemini model invocation, and HTTP error/429 responses sent to the client.
 */

import { GoogleGenAI, Type } from '@google/genai';

export interface ApiRequest {
  method?: string;
  body?: unknown;
}

export interface ApiResponse {
  status: (code: number) => ApiResponse;
  json: (payload: unknown) => void;
}

export interface ProfileSummaryRequest {
  rowCount: number;
  nullCount: number;
  blankRowCount: number;
  duplicateCount: number;
  numericTextCount: number;
  numericTextColumns: string[];
  junkColumns: string[];
  columns: string[];
  columnTypes: Record<string, string>;
}

const FORBIDDEN_RAW_KEYS = ['rows', 'data', 'csv', 'csvText', 'rawRows'];

/**
 * Function: sanitizeProfilePayload
 * (1) What it does: Validates that the request body contains ONLY profile summary fields and
 *     rejects any payload attempting to include raw CSV rows or raw text.
 * (2) What changes in the app if you edit it: Changes what metadata fields are permitted to
 *     cross the /api/plan boundary to Gemini.
 */
function sanitizeProfilePayload(body: unknown): ProfileSummaryRequest {
  let parsedBody = body;
  if (typeof body === 'string') {
    parsedBody = JSON.parse(body);
  }

  if (!parsedBody || typeof parsedBody !== 'object' || Array.isArray(parsedBody)) {
    throw new Error('Request body must be a JSON profile summary object.');
  }

  const record = parsedBody as Record<string, unknown>;
  for (const forbidden of FORBIDDEN_RAW_KEYS) {
    if (forbidden in record) {
      throw new Error(`Forbidden field "${forbidden}": /api/plan accepts profile summary only, never raw CSV rows.`);
    }
  }

  if (!Array.isArray(record.columns) || !record.columns.every((c) => typeof c === 'string')) {
    throw new Error('Invalid profile: "columns" must be an array of column names.');
  }

  const toCount = (val: unknown, name: string): number => {
    if (typeof val !== 'number' || !Number.isFinite(val) || val < 0) {
      throw new Error(`Invalid profile: "${name}" must be a non-negative number.`);
    }
    return Math.floor(val);
  };

  const toStringArray = (val: unknown): string[] => {
    if (!Array.isArray(val)) return [];
    return val.filter((item): item is string => typeof item === 'string');
  };

  const rawTypes = record.columnTypes;
  const columnTypes: Record<string, string> = {};
  if (rawTypes && typeof rawTypes === 'object' && !Array.isArray(rawTypes)) {
    for (const [k, v] of Object.entries(rawTypes as Record<string, unknown>)) {
      if (typeof v === 'string') {
        columnTypes[k] = v;
      }
    }
  }

  return {
    rowCount: toCount(record.rowCount, 'rowCount'),
    nullCount: toCount(record.nullCount, 'nullCount'),
    blankRowCount: toCount(record.blankRowCount, 'blankRowCount'),
    duplicateCount: toCount(record.duplicateCount, 'duplicateCount'),
    numericTextCount: toCount(record.numericTextCount ?? 0, 'numericTextCount'),
    numericTextColumns: toStringArray(record.numericTextColumns),
    junkColumns: toStringArray(record.junkColumns),
    columns: record.columns as string[],
    columnTypes,
  };
}

/**
 * Function: buildPlannerPrompt
 * (1) What it does: Formats the sanitized profile summary JSON into a strict Gemini prompt
 *     instructing the model to output ONLY a JSON array of whitelisted cleaning steps.
 * (2) What changes in the app if you edit it: Alters Gemini's step ordering, reason phrasing,
 *     and expected count rules when generating AI plans.
 */
function buildPlannerPrompt(profile: ProfileSummaryRequest): string {
  return [
    'Generate a CSV data cleaning plan from ONLY this dataset profile summary.',
    '',
    'Rules:',
    '1. Return ONLY a JSON array of step objects with shape: { "id": string, "op": string, "params": object, "reason": string, "expected": object }.',
    '2. "op" MUST be strictly one of: "remove_blank_rows", "drop_junk_columns", "remove_duplicates", "parse_numeric".',
    '3. "reason" MUST be exactly one plain-English sentence explaining why the step is needed.',
    '4. "expected" numbers MUST come directly from the profile counts:',
    '   - remove_blank_rows -> params: {}, expected: { "rowsRemoved": profile.blankRowCount }',
    '   - drop_junk_columns -> params: { "columns": profile.junkColumns }, expected: { "columnsDropped": profile.junkColumns.length }',
    '   - remove_duplicates -> params: { "column": "<exact specimen_id column name if present in non-junk columns>" } or {}, expected: { "rowsRemoved": profile.duplicateCount }',
    '   - parse_numeric -> params: { "columns": profile.numericTextColumns }, expected: { "cellsChanged": profile.numericTextCount }',
    '5. If the profile shows 0 / empty for a problem, DO NOT include that operation. If no problems exist, return [].',
    '6. Put steps in sensible order: remove_blank_rows, then drop_junk_columns, then remove_duplicates, then parse_numeric.',
    '7. NEVER invent column names. Only use exact column names from the profile.',
    '',
    'Profile summary JSON:',
    JSON.stringify(profile, null, 2),
  ].join('\n');
}

/**
 * Function: extractHttpStatus
 * (1) What it does: Extracts an HTTP status code from a Gemini SDK error object or message,
 *     specifically detecting 429 rate-limit errors.
 * (2) What changes in the app if you edit it: Changes which upstream Gemini errors trigger
 *     HTTP 429 vs 502 responses to the client.
 */
function extractHttpStatus(error: unknown): number {
  if (error && typeof error === 'object') {
    const errObj = error as { status?: unknown; code?: unknown; message?: unknown };
    if (typeof errObj.status === 'number') {
      return errObj.status;
    }
    if (typeof errObj.code === 'number') {
      return errObj.code;
    }
    const msg = typeof errObj.message === 'string' ? errObj.message : '';
    if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
      return 429;
    }
  }
  return 502;
}

/**
 * Function: handler
 * (1) What it does: Vercel serverless endpoint handler for POST /api/plan that validates the
 *     profile-only payload, calls Gemini using process.env.GEMINI_API_KEY and GEMINI_MODEL,
 *     and returns the parsed JSON array of cleaning steps.
 * (2) What changes in the app if you edit it: Modifies server-side Gemini planner behavior,
 *     schema enforcement, and error propagation for /api/plan.
 */
export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed. Use POST.' });
    return;
  }

  let profile: ProfileSummaryRequest;
  try {
    profile = sanitizeProfilePayload(req.body);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid profile payload.';
    res.status(400).json({ error: message });
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    res.status(500).json({ error: 'Server missing GEMINI_API_KEY.' });
    return;
  }

  const model = process.env.GEMINI_MODEL?.trim() || 'gemini-4-hydrogen';

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const response = await ai.models.generateContent({
      model,
      contents: buildPlannerPrompt(profile),
      config: {
        systemInstruction:
          'You are a strict data-cleaning planner. Output ONLY valid JSON matching the requested array schema. Never invent columns or operations.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING },
              op: { type: Type.STRING },
              params: {
                type: Type.OBJECT,
                properties: {
                  column: { type: Type.STRING },
                  columns: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                },
              },
              reason: { type: Type.STRING },
              expected: {
                type: Type.OBJECT,
                properties: {
                  rowsRemoved: { type: Type.INTEGER },
                  columnsDropped: { type: Type.INTEGER },
                  cellsChanged: { type: Type.INTEGER },
                },
              },
            },
            required: ['id', 'op', 'params', 'reason', 'expected'],
          },
        },
      },
    });

    const rawText = (response.text ?? '').trim();
    if (!rawText) {
      res.status(502).json({ error: 'Gemini returned an empty response.' });
      return;
    }

    const parsedJson: unknown = JSON.parse(rawText);
    res.status(200).json(parsedJson);
  } catch (error) {
    const status = extractHttpStatus(error);
    const message = error instanceof Error ? error.message : 'Gemini request failed.';
    res.status(status).json({ error: message });
  }
}
