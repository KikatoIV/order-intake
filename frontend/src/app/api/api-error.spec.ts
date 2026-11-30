import { HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { FormArray, FormControl, FormGroup } from '@angular/forms';
import { applyFieldErrors, errorMessage, parseRetryAfter, toApiError } from './api-error';
import { isIdempotentReplay } from './orders-api';

describe('ProblemDetails errors', () => {
  it('maps 400 ValidationProblemDetails field errors onto form control paths', () => {
    const error = toApiError(
      new HttpErrorResponse({
        status: 400,
        statusText: 'Bad Request',
        error: {
          title: 'One or more validation errors occurred.',
          status: 400,
          errors: {
            ExternalRef: ['The ExternalRef field is required.'],
            'customer.email': ['Enter a valid email.'],
            'Lines[0].Quantity': ['Quantity must be a positive integer.'],
            'Lines[1].UnitPrice': ['Unit price cannot be negative.'],
            'Mystery.Field': ['This does not match a control.'],
          },
        },
      }),
    );

    const form = new FormGroup({
      externalRef: new FormControl(''),
      customer: new FormGroup({
        email: new FormControl(''),
      }),
      lines: new FormArray([
        new FormGroup({ quantity: new FormControl(0) }),
        new FormGroup({ unitPrice: new FormControl(0) }),
      ]),
    });

    const unmatched = applyFieldErrors(form, error.fieldErrors);

    expect(form.get('externalRef')?.getError('server')).toBe('The ExternalRef field is required.');
    expect(form.get('customer.email')?.getError('server')).toBe('Enter a valid email.');
    expect(form.get('lines.0.quantity')?.getError('server')).toBe(
      'Quantity must be a positive integer.',
    );
    expect(form.get('lines.1.unitPrice')?.getError('server')).toBe(
      'Unit price cannot be negative.',
    );
    expect(unmatched).toEqual(['This does not match a control.']);
  });

  it('keeps the 409 problem detail when changes cannot be requested', () => {
    const error = toApiError(
      new HttpErrorResponse({
        status: 409,
        statusText: 'Conflict',
        error: {
          title: 'Conflict',
          status: 409,
          detail: "order is Confirmed; changes can't be requested.",
          existingOrderId: '11111111-1111-1111-1111-111111111111',
        },
      }),
    );

    expect(error.detail).toBe("order is Confirmed; changes can't be requested.");
    expect(error.existingOrderId).toBe('11111111-1111-1111-1111-111111111111');
    expect(error.fieldErrors).toEqual({});
    expect(errorMessage(error)).toBe("order is Confirmed; changes can't be requested.");
  });

  it('shows the 400 problem detail when the caller must select a sales rep', () => {
    const error = toApiError(
      new HttpErrorResponse({
        status: 400,
        statusText: 'Bad Request',
        error: { title: 'Bad Request', status: 400, detail: 'select a sales rep' },
      }),
    );

    expect(error.fieldErrors).toEqual({});
    expect(errorMessage(error)).toBe('select a sales rep');
  });

  it('shows the 403 problem detail when the caller is not the order owner', () => {
    const error = toApiError(
      new HttpErrorResponse({
        status: 403,
        statusText: 'Forbidden',
        error: {
          title: 'Forbidden',
          status: 403,
          detail: 'Only the order owner can decide this request.',
        },
      }),
    );

    expect(errorMessage(error)).toBe('Only the order owner can decide this request.');
  });

  it('reads Retry-After so a 429 can say how many seconds to wait', () => {
    const error = toApiError(
      new HttpErrorResponse({
        status: 429,
        statusText: 'Too Many Requests',
        headers: new HttpHeaders({ 'Retry-After': '12' }),
        error: { title: 'Too Many Requests', status: 429 },
      }),
    );

    expect(error.retryAfterSeconds).toBe(12);
    expect(errorMessage(error)).toBe('Too many requests, try again in 12 seconds.');
  });

  it('converts a Retry-After HTTP-date into seconds to wait', () => {
    const now = Date.parse('Wed, 21 Oct 2015 07:28:00 GMT');

    expect(parseRetryAfter('Wed, 21 Oct 2015 07:28:30 GMT', now)).toBe(30);
  });

  it('does not invent a wait time when a 429 has no Retry-After', () => {
    const error = toApiError(
      new HttpErrorResponse({
        status: 429,
        statusText: 'Too Many Requests',
        error: { title: 'Too Many Requests', status: 429, detail: 'Rate limit exceeded.' },
      }),
    );

    expect(error.retryAfterSeconds).toBeUndefined();
    expect(errorMessage(error)).toBe('Too many requests. Try again shortly.');
  });
});

describe('idempotent create', () => {
  it('treats Idempotent-Replay true as an order that already existed', () => {
    expect(isIdempotentReplay('true')).toBe(true);
    expect(isIdempotentReplay(' TRUE ')).toBe(true);
    expect(isIdempotentReplay('false')).toBe(false);
    expect(isIdempotentReplay(null)).toBe(false);
  });
});
