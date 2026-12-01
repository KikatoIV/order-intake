import { debounceMs } from './debounce';

describe('debounceMs', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('waits before calling and collapses rapid invocations', () => {
    const spy = vi.fn();
    const debounced = debounceMs(spy, 250);
    debounced();
    debounced();
    expect(spy).not.toHaveBeenCalled();
    vi.advanceTimersByTime(249);
    expect(spy).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('cancel prevents a pending call', () => {
    const spy = vi.fn();
    const debounced = debounceMs(spy, 100);
    debounced();
    debounced.cancel();
    vi.advanceTimersByTime(200);
    expect(spy).not.toHaveBeenCalled();
  });
});