import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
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

  it('the staff interceptor adds X-Staff-Id on POST and leaves it off GET', () => {
    const http = TestBed.inject(HttpClient);
    const backend = TestBed.inject(HttpTestingController);

    http.get('/api/orders').subscribe();
    const get = backend.expectOne('/api/orders');
    expect(get.request.method).toBe('GET');
    expect(get.request.headers.has('X-Staff-Id')).toBe(false);
    get.flush([]);

    http.post('/api/orders', {}).subscribe();
    const post = backend.expectOne('/api/orders');
    expect(post.request.method).toBe('POST');
    expect(post.request.headers.get('X-Staff-Id')).toBe('s1');
    post.flush({});
  });
});
