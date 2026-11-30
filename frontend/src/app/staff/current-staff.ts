import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable, catchError, throwError } from 'rxjs';
import { environment } from '../../environments/environment';
import { toApiError } from '../api/api-error';
import { Staff } from '../models/order';

const STORAGE_KEY = 'order-intake.staff-id';
const ONBOARDED_KEY = 'order-intake.staff-onboarded';

@Injectable({ providedIn: 'root' })
export class CurrentStaff {
  private readonly http = inject(HttpClient);

  readonly staff = signal<Staff[]>([]);
  readonly staffId = signal<string | null>(readStoredStaffId());
  readonly staffOnboarded = signal(readStaffOnboarded());
  readonly loaded = signal(false);
  readonly loadError = signal<string | null>(null);
  readonly selected = computed(
    () => this.staff().find((person) => person.id === this.staffId()) ?? null,
  );

  load(): Observable<Staff[]> {
    return this.http
      .get<Staff[]>(`${environment.apiRoot}/staff`)
      .pipe(catchError((error: unknown) => throwError(() => toApiError(error))));
  }

  applyDirectory(staff: Staff[]): void {
    this.staff.set(staff);
    this.loadError.set(null);
    const id = this.staffId();
    if (id && !staff.some((person) => person.id === id)) {
      this.select(null);
    }
    this.loaded.set(true);
  }

  fail(message: string): void {
    this.loadError.set(message);
    this.select(null);
    this.loaded.set(true);
  }

  select(id: string | null): void {
    this.staffId.set(id);
    try {
      if (id) {
        localStorage.setItem(STORAGE_KEY, id);
        this.staffOnboarded.set(true);
        localStorage.setItem(ONBOARDED_KEY, '1');
      } else {
        localStorage.removeItem(STORAGE_KEY);
      }
    } catch {
      // The header still uses the in-memory signal for this tab.
    }
  }
}

function readStaffOnboarded(): boolean {
  try {
    if (localStorage.getItem(STORAGE_KEY)) {
      return true;
    }
    return localStorage.getItem(ONBOARDED_KEY) === '1';
  } catch {
    return false;
  }
}

function readStoredStaffId(): string | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value && value.trim() ? value : null;
  } catch {
    return null;
  }
}
