export interface LineAmountInput {
  quantity: unknown;
  unitPrice: unknown;
}

export interface TotalsPreview {
  lineTotals: (number | null)[];
  subtotal: number;
  total: number;
}

function finiteNumber(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/**
 * Half away from zero, to 2 decimal places, matching decimal AwayFromZero.
 * toFixed(8) recovers values such as 1.005 that binary floats store slightly low.
 * The server total remains the source of truth.
 */
export function roundMoney(amount: number): number {
  if (!Number.isFinite(amount)) {
    return amount;
  }
  const negative = amount < 0;
  const [whole, frac = ''] = Math.abs(amount).toFixed(8).split('.');
  const digits = frac.padEnd(3, '0');
  let cents = Number(whole) * 100 + Number(digits.slice(0, 2));
  if (digits[2] >= '5') {
    cents += 1;
  }
  const rounded = cents / 100;
  return negative ? -rounded : rounded;
}

export function hasAtMostTwoDecimalPlaces(value: number): boolean {
  if (!Number.isFinite(value)) {
    return false;
  }
  return Math.abs(value - roundMoney(value)) < 1e-9;
}

function previewLineTotal(line: LineAmountInput): number | null {
  const quantity = finiteNumber(line.quantity);
  const unitPrice = finiteNumber(line.unitPrice);
  if (quantity === null || !Number.isInteger(quantity) || quantity < 1) {
    return null;
  }
  if (unitPrice === null || unitPrice < 0 || !hasAtMostTwoDecimalPlaces(unitPrice)) {
    return null;
  }
  return roundMoney(quantity * unitPrice);
}

export function previewTotals(lines: readonly LineAmountInput[]): TotalsPreview {
  const lineTotals = lines.map(previewLineTotal);
  const subtotal = roundMoney(
    lineTotals.reduce<number>(
      (sum, lineTotal) => (lineTotal === null ? sum : sum + lineTotal),
      0,
    ),
  );
  return { lineTotals, subtotal, total: subtotal };
}

export function formatMoney(amount: number, currency: string): string {
  const code = currency.trim().toUpperCase();
  const plain = `${roundMoney(amount).toFixed(2)}${code ? ` ${code}` : ''}`;
  if (!/^[A-Z]{3}$/.test(code)) {
    return plain;
  }
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: code,
      currencyDisplay: 'code',
    }).format(amount);
  } catch {
    return plain;
  }
}
