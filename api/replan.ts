/**
 * File: api/replan.ts
 * (1) What it does: Vercel serverless function (and backend handler for POST /api/replan) that
 *     accepts a failed cleaning step, its claimed vs actual counts, and the dataset's profile
 *     summary JSON (never raw CSV rows), and asks Gemini for ONE corrected step as JSON.
 * (2) What changes in the app if you edit it: Alters the AI correction prompt, schema validation,
 *     and error/429 handling used when the correction loop attempts to repair a failed step.
 */

import { GoogleGenAI, Type } from '@google/genai';

export interface ReplanApiRequest {
  method?: string;
  body?: unknown;
}

export interface ReplanApiResponse {
  status: (code: number) => ReplanApiResponse;
  json: (payload: unknown) => void;
}

export interface ReplanProfileSummary {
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

export interface ReplanRequestPayload {
  failedStep: {
    id: string;
    op: string;
    params: Record<string, unknown>;
    reason: string;
    expected: Record<string, unknown>;
  };
  claimed: number;
  actual: number;
  profile: ReplanProfileSummary;
}

const FORBIDDEN_RAW_KEYS = ['rows', 'data', 'csv', 'csvText', 'rawRows'];

/**
 * Function: rejectRawRowKeys
 * (1) What it does: Recursively ensures no raw CSV row fields (rows, data, csv, csvText, rawRows)
 *     are present in the incoming /api/replan request payload.
 * (2) What changes in the app if you edit it: Changes the strict privacy guard preventing raw
 *     experiment rows from ever reaching the Gemini replanning endpoint.
 */
function rejectRawRowKeys(obj: Record<string, unknown>): void {
  for (const forbidden of FORBIDDEN_RAW_KEYS) {
    if (forbidden in obj) {
      throw new Error(`Forbidden field "${forbidden}": /api/replan accepts profile summary only, never raw CSV rows.`);
    }
  }
}

/**
 * Function: sanitizeReplanPayload
 * (1) What it does: Parses and validates the /api/replan request body, ensuring failedStep,
 *     claimed, actual, and a clean profile summary are present without raw rows.
 * (2) What changes in the app if you edit it: Changes what fields the client must send to
 *     POST /api/replan when a step fails verification.
 */
function sanitizeReplanPayload(body: unknown): ReplanRequestPayload {
  let parsed = body;
  if (typeof body === 'string') {
    parsed = JSON.parse(body);
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Request body must be a JSON object.');
  }

  const record = parsed as Record<string, unknown>;
  rejectRawRowKeys(record);

  if (!record.failedStep || typeof record.failedStep !== 'object' || Array.isArray(record.failedStep)) {
    throw new Error('Missing or invalid "failedStep" object.');
  }
  const failedStepRaw = record.failedStep as Record<string, unknown>;
  rejectRawRowKeys(failedStepRaw);

  if (typeof record.claimed !== 'number' || !Number.isFinite(record.claimed)) {
    throw new Error('Missing or invalid "claimed" number.');
  }
  if (typeof record.actual !== 'number' || !Number.isFinite(record.actual)) {
    throw new Error('Missing or invalid "actual" number.');
  }

  if (!record.profile || typeof record.profile !== 'object' || Array.isArray(record.profile)) {
    throw new Error('Missing or invalid "profile" summary object.');
  }
  const profileRaw = record.profile as Record<string, unknown>;
  rejectRawRowKeys(profileRaw);

  if (!Array.isArray(profileRaw.columns) || !profileRaw.columns.every((c) => typeof c === 'string')) {
    throw new Error('Invalid profile: "columns" must be an array of strings.');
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

  const rawTypes = profileRaw.columnTypes;
  const columnTypes: Record<string, string> = {};
  if (rawTypes && typeof rawTypes === 'object' && !Array.isArray(rawTypes)) {
    for (const [k, v] of Object.entries(rawTypes as Record<string, unknown>)) {
      if (typeof v === 'string') {
        columnTypes[k] = v;
      }
    }
  }

  return {
    failedStep: {
      id: typeof failedStepRaw.id === 'string' ? failedStepRaw.id : 'step-1',
      op: typeof failedStepRaw.op === 'string' ? failedStepRaw.op : '',
      params:
        failedStepRaw.params && typeof failedStepRaw.params === 'object' && !Array.isArray(failedStepRaw.params)
          ? (failedStepRaw.params as Record<string, unknown>)
          : {},
      reason: typeof failedStepRaw.reason === 'string' ? failedStepRaw.reason : '',
      expected:
        failedStepRaw.expected && typeof failedStepRaw.expected === 'object' && !Array.isArray(failedStepRaw.expected)
          ? (failedStepRaw.expected as Record<string, unknown>)
          : {},
    },
    claimed: record.claimed,
    actual: record.actual,
    profile: {
      rowCount: toCount(profileRaw.rowCount, 'rowCount'),
      nullCount: toCount(profileRaw.nullCount, 'nullCount'),
      blankRowCount: toCount(profileRaw.blankRowCount, 'blankRowCount'),
      duplicateCount: toCount(profileRaw.duplicateCount, 'duplicateCount'),
      numericTextCount: toCount(profileRaw.numericTextCount ?? 0, 'numericTextCount'),
      numericTextColumns: toStringArray(profileRaw.numericTextColumns),
      junkColumns: toStringArray(profileRaw.junkColumns),
      columns: profileRaw.columns as string[],
      columnTypes,
    },
  };
}

/**
 * Function: buildReplanPrompt
 * (1) What it does: Formats the failed step, claimed vs actual discrepancy, and profile summary
 *     into a prompt instructing Gemini to return ONE corrected step as JSON.
 * (2) What changes in the app if you edit it: Alters how Gemini diagnoses why a cleaning step
 *     mismatched and which corrected step it proposes.
 */
function buildReplanPrompt(payload: ReplanRequestPayload): string {
  return [
    'A CSV cleaning step failed verification because its claimed count did not match the actual count.',
    'The data has been rolled back to its snapshot before the step.',
    '',
    'Failed step:',
    JSON.stringify(payload.failedStep, null, 2),
    `Claimed count: ${payload.claimed}`,
    `Actual count: ${payload.actual}`,
    '',
    'Current dataset profile summary (never invent columns outside profile.columns):',
    JSON.stringify(payload.profile, null, 2),
    '',
    'Return ONLY ONE corrected step JSON object with shape { "id": string, "op": string, "params": object, "reason": string, "expected": object }.',
    'Rules:',
    '1. "op" MUST be one of: "remove_blank_rows", "drop_junk_columns", "remove_duplicates", "parse_numeric".',
    '2. Only reference exact column names present in profile.columns.',
    '3. If remove_duplicates failed and profile.junkColumns is non-empty, return a "drop_junk_columns" step to remove the junk columns first (params: { "columns": profile.junkColumns }, expected: { "columnsDropped": profile.junkColumns.length }).',
    '4. Otherwise, return a corrected step with an accurate expected count derived from the profile or observed actual count.',
    '5. "reason" MUST be one plain-English sentence explaining what went wrong and how this step fixes it.',
  ].join('\n');
}

/**
 * Function: extractHttpStatus
 * (1) What it does: Extracts an HTTP status code from a Gemini SDK error, detecting 429 rate limits.
 * (2) What changes in the app if you edit it: Changes how upstream Gemini errors map to HTTP
 *     status codes returned by /api/replan.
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
 * (1) What it does: Vercel serverless endpoint handler for POST /api/replan that validates the
 *     request, invokes Gemini with process.env.GEMINI_API_KEY and GEMINI_MODEL, and returns ONE
 *     corrected step JSON object.
 * (2) What changes in the app if you edit it: Changes server-side replanning behavior, schema
 *     constraints, and error propagation for /api/replan.
 */
export default async function handler(
  req: ReplanApiRequest,
  res: ReplanApiResponse
): Promise<void> {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed. Use POST.' });
    return;
  }

  let payload: ReplanRequestPayload;
  try {
    payload = sanitizeReplanPayload(req.body);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid replan payload.';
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
      contents: buildReplanPrompt(payload),
      config: {
        systemInstruction:
          'You are a strict data-cleaning replanner. Output ONLY ONE valid JSON step object matching the schema. Never invent columns or operations.',
        responseMimeType: 'application/json',
        responseSchema: {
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
    });

    const rawText = (response.text ?? '').trim();
    if (!rawText) {
      res.status(502).json({ error: 'Gemini returned an empty replan response.' });
      return;
    }

    const parsedStep: unknown = JSON.parse(rawText);
    res.status(200).json(parsedStep);
  } catch (error) {
    const status = extractHttpStatus(error);
    const message = error instanceof Error ? error.message : 'Gemini replan request failed.';
    res.status(status).json({ error: message });
  }
}
