import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { CurrentStaff } from './current-staff';
import { staffIdInterceptor } from './staff-interceptor';

describe('staff header', () => {
  beforeEach(async () => {
    localStorage.clear();
    localStorage.setItem('order-intake.staff-id', 's1');
    await TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(withInterceptors([staffIdInterceptor])),
        provideHttpClientTesting(),
      ],
    }).compileComponents();
  });

  afterEach(() => {
    localStorage.clear();
    TestBed.inject(HttpTestingController).verify();
  });

  it('the staff interceptor sends X-Staff-Id on every request when a rep is selected', () => {
    const http = TestBed.inject(HttpClient);
    const backend = TestBed.inject(HttpTestingController);

    http.post('/api/orders', {}).subscribe();
    const post = backend.expectOne('/api/orders');
    expect(post.request.headers.get('X-Staff-Id')).toBe('s1');
    post.flush({});

    http.get('/api/inbox').subscribe();
    const inbox = backend.expectOne('/api/inbox');
    expect(inbox.request.headers.get('X-Staff-Id')).toBe('s1');
    inbox.flush([]);

    http.get('/api/orders').subscribe();
    const orders = backend.expectOne('/api/orders');
    expect(orders.request.headers.get('X-Staff-Id')).toBe('s1');
    orders.flush([]);

    TestBed.inject(CurrentStaff).select(null);

    http.post('/api/orders', {}).subscribe();
    const unsignedPost = backend.expectOne('/api/orders');
    expect(unsignedPost.request.headers.has('X-Staff-Id')).toBe(false);
    unsignedPost.flush({});

    http.get('/api/inbox').subscribe();
    const unsignedInbox = backend.expectOne('/api/inbox');
    expect(unsignedInbox.request.headers.has('X-Staff-Id')).toBe(false);
    unsignedInbox.flush([]);

    http.get('/api/orders').subscribe();
    const unsignedOrders = backend.expectOne('/api/orders');
    expect(unsignedOrders.request.headers.has('X-Staff-Id')).toBe(false);
    unsignedOrders.flush([]);
  });
});
