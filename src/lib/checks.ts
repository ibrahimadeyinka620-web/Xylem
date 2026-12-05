/**
 * File: src/lib/checks.ts
 * (1) What it does: Runs domain-specific materials-science checks only when the required columns
 *     exist (matched case-insensitively), and reports whether any domain rules matched the file.
 * (2) What changes in the app if you edit it: Modifying column matching or thresholds changes
 *     which domain checks run on uploaded files and when "No domain rules matched this file" appears.
 */

import {
  CellValue,
  DataRow,
  findColumnByNameInsensitive,
  isNullValue,
  isNumericTextCell,
} from './profile';

export interface TextNumberCell {
  rowIndex: number;
  column: string;
  value: string;
}

export interface MaterialsCheckItem {
  applicable: boolean;
  count: number;
  rowIndices: number[];
}

export interface NumbersAsTextCheckItem {
  applicable: boolean;
  count: number;
  examples: string[];
  cells: TextNumberCell[];
}

export interface MaterialsCheckReport {
  hasMatchedDomainRules: boolean;
  negativeStrain: MaterialsCheckItem;
  yieldGreaterThanUts: MaterialsCheckItem;
  duplicateSpecimenId: MaterialsCheckItem;
  numbersStoredAsText: NumbersAsTextCheckItem;
  stressAbove1e6: MaterialsCheckItem;
  totalIssues: number;
}

/**
 * Function: toFiniteNumber
 * (1) What it does: Safely converts a cell value (number or numeric string such as "1.2e3")
 *     into a finite JavaScript number, returning null for blanks or non-numeric text.
 * (2) What changes in the app if you edit it: Alters numeric parsing across materials checks
 *     and affects how negative strain, yield > UTS, and stress > 1e6 are detected.
 */
export function toFiniteNumber(value: CellValue | undefined): number | null {
  if (isNullValue(value)) {
    return null;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  const trimmed = String(value).trim();
  if (trimmed === '') {
    return null;
  }
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Function: isNumericText
 * (1) What it does: Re-exports numeric-text detection so operations and checks share the exact rule.
 * (2) What changes in the app if you edit it: Changes what cells are reported under
 *     "Numbers stored as text" and parsed by parse_numeric.
 */
export function isNumericText(value: CellValue | undefined): boolean {
  return isNumericTextCell(value);
}

/**
 * Function: runMaterialsChecks
 * (1) What it does: Checks which materials columns exist (case-insensitively), runs only the
 *     applicable domain checks, and sets hasMatchedDomainRules = false if none match.
 * (2) What changes in the app if you edit it: Changes which domain checks appear for uploaded
 *     CSVs and when UploadPanel displays "No domain rules matched this file".
 */
export function runMaterialsChecks(rows: DataRow[], providedColumns?: string[]): MaterialsCheckReport {
  const columns =
    providedColumns && providedColumns.length > 0
      ? providedColumns
      : rows.length > 0
        ? Object.keys(rows[0])
        : [];

  const strainCol = findColumnByNameInsensitive(columns, 'strain');
  const yieldCol = findColumnByNameInsensitive(columns, 'yield_strength');
  const utsCol = findColumnByNameInsensitive(columns, 'uts');
  const specimenIdCol = findColumnByNameInsensitive(columns, 'specimen_id');
  const stressCol = findColumnByNameInsensitive(columns, 'stress_mpa');

  const materialsNumericCols = [strainCol, stressCol, yieldCol, utsCol].filter(
    (col): col is string => col !== null
  );

  const negativeStrainApplicable = strainCol !== null;
  const yieldGtUtsApplicable = yieldCol !== null && utsCol !== null;
  const duplicateIdApplicable = specimenIdCol !== null;
  const numbersAsTextApplicable = materialsNumericCols.length > 0;
  const stressAbove1e6Applicable = stressCol !== null;

  const hasMatchedDomainRules =
    negativeStrainApplicable ||
    yieldGtUtsApplicable ||
    duplicateIdApplicable ||
    numbersAsTextApplicable ||
    stressAbove1e6Applicable;

  if (!hasMatchedDomainRules) {
    return {
      hasMatchedDomainRules: false,
      negativeStrain: { applicable: false, count: 0, rowIndices: [] },
      yieldGreaterThanUts: { applicable: false, count: 0, rowIndices: [] },
      duplicateSpecimenId: { applicable: false, count: 0, rowIndices: [] },
      numbersStoredAsText: { applicable: false, count: 0, examples: [], cells: [] },
      stressAbove1e6: { applicable: false, count: 0, rowIndices: [] },
      totalIssues: 0,
    };
  }

  const negativeStrainIndices: number[] = [];
  const yieldGtUtsIndices: number[] = [];
  const duplicateIdIndices: number[] = [];
  const textNumberCells: TextNumberCell[] = [];
  const stressAbove1e6Indices: number[] = [];

  const seenSpecimenIds = new Set<string>();

  rows.forEach((row, rowIndex) => {
    if (strainCol) {
      const strainVal = toFiniteNumber(row[strainCol]);
      if (strainVal !== null && strainVal < 0) {
        negativeStrainIndices.push(rowIndex);
      }
    }

    if (yieldCol && utsCol) {
      const yieldVal = toFiniteNumber(row[yieldCol]);
      const utsVal = toFiniteNumber(row[utsCol]);
      if (yieldVal !== null && utsVal !== null && yieldVal > utsVal) {
        yieldGtUtsIndices.push(rowIndex);
      }
    }

    if (specimenIdCol) {
      const idVal = row[specimenIdCol];
      if (!isNullValue(idVal)) {
        const normalizedId = String(idVal).trim();
        if (seenSpecimenIds.has(normalizedId)) {
          duplicateIdIndices.push(rowIndex);
        } else {
          seenSpecimenIds.add(normalizedId);
        }
      }
    }

    for (const col of materialsNumericCols) {
      if (isNumericText(row[col])) {
        textNumberCells.push({
          rowIndex,
          column: col,
          value: String(row[col]),
        });
      }
    }

    if (stressCol) {
      const stressVal = toFiniteNumber(row[stressCol]);
      if (stressVal !== null && stressVal > 1e6) {
        stressAbove1e6Indices.push(rowIndex);
      }
    }
  });

  const examples = Array.from(new Set(textNumberCells.map((c) => c.value))).slice(0, 4);

  const totalIssues =
    negativeStrainIndices.length +
    yieldGtUtsIndices.length +
    duplicateIdIndices.length +
    textNumberCells.length +
    stressAbove1e6Indices.length;

  return {
    hasMatchedDomainRules: true,
    negativeStrain: {
      applicable: negativeStrainApplicable,
      count: negativeStrainIndices.length,
      rowIndices: negativeStrainIndices,
    },
    yieldGreaterThanUts: {
      applicable: yieldGtUtsApplicable,
      count: yieldGtUtsIndices.length,
      rowIndices: yieldGtUtsIndices,
    },
    duplicateSpecimenId: {
      applicable: duplicateIdApplicable,
      count: duplicateIdIndices.length,
      rowIndices: duplicateIdIndices,
    },
    numbersStoredAsText: {
      applicable: numbersAsTextApplicable,
      count: textNumberCells.length,
      examples,
      cells: textNumberCells,
    },
    stressAbove1e6: {
      applicable: stressAbove1e6Applicable,
      count: stressAbove1e6Indices.length,
      rowIndices: stressAbove1e6Indices,
    },
    totalIssues,
  };
}
