import { Order } from '../models/order';
import { DEMO_CUSTOMERS, DEMO_LINES } from './demo-catalogue';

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

export function mergeCustomers(
  demo: readonly CatalogCustomer[],
  fromOrders: readonly CatalogCustomer[],
): CatalogCustomer[] {
  const map = new Map<string, CatalogCustomer>();
  for (const customer of demo) {
    const key = customer.id.trim();
    if (key) {
      map.set(key, customer);
    }
  }
  for (const customer of fromOrders) {
    const key = customer.id.trim();
    if (key) {
      map.set(key, customer);
    }
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function mergeLines(demo: readonly CatalogLine[], fromOrders: readonly CatalogLine[]): CatalogLine[] {
  const map = new Map<string, CatalogLine>();
  for (const line of demo) {
    const key = line.sku.trim().toUpperCase();
    if (key) {
      map.set(key, line);
    }
  }
  for (const line of fromOrders) {
    const key = line.sku.trim().toUpperCase();
    if (key) {
      map.set(key, line);
    }
  }
  return [...map.values()].sort((a, b) => a.sku.localeCompare(b.sku));
}

export function customerSuggestionCatalog(orders: readonly Order[]): CatalogCustomer[] {
  return mergeCustomers(DEMO_CUSTOMERS, distinctCustomers(orders));
}

export function lineSuggestionCatalog(orders: readonly Order[]): CatalogLine[] {
  return mergeLines(DEMO_LINES, distinctLines(orders));
}