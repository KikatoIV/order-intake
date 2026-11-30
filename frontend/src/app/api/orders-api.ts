import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, throwError } from 'rxjs';
import { environment } from '../../environments/environment';
import {
  CreateOrderRequest,
  CreateOrderResult,
  CreateOutcome,
  DecisionResult,
  InboxItem,
  Order,
  OrderComment,
} from '../models/order';
import { toApiError } from './api-error';

const CREATE_OUTCOMES: readonly CreateOutcome[] = [
  'created',
  'existing',
  'updated',
  'updateRequested',
];

/**
 * /api/orders and the write endpoints that hang off an order.
 * POST /orders returns an envelope only on success:
 *   201 created, 200 existing (Idempotent-Replay: true), 200 updated, 202 updateRequested.
 * Every 4xx is ProblemDetails. Writes send X-Staff-Id from the interceptor.
 * 202 Location points at GET /api/update-requests/{id}.
 */
@Injectable({ providedIn: 'root' })
export class OrdersApi {
  private readonly http = inject(HttpClient);
  private readonly ordersUrl = `${environment.apiRoot}/orders`;
  private readonly root = environment.apiRoot;

  list(): Observable<Order[]> {
    return this.http.get<Order[]>(this.ordersUrl).pipe(catchError(asApiError));
  }

  get(id: string): Observable<Order> {
    return this.http.get<Order>(this.orderUrl(id)).pipe(catchError(asApiError));
  }

  create(request: CreateOrderRequest): Observable<CreateOrderResult> {
    return this.http.post<unknown>(this.ordersUrl, request, { observe: 'response' }).pipe(
      map((response) => {
        const envelope = readCreateEnvelope(response.body);
        if (!envelope) {
          throw new HttpErrorResponse({
            status: response.status,
            statusText: 'Unexpected response',
            url: response.url ?? this.ordersUrl,
            error: {
              title: 'Unexpected response',
              detail: 'The server did not return an order envelope.',
            },
          });
        }
        return {
          ...envelope,
          replayed: isIdempotentReplay(response.headers.get('Idempotent-Replay')),
          location: response.headers.get('Location'),
        };
      }),
      catchError(asApiError),
    );
  }

  setStatus(id: string, status: string): Observable<Order> {
    return this.http
      .post<Order>(`${this.orderUrl(id)}/status`, { status })
      .pipe(catchError(asApiError));
  }

  inbox(): Observable<InboxItem[]> {
    return this.http.get<InboxItem[]>(`${this.root}/inbox`).pipe(catchError(asApiError));
  }

  decideUpdate(
    id: string,
    decision: 'accept' | 'reject',
    comment?: string,
  ): Observable<DecisionResult> {
    const body = comment ? { comment } : {};
    return this.http
      .post<DecisionResult>(
        `${this.root}/update-requests/${encodeURIComponent(id)}/${decision}`,
        body,
      )
      .pipe(catchError(asApiError));
  }

  listComments(id: string): Observable<OrderComment[]> {
    return this.http
      .get<OrderComment[]>(`${this.orderUrl(id)}/comments`)
      .pipe(catchError(asApiError));
  }

  addComment(id: string, body: string): Observable<OrderComment> {
    return this.http
      .post<OrderComment>(`${this.orderUrl(id)}/comments`, { body })
      .pipe(catchError(asApiError));
  }

  private orderUrl(id: string): string {
    return `${this.ordersUrl}/${encodeURIComponent(id)}`;
  }
}

export function isIdempotentReplay(header: string | null): boolean {
  return header !== null && header.trim().toLowerCase() === 'true';
}

export function readCreateEnvelope(
  body: unknown,
): { outcome: CreateOutcome; message: string; order: Order } | null {
  if (!isRecord(body)) {
    return null;
  }
  const outcome = body['outcome'];
  if (typeof outcome !== 'string' || !isCreateOutcome(outcome)) {
    return null;
  }
  const order = body['order'];
  if (!isRecord(order) || typeof order['id'] !== 'string') {
    return null;
  }
  const message = typeof body['message'] === 'string' ? body['message'] : '';
  return { outcome, message, order: order as unknown as Order };
}

function isCreateOutcome(value: string): value is CreateOutcome {
  return (CREATE_OUTCOMES as readonly string[]).includes(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asApiError(error: unknown): Observable<never> {
  return throwError(() => toApiError(error));
}
