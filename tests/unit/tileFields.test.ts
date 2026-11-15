import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import nl from '../../src/i18n/nl.json';
import fr from '../../src/i18n/fr.json';
import { getTileFields, parseTileFields, setTileFields, subscribe } from '../../src/lib/tileFields';

// T-037 / R-036 crit. 3: the extras on the tiles are a choice kept on the device, default none.
// Module state is shared between test files (vitest isolate:false), so each test ends on "none".

const KEY = 'smaakmaker.tileFields';

function fakeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

beforeEach(() => {
  vi.stubGlobal('localStorage', fakeStorage());
});

afterEach(() => {
  setTileFields([]);
  vi.unstubAllGlobals();
});

describe('crit. 3: parseTileFields, default none', () => {
  it('missing storage gives none', () => {
    expect(parseTileFields(null)).toEqual([]);
  });

  it.each(['', 'rating', '{', '{"a":1}', '"rating"', '42', 'null', 'undefined'])('invalid or unreadable value %j gives none', (bad) => {
    expect(parseTileFields(bad)).toEqual([]);
  });

  it('a valid list is kept', () => {
    expect(parseTileFields('["rating","author"]')).toEqual(['rating', 'author']);
    expect(parseTileFields('["rating","total","author","favorite"]')).toHaveLength(4);
  });

  it('unknown values and wrong types are dropped, the valid ones stay', () => {
    expect(parseTileFields('["rating","tags",3,null,"favorite"]')).toEqual(['rating', 'favorite']);
    expect(parseTileFields('["Rating"]')).toEqual([]);
  });

  it('duplicates are dropped', () => {
    expect(parseTileFields('["author","author","rating","author"]')).toEqual(['author', 'rating']);
  });
});

describe('crit. 3: the choice lives on the device', () => {
  it('defaults to none without a saved value', () => {
    expect(getTileFields()).toEqual([]);
  });

  it('setTileFields writes the key as a JSON array and notifies subscribers', () => {
    const storage = fakeStorage();
    vi.stubGlobal('localStorage', storage);
    const listener = vi.fn();
    const off = subscribe(listener);
    setTileFields(['author', 'favorite']);
    expect(JSON.parse(storage.data.get(KEY) as string)).toEqual(['author', 'favorite']);
    expect(getTileFields()).toEqual(['author', 'favorite']);
    expect(listener).toHaveBeenCalled();
    off();
    listener.mockClear();
    setTileFields([]);
    expect(listener).not.toHaveBeenCalled();
  });

  it('still switches when storage throws', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
    });
    expect(() => setTileFields(['rating'])).not.toThrow();
    expect(getTileFields()).toEqual(['rating']);
  });
});

describe('crit. 10: new texts in nl.json and fr.json', () => {
  const keys = ['tiles.legend', 'tiles.rating', 'tiles.total', 'tiles.author', 'tiles.favorite', 'tiles.ratingValue'];

  it.each(keys)('%s exists, not empty, in both languages', (key) => {
    expect((nl as Record<string, string>)[key]?.trim()).toBeTruthy();
    expect((fr as Record<string, string>)[key]?.trim()).toBeTruthy();
  });

  it('the rating text keeps the {avg} placeholder in both', () => {
    expect((nl as Record<string, string>)['tiles.ratingValue']).toContain('{avg}');
    expect((fr as Record<string, string>)['tiles.ratingValue']).toContain('{avg}');
  });
});
