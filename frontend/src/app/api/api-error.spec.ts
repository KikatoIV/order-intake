import { HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { errorMessage, toApiError } from './api-error';

describe('ProblemDetails errors', () => {
  it('a 429 tells the user how many seconds Retry-After says to wait', () => {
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
});
