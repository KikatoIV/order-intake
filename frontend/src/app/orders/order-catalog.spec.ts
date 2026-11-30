import { DEMO_CUSTOMERS, DEMO_LINES } from './demo-catalogue';
import {
  customerSuggestionCatalog,
  findCustomerByEmail,
  findOrderByCustomerAndRef,
  lineSuggestionCatalog,
} from './order-catalog';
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

  it('customerSuggestionCatalog includes demo customers when there are no orders', () => {
    const merged = customerSuggestionCatalog([]);
    expect(merged.map((c) => c.id)).toEqual(expect.arrayContaining(DEMO_CUSTOMERS.map((c) => c.id)));
    expect(merged).toHaveLength(DEMO_CUSTOMERS.length);
  });

  it('lineSuggestionCatalog dedupes demo and order lines by sku, keeping the order snapshot', () => {
    const orders = [
      order({
        externalRef: 'PO-1',
        customer: { id: 'c1', name: 'A', email: 'a@example.com' },
        lines: [
          {
            sku: 'SH-40-GRN',
            name: 'Order-specific green shirt label',
            quantity: 1,
            unitPrice: 99,
            lineTotal: 99,
          },
        ],
      }),
    ];
    const merged = lineSuggestionCatalog(orders);
    const green = merged.find((line) => line.sku.toUpperCase() === 'SH-40-GRN');
    expect(green?.name).toBe('Order-specific green shirt label');
    expect(green?.unitPrice).toBe(99);
    expect(merged.length).toBe(DEMO_LINES.length);
  });
});