import { describe, expect, it } from 'vitest';
import { readKept, RESUME_WITHIN_MS } from '@/workshop/resume';

describe('a presentation kept for a page that is thrown away', () => {
  const kept = JSON.stringify({ frame: 'a', at: 1000 });
  it('is used within two hours, and not after', () => {
    expect(readKept(kept, 1000 + RESUME_WITHIN_MS - 1)).toMatchObject({ frame: 'a' });
    expect(readKept(kept, 1000 + RESUME_WITHIN_MS)).toBeNull();
  });
  it('is nothing when missing or unreadable', () => {
    expect(readKept(null, 0)).toBeNull();
    expect(readKept('{', 0)).toBeNull();
    expect(readKept('{"at":0}', 0)).toBeNull();
  });
});
