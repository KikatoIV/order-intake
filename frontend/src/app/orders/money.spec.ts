import { hasAtMostTwoDecimalPlaces, previewTotals } from './money';

describe('order total preview', () => {
  it('rounds each line total half away from zero to 2 decimal places', () => {
    const preview = previewTotals([
      { quantity: 2, unitPrice: 4.5 },
      { quantity: 1, unitPrice: 10.995 },
      { quantity: 1, unitPrice: 1.005 },
    ]);

    expect(preview.lineTotals).toEqual([9, 11, 1.01]);
  });

  it('sets the order total equal to the subtotal, the sum of rounded line totals', () => {
    const preview = previewTotals([
      { quantity: 1, unitPrice: 0.1 },
      { quantity: 1, unitPrice: 0.2 },
      { quantity: 3, unitPrice: 1.25 },
      { quantity: null, unitPrice: 5 },
    ]);

    expect(preview.lineTotals).toEqual([0.1, 0.2, 3.75, null]);
    expect(preview.subtotal).toBe(4.05);
    expect(preview.total).toBe(preview.subtotal);
  });

  it('rejects a unit price with more than 2 decimal places', () => {
    expect(hasAtMostTwoDecimalPlaces(1.5)).toBe(true);
    expect(hasAtMostTwoDecimalPlaces(0)).toBe(true);
    expect(hasAtMostTwoDecimalPlaces(1.005)).toBe(false);
    expect(hasAtMostTwoDecimalPlaces(10.995)).toBe(false);
  });
});
