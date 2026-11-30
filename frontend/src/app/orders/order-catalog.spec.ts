import { DEMO_CUSTOMERS, DEMO_LINES } from './demo-catalogue';
import {
  customerSuggestionCatalog,
  findCustomerByEmail,
  findOrderByCustomerAndRef,
  lineSuggestionCatalog,
  mergeCustomers,
  mergeLines,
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

  it('D1 order customer snapshots win over the demo catalogue on the same id', () => {
    const demo = [{ id: 'CUST-NW-001', name: 'Demo name', email: 'demo@example.com' }];
    const fromOrders = [{ id: 'CUST-NW-001', name: 'From order', email: 'orders@northwind-traders.example' }];
    const merged = mergeCustomers(demo, fromOrders);
    expect(merged).toHaveLength(1);
    expect(merged[0].name).toBe('From order');
  });

  it('D4 customer merge dedupes by id', () => {
    const merged = mergeCustomers(
      [
        { id: 'CUST-A', name: 'A', email: 'a@example.com' },
        { id: 'CUST-B', name: 'B', email: 'b@example.com' },
      ],
      [
        { id: 'CUST-B', name: 'B order', email: 'b2@example.com' },
        { id: 'CUST-C', name: 'C', email: 'c@example.com' },
      ],
    );
    expect(merged.map((c) => c.id).sort()).toEqual(['CUST-A', 'CUST-B', 'CUST-C']);
  });

  it('D7 customers only seen on orders stay in the merged catalogue', () => {
    const merged = customerSuggestionCatalog([
      order({
        externalRef: 'PO-X',
        customer: { id: 'ONLY-ORDERS', name: 'Orders only', email: 'only@example.com' },
      }),
    ]);
    expect(merged.some((c) => c.id === 'ONLY-ORDERS')).toBe(true);
    expect(merged.length).toBe(DEMO_CUSTOMERS.length + 1);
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

  it('D4 line merge dedupes by sku case-insensitively', () => {
    const merged = mergeLines(
      [{ sku: 'widget', name: 'Demo', unitPrice: 1 }],
      [{ sku: 'WIDGET', name: 'Order', unitPrice: 2 }],
    );
    expect(merged).toHaveLength(1);
    expect(merged[0].unitPrice).toBe(2);
  });
});