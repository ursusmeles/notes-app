export type FormulaOperand = number | { field: string };
export type Formula = { operator: '+' | '-' | '*' | '/'; left: FormulaOperand; right: FormulaOperand; roundUp?: boolean; decimalPlaces?: number };
export const maxFormulaDecimalPlaces: number;
export function validFormulaDecimalPlaces(value: unknown): value is number;
export function validFormula(formula: unknown): formula is Formula;
export function calculateFormula(formula: Formula | undefined, readField: (id: string) => unknown): number | null;
