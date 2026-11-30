import { readCreateEnvelope } from './orders-api';

const order = { id: 'order-1' };

describe('create order envelope', () => {
  it('reads outcome created for a new order', () => {
    const parsed = readCreateEnvelope({ outcome: 'created', message: 'Created.', order });

    expect(parsed?.outcome).toBe('created');
    expect(parsed?.order.id).toBe('order-1');
  });

  it('reads outcome existing when an identical resubmit changes nothing', () => {
    const parsed = readCreateEnvelope({
      outcome: 'existing',
      message: 'Order PO-1 already exists – no changes.',
      order,
    });

    expect(parsed?.outcome).toBe('existing');
    expect(parsed?.message).toContain('already exists');
  });

  it('reads outcome updated when the owner resubmits and the changes are applied', () => {
    const parsed = readCreateEnvelope({ outcome: 'updated', message: 'Applied.', order });

    expect(parsed?.outcome).toBe('updated');
  });

  it('reads outcome updateRequested when a non-owner submits changes for review', () => {
    const parsed = readCreateEnvelope({
      outcome: 'updateRequested',
      message: 'Order PO-1 already exists; your changes were sent to Ada for review.',
      order,
      updateRequest: { id: 'req-1' },
    });

    expect(parsed?.outcome).toBe('updateRequested');
    expect(parsed?.message).toContain('for review');
  });

  it('rejects a ProblemDetails body because errors are not success envelopes', () => {
    expect(
      readCreateEnvelope({
        title: 'Conflict',
        status: 409,
        detail: "order is Confirmed; changes can't be requested.",
      }),
    ).toBeNull();
  });
});
