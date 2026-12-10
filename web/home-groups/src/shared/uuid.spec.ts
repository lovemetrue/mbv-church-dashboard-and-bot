import { expect, test, vi } from 'vitest';
import { requestId } from './uuid';
test('ключ запроса работает на HTTP без randomUUID и соответствует UUID v4', () => {
  const getRandomValues = crypto.getRandomValues.bind(crypto);
  vi.stubGlobal('crypto', { getRandomValues });
  try {
    const first = requestId();
    expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(requestId()).not.toBe(first);
  } finally { vi.unstubAllGlobals(); }
});
