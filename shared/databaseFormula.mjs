const operations = new Set(['+', '-', '*', '/']);
const validOperand = operand => Number.isFinite(operand) ||
  (operand && typeof operand.field === 'string' && operand.field.length > 0);

export const maxFormulaDecimalPlaces = 20;

export function validFormulaDecimalPlaces(value) {
  return Number.isInteger(value) && value >= 0 && value <= maxFormulaDecimalPlaces;
}

export function validFormula(formula) {
  return Boolean(formula && operations.has(formula.operator) && validOperand(formula.left) && validOperand(formula.right) &&
    (formula.roundUp === undefined || typeof formula.roundUp === 'boolean') &&
    (formula.decimalPlaces === undefined || validFormulaDecimalPlaces(formula.decimalPlaces)));
}

function decimalRatio(value) {
  const [mantissa, exponent = '0'] = value.toString().split('e');
  const [integer, fraction = ''] = mantissa.split('.');
  const scale = Number(exponent) - fraction.length;
  const units = BigInt(integer + fraction);
  return scale >= 0 ? [units * 10n ** BigInt(scale), 1n] : [units, 10n ** BigInt(-scale)];
}

function roundUpFormula(left, right, operator, decimalPlaces) {
  // Use the decimal values of the operands so an exact cent cannot pick up a floating-point remainder.
  const [a, b] = decimalRatio(left);
  const [c, d] = decimalRatio(right);
  let numerator;
  let denominator;
  switch (operator) {
    case '+': numerator = a * d + c * b; denominator = b * d; break;
    case '-': numerator = a * d - c * b; denominator = b * d; break;
    case '*': numerator = a * c; denominator = b * d; break;
    case '/':
      if (c === 0n) return null;
      numerator = a * d;
      denominator = b * c;
      break;
  }
  if (denominator < 0n) {
    numerator = -numerator;
    denominator = -denominator;
  }
  const scaled = numerator * 10n ** BigInt(decimalPlaces);
  const ceiling = scaled / denominator + (scaled % denominator > 0n ? 1n : 0n);
  const result = Number(`${ceiling}e-${decimalPlaces}`);
  return Number.isFinite(result) ? result : null;
}

export function calculateFormula(formula, readField) {
  if (!validFormula(formula)) return null;
  const left = typeof formula.left === 'number' ? formula.left : readField(formula.left.field);
  const right = typeof formula.right === 'number' ? formula.right : readField(formula.right.field);
  if (!Number.isFinite(left) || !Number.isFinite(right)) return null;
  if (formula.roundUp) return roundUpFormula(left, right, formula.operator, formula.decimalPlaces ?? 0);
  let result;
  switch (formula.operator) {
    case '+': result = left + right; break;
    case '-': result = left - right; break;
    case '*': result = left * right; break;
    case '/': result = right === 0 ? NaN : left / right; break;
  }
  return Number.isFinite(result) ? result : null;
}
