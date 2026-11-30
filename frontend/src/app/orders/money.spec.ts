import { previewTotals } from './money';

describe('order total preview', () => {
  it('the line and subtotal preview rounds half away from zero to 2 decimal places', () => {
    const preview = previewTotals([{ quantity: 3, unitPrice: 0.335 }]);

    expect(preview.lineTotals).toEqual([1.01]);
    expect(preview.subtotal).toBe(1.01);
    expect(preview.total).toBe(1.01);
  });
});
