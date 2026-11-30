import { findCustomerByEmail, findOrderByCustomerAndRef } from './order-catalog';
import { Order } from '../models/order';

function order(partial: Partial<Order> & Pick<Order, 'externalRef' | 'customer'>): Order {
  return {
    id: 'o1',
    notes: null,
    currency: 'GBP',
    lines: [],
    subtotal: 0,
    total: 0,
    status: 'Pending',
    allowedTransitions: [],
    createdAt: '',
    updatedAt: '',
    createdBy: { id: 's1', name: 'Ada' },
    pendingUpdateRequestCount: 0,
    ...partial,
  };
}

describe('order catalog helpers', () => {
  const orders = [
    order({
      externalRef: 'PO-9',
      customer: { id: 'c9', name: 'Nine', email: 'nine@example.com' },
    }),
  ];

  it('findOrderByCustomerAndRef matches trimmed customer id and exact ref', () => {
    expect(findOrderByCustomerAndRef(orders, 'c9', 'PO-9')?.id).toBe('o1');
    expect(findOrderByCustomerAndRef(orders, 'c9', 'PO-X')).toBeUndefined();
  });

  it('findCustomerByEmail is case-insensitive', () => {
    const customers = [{ id: 'c9', name: 'Nine', email: 'nine@example.com' }];
    expect(findCustomerByEmail(customers, 'NINE@example.com')?.id).toBe('c9');
  });
});