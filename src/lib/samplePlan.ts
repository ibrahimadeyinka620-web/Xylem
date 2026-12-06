/**
 * File: src/lib/samplePlan.ts
 * (1) What it does: Provides the hardcoded 5-step cleaning plan (with one deliberate expected-count
 *     mismatch so the verifier demonstrates FAIL) and generates the ~60-row dirty tensile-test CSV.
 * (2) What changes in the app if you edit it: Editing SAMPLE_PLAN changes the cleaning steps and
 *     claimed counts; editing generateSampleDirtyDataset changes the rows loaded by "Load sample dirty data".
 */

import { PlanStep } from './operations';
import { DataRow, parseCsvText, serializeToCsv } from './profile';

/**
 * Constant: SAMPLE_PLAN
 * (1) What it does: Defines the 5 whitelisted cleaning steps for tensile-test data, including an
 *     intentional claim mismatch on step-4 (claims 3 rows removed, actual is 5) to trigger FAIL.
 * (2) What changes in the app if you edit it: Alters the steps displayed in PlanList, the operations
 *     executed during cleaning, and which step passes or fails verification.
 */
export const SAMPLE_PLAN: PlanStep[] = [
  {
    id: 'step-1',
    op: 'remove_duplicates',
    params: { column: 'specimen_id' },
    reason: 'Remove duplicate specimen_id entries so each tensile coupon appears once.',
    expected: { rowsRemoved: 4 },
  },
  {
    id: 'step-2',
    op: 'parse_numeric',
    params: { columns: ['strain', 'stress_mpa', 'yield_strength', 'uts'] },
    reason: 'Convert numbers stored as text (including scientific notation like "1.2e3") to numeric values.',
    expected: { cellsChanged: 5 },
  },
  {
    id: 'step-3',
    op: 'convert_units',
    params: {
      column: 'stress_mpa',
      fromUnit: 'Pa',
      toUnit: 'MPa',
      divisor: 1e6,
      minThreshold: 1e6,
    },
    reason: 'Convert stress_mpa values above 1e6 from Pa to MPa by dividing by 1,000,000.',
    expected: { cellsChanged: 3 },
  },
  {
    id: 'step-4',
    op: 'drop_rows_where',
    params: { condition: 'invalid_tensile_mechanics' },
    reason: 'Drop physically invalid rows (negative strain or yield_strength > uts). Intentionally claims 3 instead of 5 to demonstrate verification failure.',
    expected: { rowsRemoved: 3 },
  },
  {
    id: 'step-5',
    op: 'fill_missing',
    params: {
      columns: ['strain', 'stress_mpa', 'yield_strength', 'uts'],
      strategy: 'column_mean',
    },
    reason: 'Impute remaining blank numeric cells using each column mean.',
    expected: { cellsChanged: 4 },
  },
];

/**
 * Function: generateSampleDirtyDataset
 * (1) What it does: Builds a deterministic 60-row tensile-test dataset (columns: specimen_id,
 *     strain, stress_mpa, yield_strength, uts) containing 4 duplicate rows, 4 blank cells,
 *     3 negative strains, 2 rows where yield_strength > uts, 5 numbers stored as text (like "1.2e3"),
 *     and 3 stress values above 1e6 (Pa instead of MPa).
 * (2) What changes in the app if you edit it: Changes the sample rows loaded when the user clicks
 *     "Load sample dirty data", affecting initial profile counts and step verification numbers.
 */
export function generateSampleDirtyDataset(): {
  columns: string[];
  rows: DataRow[];
  csvText: string;
} {
  const columns = ['specimen_id', 'strain', 'stress_mpa', 'yield_strength', 'uts'];
  const baseRows: DataRow[] = [];

  for (let i = 1; i <= 56; i += 1) {
    const id = `SP-${String(i).padStart(3, '0')}`;
    const strain = Number((0.012 + ((i * 7) % 35) * 0.001).toFixed(4));
    const yieldStrength = Number((340 + ((i * 13) % 140)).toFixed(1));
    const uts = Number((yieldStrength + 85 + ((i * 5) % 60)).toFixed(1));
    const stressMpa = Number((yieldStrength + 30 + ((i * 9) % 50)).toFixed(1));

    baseRows.push({
      specimen_id: id,
      strain,
      stress_mpa: stressMpa,
      yield_strength: yieldStrength,
      uts,
    });
  }

  // Inject 3 negative strains (rows 4, 17, 32 -> indices 4, 17, 32)
  baseRows[4].strain = -0.0042;
  baseRows[17].strain = -0.0115;
  baseRows[32].strain = -0.0018;

  // Inject 2 rows where yield_strength > uts (indices 9, 28)
  baseRows[9].yield_strength = 640.0;
  baseRows[9].uts = 585.0;
  baseRows[28].yield_strength = 710.0;
  baseRows[28].uts = 635.0;

  // Inject 5 numbers stored as text including scientific notation like "1.2e3"
  // Keep these on valid non-dropped rows so all 5 remain after deduplication.
  baseRows[1].uts = '1.2e3';
  baseRows[6].stress_mpa = '4.5e2';
  baseRows[14].yield_strength = '3.8e2';
  baseRows[22].uts = '1.15e3';
  baseRows[36].stress_mpa = '6.2e2';

  // Inject 3 stress values above 1e6 suggesting Pa instead of MPa (indices 7, 19, 44)
  baseRows[7].stress_mpa = 425000000;
  baseRows[19].stress_mpa = 380000000;
  baseRows[44].stress_mpa = 510000000;

  // Inject 4 blank cells on non-dropped rows (indices 10, 20, 30, 48)
  baseRows[10].strain = null;
  baseRows[20].stress_mpa = null;
  baseRows[30].yield_strength = null;
  baseRows[48].uts = null;

  // Add 4 duplicate rows (copying clean rows 2, 11, 24, 39) -> total 60 rows
  const allRows: DataRow[] = [
    ...baseRows.slice(0, 15),
    { ...baseRows[2] },
    ...baseRows.slice(15, 30),
    { ...baseRows[11] },
    ...baseRows.slice(30, 45),
    { ...baseRows[24] },
    ...baseRows.slice(45),
    { ...baseRows[39] },
  ];

  // Round-trip through CSV serialize + parse so sample data goes through the exact same parser path
  const csvText = serializeToCsv(columns, allRows);
  const parsed = parseCsvText(csvText);
  return {
    columns: parsed.columns,
    rows: parsed.rows,
    csvText,
  };
}

/**
 * Function: generateNaiveDemoDataset
 * (1) What it does: Generates a demo CSV dataset containing an "Unnamed: 0" junk index column,
 *     80 blank rows (79 duplicate blanks), 18 duplicate data rows, and 4 scientific-notation text
 *     numbers so the naive plan claims 97 rows removed while actual Attempt 1 removes 79.
 * (2) What changes in the app if you edit it: Changes the fallback demo dataset loaded when
 *     clicking "Demo: naive plan" before uploading a user CSV file.
 */
export function generateNaiveDemoDataset(): {
  columns: string[];
  rows: DataRow[];
  csvText: string;
} {
  const columns = ['Unnamed: 0', 'sample_id', 'strain', 'stress_mpa', 'uts'];
  const rows: DataRow[] = [];

  // 42 unique data rows
  for (let i = 0; i < 42; i += 1) {
    rows.push({
      'Unnamed: 0': i,
      sample_id: `N-${String(i + 1).padStart(3, '0')}`,
      strain: Number((0.015 + (i % 20) * 0.001).toFixed(4)),
      stress_mpa: Number((410 + (i % 15) * 6).toFixed(1)),
      uts: Number((520 + (i % 18) * 5).toFixed(1)),
    });
  }

  // Convert 4 cells to scientific-notation text
  rows[2].uts = '1.2e3';
  rows[8].stress_mpa = '4.5e2';
  rows[14].uts = '9.8e2';
  rows[21].stress_mpa = '6.1e2';

  // 18 duplicate data rows (same data values as rows 0..17, but unique Unnamed: 0 indices!)
  for (let i = 0; i < 18; i += 1) {
    const source = rows[i];
    rows.push({
      'Unnamed: 0': 42 + i,
      sample_id: source.sample_id,
      strain: source.strain,
      stress_mpa: source.stress_mpa,
      uts: source.uts,
    });
  }

  // 80 blank rows (1st kept by remove_duplicates, 79 removed -> total naive duplicates = 79 + 18 = 97)
  for (let i = 0; i < 80; i += 1) {
    rows.push({
      'Unnamed: 0': null,
      sample_id: null,
      strain: null,
      stress_mpa: null,
      uts: null,
    });
  }

  const csvText = serializeToCsv(columns, rows);
  const parsed = parseCsvText(csvText);
  return {
    columns: parsed.columns,
    rows: parsed.rows,
    csvText,
  };
}
