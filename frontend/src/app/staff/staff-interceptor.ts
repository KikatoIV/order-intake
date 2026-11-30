import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { CurrentStaff } from './current-staff';

export const staffIdInterceptor: HttpInterceptorFn = (req, next) => {
  const staffId = inject(CurrentStaff).staffId();
  if (!staffId || req.method !== 'POST') {
    return next(req);
  }
  return next(req.clone({ setHeaders: { 'X-Staff-Id': staffId } }));
};
