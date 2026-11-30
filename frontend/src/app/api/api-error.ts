import { HttpErrorResponse } from '@angular/common/http';
import { AbstractControl } from '@angular/forms';

export interface ApiError {
  status: number;
  title: string;
  detail: string;
  existingOrderId?: string;
  fieldErrors: Record<string, string>;
  retryAfterSeconds?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readString(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
}

export function normalizeErrorKey(key: string): string {
  return key
    .replace(/\[(\d+)\]/g, '.$1')
    .split('.')
    .filter((part) => part.length > 0)
    .map((part) => part.charAt(0).toLowerCase() + part.slice(1))
    .join('.');
}

export function mapFieldErrors(errors: unknown): Record<string, string> {
  if (!isRecord(errors)) {
    return {};
  }
  const mapped: Record<string, string> = {};
  for (const [key, value] of Object.entries(errors)) {
    const messages = Array.isArray(value)
      ? value.filter((item): item is string => typeof item === 'string' && item.trim() !== '')
      : typeof value === 'string' && value.trim() !== ''
        ? [value]
        : [];
    if (messages.length === 0) {
      continue;
    }
    const path = normalizeErrorKey(key);
    const text = messages.join(' ');
    mapped[path] = mapped[path] ? `${mapped[path]} ${text}` : text;
  }
  return mapped;
}

export function parseRetryAfter(value: string | null, now = Date.now()): number | undefined {
  if (!value) {
    return undefined;
  }
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) {
    return Number(trimmed);
  }
  const timestamp = Date.parse(trimmed);
  if (Number.isNaN(timestamp)) {
    return undefined;
  }
  return Math.max(0, Math.ceil((timestamp - now) / 1000));
}

export function rateLimitMessage(retryAfterSeconds: number | undefined): string {
  if (retryAfterSeconds === undefined) {
    return 'Too many requests. Try again shortly.';
  }
  const seconds = Math.max(0, Math.ceil(retryAfterSeconds));
  return `Too many requests, try again in ${seconds} seconds.`;
}

export function errorMessage(error: ApiError): string {
  if (error.status === 429) {
    return rateLimitMessage(error.retryAfterSeconds);
  }
  if (error.status === 400) {
    return 'Some fields need attention.';
  }
  return error.detail || error.title;
}

export function readableFieldName(path: string): string {
  const words: string[] = [];
  for (const part of path.split('.').filter((segment) => segment.length > 0)) {
    if (/^\d+$/.test(part)) {
      words.push(String(Number(part) + 1));
      continue;
    }
    if (part === 'lines') {
      words.push('line');
      continue;
    }
    words.push(
      part
        .replace(/([a-z\d])([A-Z])/g, '$1 $2')
        .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
        .toLowerCase(),
    );
  }
  const text = words.join(' ');
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : path;
}

function fallbackTitle(status: number): string {
  switch (status) {
    case 0:
      return 'Cannot reach the server';
    case 400:
      return 'Check the form';
    case 403:
      return 'Forbidden';
    case 404:
      return 'Not found';
    case 409:
      return 'Conflict';
    case 429:
      return 'Too many requests';
    default:
      return 'Request failed';
  }
}

function fallbackDetail(status: number): string {
  switch (status) {
    case 0:
      return 'The orders API is not reachable. Check that it is running on port 5000.';
    case 400:
      return 'Some fields need attention.';
    case 403:
      return "You don't have permission to do that.";
    case 404:
      return 'Order not found.';
    case 409:
      return "Those changes can't be requested.";
    case 429:
      return rateLimitMessage(undefined);
    default:
      return 'The request could not be completed.';
  }
}

function readExistingOrderId(body: Record<string, unknown>): string | undefined {
  const direct = readString(body['existingOrderId']) ?? readString(body['ExistingOrderId']);
  if (direct) {
    return direct;
  }
  const extensions = body['extensions'];
  if (!isRecord(extensions)) {
    return undefined;
  }
  return readString(extensions['existingOrderId']) ?? readString(extensions['ExistingOrderId']);
}

export function toApiError(error: unknown): ApiError {
  if (!(error instanceof HttpErrorResponse)) {
    return {
      status: 0,
      title: fallbackTitle(0),
      detail: fallbackDetail(0),
      fieldErrors: {},
    };
  }

  const body = isRecord(error.error) ? error.error : {};
  const status = error.status;
  const title = readString(body['title']) ?? fallbackTitle(status);
  const detail = readString(body['detail']) ?? fallbackDetail(status);
  const existingOrderId = status === 409 ? readExistingOrderId(body) : undefined;
  const fieldErrors = status === 400 ? mapFieldErrors(body['errors']) : {};
  const retryAfterSeconds =
    status === 429 ? parseRetryAfter(error.headers.get('Retry-After')) : undefined;

  return {
    status,
    title,
    detail,
    ...(existingOrderId ? { existingOrderId } : {}),
    fieldErrors,
    ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
  };
}

const UNMATCHED_FIELD_MESSAGE = 'This does not match a control.';

export function applyFieldErrors(
  form: AbstractControl,
  fieldErrors: Record<string, string>,
): string[] {
  const unmatched: string[] = [];
  for (const [path, message] of Object.entries(fieldErrors)) {
    const control = form.get(path);
    if (!control) {
      unmatched.push(unmatchedFieldLabel(path, message));
      continue;
    }
    control.setErrors({ ...(control.errors ?? {}), server: message });
    control.markAsTouched();
  }
  return unmatched;
}

function unmatchedFieldLabel(path: string, message: string): string {
  const name = readableFieldName(path);
  const text = message.trim();
  if (!text || text === UNMATCHED_FIELD_MESSAGE) {
    return name;
  }
  return `${name}: ${text}`;
}
