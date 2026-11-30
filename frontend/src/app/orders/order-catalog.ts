import { Order } from '../models/order';

export interface CatalogCustomer {
  id: string;
  name: string;
  email: string;
}

export interface CatalogLine {
  sku: string;
  name: string;
  unitPrice: number;
}

export function distinctCustomers(orders: readonly Order[]): CatalogCustomer[] {
  const map = new Map<string, CatalogCustomer>();
  for (const order of orders) {
    const key = order.customer.id.trim();
    if (!key) {
      continue;
    }
    if (!map.has(key)) {
      map.set(key, {
        id: order.customer.id,
        name: order.customer.name,
        email: order.customer.email,
      });
    }
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function distinctLines(orders: readonly Order[]): CatalogLine[] {
  const map = new Map<string, CatalogLine>();
  for (const order of orders) {
    for (const line of order.lines) {
      const skuKey = line.sku.trim().toUpperCase();
      if (!skuKey) {
        continue;
      }
      if (!map.has(skuKey)) {
        map.set(skuKey, {
          sku: line.sku,
          name: line.name,
          unitPrice: line.unitPrice,
        });
      }
    }
  }
  return [...map.values()].sort((a, b) => a.sku.localeCompare(b.sku));
}

export function findOrderByCustomerAndRef(
  orders: readonly Order[],
  customerId: string,
  externalRef: string,
): Order | undefined {
  const cid = customerId.trim();
  const ref = externalRef.trim();
  if (!cid || !ref) {
    return undefined;
  }
  return orders.find(
    (order) => order.customer.id.trim() === cid && order.externalRef === ref,
  );
}

export function findCustomerByEmail(
  customers: readonly CatalogCustomer[],
  email: string,
): CatalogCustomer | undefined {
  const target = email.trim().toLowerCase();
  if (!target) {
    return undefined;
  }
  return customers.find((c) => c.email.trim().toLowerCase() === target);
}