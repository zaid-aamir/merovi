import '@testing-library/jest-dom/vitest';
import { act, cleanup, configure } from '@testing-library/preact';
import { afterEach, beforeEach, vi } from 'vitest';

// Reports load their engine on demand, which can take over the default 1 s when every test file runs at once.
configure({ asyncUtilTimeout: 5_000 });

// jsdom does not implement scrolling; the router calls it on navigation.
window.scrollTo = () => {};

// Unit tests never touch the network: any fetch a test does not stub itself fails like
// an offline browser would.
beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.reject(new TypeError('Network access is disabled in unit tests'))),
  );
});

afterEach(async () => {
  // Preact runs effect clean-ups (they clear timers and listeners) a moment after unmount. act() runs them
  // now, so none is left for after the last test, when the page is gone.
  await act(() => cleanup());
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
});
