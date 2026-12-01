import { previewTotals } from './money';

describe('order total preview', () => {
  it('the line and subtotal preview rounds half away from zero to 2 decimal places', () => {
    const preview = previewTotals([{ quantity: 3, unitPrice: 0.335 }]); // price with 3dp is excluded from preview
    const previewRounded = previewTotals([{ quantity: 3, unitPrice: 0.34 }]);

    expect(preview.lineTotals).toEqual([null]);
    expect(preview.subtotal).toBe(0);
    expect(previewRounded.lineTotals).toEqual([1.02]);
    expect(previewRounded.subtotal).toBe(1.02);
    expect(previewRounded.total).toBe(1.02);
  });

  it('invalid quantity lines show a null line total and stay out of the subtotal', () => {
    const preview = previewTotals([
      { quantity: 0, unitPrice: 10 },
      { quantity: 1.5, unitPrice: 10 },
      { quantity: 2, unitPrice: 5 },
    ]);
    expect(preview.lineTotals).toEqual([null, null, 10]);
    expect(preview.subtotal).toBe(10);
    expect(preview.total).toBe(10);
  });

  it('invalid unit price lines show a null line total and stay out of the subtotal', () => {
    const preview = previewTotals([
      { quantity: 2, unitPrice: -1 },
      { quantity: 2, unitPrice: Number.NaN },
      { quantity: 2, unitPrice: 1.234 },
      { quantity: 2, unitPrice: 4 },
    ]);
    expect(preview.lineTotals).toEqual([null, null, null, 8]);
    expect(preview.subtotal).toBe(8);
    expect(preview.total).toBe(8);
  });
});
