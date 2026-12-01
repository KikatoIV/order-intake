import { CatalogCustomer, CatalogLine } from './order-catalog';

/** Static demo seed catalogue for local UI; production would use customer/product endpoints. */
export const DEMO_CUSTOMERS: readonly CatalogCustomer[] = [
  { id: 'CUST-NW-001', name: 'Northwind Traders', email: 'orders@northwind-traders.example' },
  { id: 'CUST-AC-002', name: 'Acme Components Ltd', email: 'purchasing@acme-components.example' },
  { id: 'CUST-GB-003', name: 'Greenfield Outfitters', email: 'buyers@greenfield-outfitters.example' },
  { id: 'CUST-HB-004', name: 'Harbor Bay Supplies', email: 'procurement@harbor-bay.example' },
  { id: 'CUST-RS-005', name: 'Ridgeline Sports Co', email: 'retail@ridgeline-sports.example' },
];

export const DEMO_LINES: readonly CatalogLine[] = [
  { sku: 'SH-40-GRN', name: 'Green shirt size 40', unitPrice: 24.5 },
  { sku: 'SH-42-BLU', name: 'Blue shirt size 42', unitPrice: 24.5 },
  { sku: 'TSH-M-BLK-COT-001', name: 'Black cotton tee M', unitPrice: 12.0 },
  { sku: 'TSH-L-WHT-COT-001', name: 'White cotton tee L', unitPrice: 12.0 },
  { sku: 'JKT-S-WTR-BLK', name: 'Black winter jacket S', unitPrice: 89.0 },
  { sku: 'PNT-32-SLK-NVY', name: 'Navy silk trousers 32', unitPrice: 64.0 },
  { sku: 'CAP-ADJ-GRN-OS', name: 'Green adjustable cap OS', unitPrice: 18.5 },
  { sku: 'SCF-PLD-RED-200', name: 'Red plaid scarf', unitPrice: 22.0 },
  { sku: 'BAG-CNV-KHK', name: 'Khaki canvas tote', unitPrice: 19.0 },
  { sku: 'SOC-COT-3PK-WHT', name: 'White cotton socks 3-pack', unitPrice: 9.5 },
];