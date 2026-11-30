export interface Customer {
  id: string;
  email: string;
  name: string;
}

export interface StaffRef {
  id: string;
  name: string;
}

export interface Staff extends StaffRef {
  email: string;
}

export interface OrderLineInput {
  sku: string;
  name: string;
  quantity: number;
  unitPrice: number;
}

export interface CreateOrderRequest {
  externalRef: string;
  customer: Customer;
  currency: string;
  notes?: string;
  changeComment?: string;
  lines: OrderLineInput[];
}

export interface OrderLine extends OrderLineInput {
  lineTotal: number;
}

export interface Order {
  id: string;
  externalRef: string;
  customer: Customer;
  currency: string;
  notes: string | null;
  lines: OrderLine[];
  subtotal: number;
  total: number;
  status: string;
  allowedTransitions: string[];
  createdAt: string;
  updatedAt: string;
  createdBy: StaffRef;
  pendingUpdateRequestCount: number;
}

export type CreateOutcome = 'created' | 'existing' | 'updated' | 'updateRequested';

export type UpdateRequestStatus =
  'Pending' | 'Accepted' | 'Rejected' | 'Superseded' | 'AutoApplied';

export interface PricedLine {
  sku: string;
  name: string;
  quantity: number;
  unitPrice: number;
  lineTotal?: number;
}

export interface OrderSnapshot {
  customer: Customer;
  currency: string;
  notes: string | null;
  lines: PricedLine[];
  subtotal?: number;
  total?: number;
}

/** @deprecated Use OrderSnapshot — kept as alias during inbox API rename. */
export type MoneySide = OrderSnapshot;

export interface UpdateRequest {
  id: string;
  orderId?: string;
  status: UpdateRequestStatus | string;
  comment?: string | null;
  decisionComment?: string | null;
  createdAt?: string;
  decidedAt?: string | null;
}

export interface CreateOrderResult {
  outcome: CreateOutcome;
  message: string;
  order: Order;
}

export interface InboxItem {
  id: string;
  orderId: string;
  externalRef: string;
  requester: StaffRef;
  comment: string | null;
  createdAt: string;
  current: OrderSnapshot;
  proposed: OrderSnapshot;
}

export interface DecisionResult {
  updateRequest: UpdateRequest;
  order: Order;
}

export interface OrderComment {
  id: string;
  author: StaffRef;
  body: string;
  createdAt: string;
}
