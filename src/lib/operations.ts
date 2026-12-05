/**
 * File: src/lib/operations.ts
 * (1) What it does: Defines the strict whitelist of allowed cleaning operations (remove_blank_rows,
 *     drop_junk_columns, remove_duplicates, drop_rows_where with fixed named conditions,
 *     fill_missing, convert_units, parse_numeric), checks required columns, and executes each
 *     operation immutably while measuring rowsRemoved, columnsDropped, and cellsChanged.
 * (2) What changes in the app if you edit it: Controls which operations are permitted in a plan,
 *     which columns are treated as required (triggering SKIPPED when absent), and how each
 *     cleaning step transforms rows and columns.
 */

import { isNumericText, toFiniteNumber } from './checks';
import { DataRow, isJunkColumnName, isNullValue, isRowBlank } from './profile';

export type OperationName =
  | 'remove_blank_rows'
  | 'drop_junk_columns'
  | 'remove_duplicates'
  | 'drop_rows_where'
  | 'fill_missing'
  | 'convert_units'
  | 'parse_numeric';

export type NamedDropCondition =
  | 'negative_strain'
  | 'yield_gt_uts'
  | 'invalid_tensile_mechanics'
  | 'missing_specimen_id';

export interface StepExpected {
  rowsRemoved?: number;
  columnsDropped?: number;
  cellsChanged?: number;
}

export interface PlanStep {
  id: string;
  op: OperationName;
  params: Record<string, unknown>;
  reason: string;
  expected: StepExpected;
}

export interface OperationMeasuredResult {
  rowsRemoved: number;
  columnsDropped: number;
  cellsChanged: number;
}

export interface OperationOutput {
  rows: DataRow[];
  columns: string[];
  measured: OperationMeasuredResult;
}

export const ALLOWED_OPERATIONS: ReadonlySet<OperationName> = new Set<OperationName>([
  'remove_blank_rows',
  'drop_junk_columns',
  'remove_duplicates',
  'drop_rows_where',
  'fill_missing',
  'convert_units',
  'parse_numeric',
]);

/**
 * Constant map: NAMED_DROP_CONDITIONS
 * (1) What it does: Maps fixed, named condition identifiers to deterministic row predicates
 *     so drop_rows_where never executes arbitrary code strings.
 * (2) What changes in the app if you edit it: Adding or altering a predicate changes which rows
 *     drop_rows_where removes for that named condition.
 */
const NAMED_DROP_CONDITIONS: Record<NamedDropCondition, (row: DataRow) => boolean> = {
  negative_strain: (row) => {
    const strain = toFiniteNumber(row['strain']);
    return strain !== null && strain < 0;
  },
  yield_gt_uts: (row) => {
    const yieldStrength = toFiniteNumber(row['yield_strength']);
    const uts = toFiniteNumber(row['uts']);
    return yieldStrength !== null && uts !== null && yieldStrength > uts;
  },
  invalid_tensile_mechanics: (row) => {
    const strain = toFiniteNumber(row['strain']);
    const yieldStrength = toFiniteNumber(row['yield_strength']);
    const uts = toFiniteNumber(row['uts']);
    const hasNegativeStrain = strain !== null && strain < 0;
    const hasYieldGtUts = yieldStrength !== null && uts !== null && yieldStrength > uts;
    return hasNegativeStrain || hasYieldGtUts;
  },
  missing_specimen_id: (row) => isNullValue(row['specimen_id']),
};

/**
 * Function: getMissingRequiredColumns
 * (1) What it does: Inspects a PlanStep and returns any required column names that are missing
 *     from the current dataset's columns so the runner can mark the step SKIPPED.
 * (2) What changes in the app if you edit it: Alters when steps are skipped due to missing
 *     columns and which column names appear in SKIPPED step messages.
 */
export function getMissingRequiredColumns(step: PlanStep, availableColumns: string[]): string[] {
  const availableSet = new Set(availableColumns);
  const required = new Set<string>();

  if (typeof step.params.column === 'string' && step.params.column.trim() !== '') {
    required.add(step.params.column);
  }

  if (Array.isArray(step.params.columns)) {
    for (const col of step.params.columns) {
      if (typeof col === 'string' && col.trim() !== '') {
        required.add(col);
      }
    }
  }

  if (step.op === 'drop_rows_where') {
    const cond = step.params.condition as NamedDropCondition | undefined;
    if (cond === 'negative_strain') {
      required.add('strain');
    } else if (cond === 'yield_gt_uts') {
      required.add('yield_strength');
      required.add('uts');
    } else if (cond === 'invalid_tensile_mechanics') {
      required.add('strain');
      required.add('yield_strength');
      required.add('uts');
    } else if (cond === 'missing_specimen_id') {
      required.add('specimen_id');
    }
  }

  return Array.from(required).filter((col) => !availableSet.has(col));
}

/**
 * Function: cloneRows
 * (1) What it does: Creates shallow copies of every DataRow so operations never mutate prior snapshots.
 * (2) What changes in the app if you edit it: Removing cloning could corrupt the original uploaded
 *     dataset or previous step snapshots used for before/after comparisons.
 */
function cloneRows(rows: DataRow[]): DataRow[] {
  return rows.map((row) => ({ ...row }));
}

/**
 * Function: opRemoveBlankRows
 * (1) What it does: Removes rows where every column in the dataset is blank/null and counts rowsRemoved.
 * (2) What changes in the app if you edit it: Changes how completely empty rows are stripped and
 *     counted during the remove_blank_rows step.
 */
function opRemoveBlankRows(rows: DataRow[], columns: string[]): OperationOutput {
  const kept: DataRow[] = [];
  let rowsRemoved = 0;

  for (const row of cloneRows(rows)) {
    if (isRowBlank(row, columns)) {
      rowsRemoved += 1;
    } else {
      kept.push(row);
    }
  }

  return {
    rows: kept,
    columns: [...columns],
    measured: { rowsRemoved, columnsDropped: 0, cellsChanged: 0 },
  };
}

/**
 * Function: opDropJunkColumns
 * (1) What it does: Removes specified junk columns (such as "Unnamed: 0") from both the column
 *     schema and every row object, returning the updated column list and columnsDropped count.
 * (2) What changes in the app if you edit it: Changes how junk index columns are dropped from
 *     the dataset and exported CSV.
 */
function opDropJunkColumns(
  rows: DataRow[],
  columns: string[],
  params: Record<string, unknown>
): OperationOutput {
  const targetList = Array.isArray(params.columns)
    ? params.columns.filter((c): c is string => typeof c === 'string')
    : columns.filter((col) => isJunkColumnName(col));

  const dropSet = new Set(targetList);
  const nextColumns = columns.filter((col) => !dropSet.has(col));
  const columnsDropped = columns.length - nextColumns.length;

  const nextRows = cloneRows(rows).map((row) => {
    for (const col of dropSet) {
      delete row[col];
    }
    return row;
  });

  return {
    rows: nextRows,
    columns: nextColumns,
    measured: { rowsRemoved: 0, columnsDropped, cellsChanged: 0 },
  };
}

/**
 * Function: opRemoveDuplicates
 * (1) What it does: Keeps the first row for each unique key (specified column or full row)
 *     and removes subsequent duplicates.
 * (2) What changes in the app if you edit it: Alters deduplication behavior and the rowsRemoved count
 *     reported for remove_duplicates steps.
 */
function opRemoveDuplicates(
  rows: DataRow[],
  columns: string[],
  params: Record<string, unknown>
): OperationOutput {
  const column = typeof params.column === 'string' && params.column.trim() !== '' ? params.column : null;
  const seen = new Set<string>();
  const kept: DataRow[] = [];
  let rowsRemoved = 0;

  for (const row of cloneRows(rows)) {
    const key = column
      ? isNullValue(row[column])
        ? `__null_${kept.length}`
        : String(row[column]).trim()
      : JSON.stringify(columns.map((col) => row[col] ?? null));

    if (seen.has(key)) {
      rowsRemoved += 1;
    } else {
      seen.add(key);
      kept.push(row);
    }
  }

  return {
    rows: kept,
    columns: [...columns],
    measured: { rowsRemoved, columnsDropped: 0, cellsChanged: 0 },
  };
}

/**
 * Function: opDropRowsWhere
 * (1) What it does: Filters out rows matching a fixed named condition from NAMED_DROP_CONDITIONS.
 * (2) What changes in the app if you edit it: Changes how drop_rows_where validates named
 *     conditions and counts removed rows.
 */
function opDropRowsWhere(
  rows: DataRow[],
  columns: string[],
  params: Record<string, unknown>
): OperationOutput {
  const conditionName = params.condition as NamedDropCondition;
  const predicate = NAMED_DROP_CONDITIONS[conditionName];
  if (!predicate) {
    throw new Error(`Unsupported drop_rows_where condition: "${String(params.condition)}"`);
  }

  const kept: DataRow[] = [];
  let rowsRemoved = 0;

  for (const row of cloneRows(rows)) {
    if (predicate(row)) {
      rowsRemoved += 1;
    } else {
      kept.push(row);
    }
  }

  return {
    rows: kept,
    columns: [...columns],
    measured: { rowsRemoved, columnsDropped: 0, cellsChanged: 0 },
  };
}

/**
 * Function: opParseNumeric
 * (1) What it does: Converts numeric strings (including scientific notation like "1.2e3") in the
 *     specified columns into JavaScript numbers and counts changed cells.
 * (2) What changes in the app if you edit it: Alters which string values parse_numeric coerces
 *     to numbers and updates cellsChanged accordingly.
 */
function opParseNumeric(
  rows: DataRow[],
  columns: string[],
  params: Record<string, unknown>
): OperationOutput {
  const targetCols = Array.isArray(params.columns)
    ? params.columns.filter((c): c is string => typeof c === 'string')
    : [];

  const nextRows = cloneRows(rows);
  let cellsChanged = 0;

  for (const row of nextRows) {
    for (const col of targetCols) {
      const val = row[col];
      if (isNumericText(val)) {
        const parsed = Number(String(val).trim());
        if (Number.isFinite(parsed)) {
          row[col] = parsed;
          cellsChanged += 1;
        }
      }
    }
  }

  return {
    rows: nextRows,
    columns: [...columns],
    measured: { rowsRemoved: 0, columnsDropped: 0, cellsChanged },
  };
}

/**
 * Function: opConvertUnits
 * (1) What it does: Scales numeric values exceeding minThreshold in a target column by dividing
 *     by divisor (e.g., Pa -> MPa by dividing values > 1e6 by 1e6).
 * (2) What changes in the app if you edit it: Changes unit conversion scaling, rounding, and
 *     the cellsChanged count for convert_units steps.
 */
function opConvertUnits(
  rows: DataRow[],
  columns: string[],
  params: Record<string, unknown>
): OperationOutput {
  const column = typeof params.column === 'string' ? params.column : 'stress_mpa';
  const divisor = typeof params.divisor === 'number' && params.divisor !== 0 ? params.divisor : 1e6;
  const minThreshold = typeof params.minThreshold === 'number' ? params.minThreshold : 1e6;

  const nextRows = cloneRows(rows);
  let cellsChanged = 0;

  for (const row of nextRows) {
    const val = row[column];
    if (typeof val === 'number' && Number.isFinite(val) && val > minThreshold) {
      row[column] = Number((val / divisor).toFixed(4));
      cellsChanged += 1;
    }
  }

  return {
    rows: nextRows,
    columns: [...columns],
    measured: { rowsRemoved: 0, columnsDropped: 0, cellsChanged },
  };
}

/**
 * Function: opFillMissing
 * (1) What it does: Fills null/blank cells in specified columns using column_mean, column_median,
 *     or zero, and counts every cell filled.
 * (2) What changes in the app if you edit it: Alters missing-value imputation values and the
 *     cellsChanged count for fill_missing steps.
 */
function opFillMissing(
  rows: DataRow[],
  columns: string[],
  params: Record<string, unknown>
): OperationOutput {
  const targetCols = Array.isArray(params.columns)
    ? params.columns.filter((c): c is string => typeof c === 'string')
    : [];
  const strategy =
    params.strategy === 'column_median' || params.strategy === 'zero'
      ? params.strategy
      : 'column_mean';

  const nextRows = cloneRows(rows);
  let cellsChanged = 0;

  for (const col of targetCols) {
    const numericValues: number[] = [];
    for (const row of nextRows) {
      const val = row[col];
      if (typeof val === 'number' && Number.isFinite(val)) {
        numericValues.push(val);
      }
    }

    let fillValue = 0;
    if (strategy === 'column_mean' && numericValues.length > 0) {
      const sum = numericValues.reduce((acc, v) => acc + v, 0);
      fillValue = Number((sum / numericValues.length).toFixed(4));
    } else if (strategy === 'column_median' && numericValues.length > 0) {
      const sorted = [...numericValues].sort((a, b) => a - b);
      const mid = Math.floor(sorted.length / 2);
      fillValue =
        sorted.length % 2 === 0
          ? Number(((sorted[mid - 1] + sorted[mid]) / 2).toFixed(4))
          : Number(sorted[mid].toFixed(4));
    }

    for (const row of nextRows) {
      if (Object.prototype.hasOwnProperty.call(row, col) && isNullValue(row[col])) {
        row[col] = fillValue;
        cellsChanged += 1;
      }
    }
  }

  return {
    rows: nextRows,
    columns: [...columns],
    measured: { rowsRemoved: 0, columnsDropped: 0, cellsChanged },
  };
}

/**
 * Function: executeOperation
 * (1) What it does: Validates that the requested operation belongs to ALLOWED_OPERATIONS and
 *     dispatches execution to the matching whitelisted handler.
 * (2) What changes in the app if you edit it: Controls the single entry point for running any
 *     plan step; rejecting unknown ops here enforces the whitelist guarantee.
 */
export function executeOperation(
  rows: DataRow[],
  op: OperationName,
  params: Record<string, unknown>,
  columns?: string[]
): OperationOutput {
  if (!ALLOWED_OPERATIONS.has(op)) {
    throw new Error(`Operation "${String(op)}" is not in the ProofClean whitelist.`);
  }

  const activeColumns =
    columns && columns.length > 0
      ? columns
      : rows.length > 0
        ? Object.keys(rows[0])
        : [];

  switch (op) {
    case 'remove_blank_rows':
      return opRemoveBlankRows(rows, activeColumns);
    case 'drop_junk_columns':
      return opDropJunkColumns(rows, activeColumns, params);
    case 'remove_duplicates':
      return opRemoveDuplicates(rows, activeColumns, params);
    case 'drop_rows_where':
      return opDropRowsWhere(rows, activeColumns, params);
    case 'parse_numeric':
      return opParseNumeric(rows, activeColumns, params);
    case 'convert_units':
      return opConvertUnits(rows, activeColumns, params);
    case 'fill_missing':
      return opFillMissing(rows, activeColumns, params);
  }
}
