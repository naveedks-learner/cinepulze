import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

describe('smoke', () => {
  it('runs inside the Workers runtime with bindings', () => {
    expect(navigator.userAgent).toBe('Cloudflare-Workers');
    expect(env.DB).toBeDefined();
    expect(env.MEDIA).toBeDefined();
  });
});
