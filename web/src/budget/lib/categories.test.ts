import { describe, expect, it } from 'vitest';
import { addSavedCategory, isNewCategory, pickableCategories, removeSavedCategory } from './categories';
import { DEFAULT_CATEGORIES, EXTRA_CATEGORIES, type Entry } from './types';
import { categoryStyle } from '../format';

const e = (category: string, id = Math.random().toString()): Entry => ({ id, date: '2026-12-01', amount: 1, category, description: '', note: '' });

describe('pickableCategories', () => {
  it('offers defaults, extras and saved, once each', () => {
    const list = pickableCategories([], { savedCategories: ['Gym', 'rent'] });
    expect(list).toContain('Gym');
    expect(list.filter((c) => c.toLowerCase() === 'rent')).toEqual(['Rent']);
    expect(list).toHaveLength(new Set([...DEFAULT_CATEGORIES, ...EXTRA_CATEGORIES, 'Gym']).size);
  });
  it('puts the most used first, then everyday ones, then A to Z', () => {
    const list = pickableCategories([e('Travel'), e('Travel'), e('Water'), e('Cafe'), e('Cafe'), e('Cafe')], {});
    expect(list.slice(0, 3)).toEqual(['Cafe', 'Travel', 'Water']);
    expect(list.slice(3, 6)).toEqual(['Grocery', 'Food ordering', 'Transport']);
  });
  it('merges spellings ignoring case and keeps the first', () => {
    const list = pickableCategories([e('GROCERY'), e('my thing'), e('My Thing')], {});
    expect(list.filter((c) => c.toLowerCase() === 'grocery')).toEqual(['Grocery']);
    expect(list.filter((c) => c.toLowerCase() === 'my thing')).toEqual(['my thing']);
  });
});

describe('saved category list', () => {
  it('adds trimmed names once', () => {
    expect(addSavedCategory([], '  Gym ')).toEqual(['Gym']);
    expect(addSavedCategory(['Gym'], 'gym')).toEqual(['Gym']);
    expect(addSavedCategory(['Gym'], '   ')).toEqual(['Gym']);
    expect(addSavedCategory([], 'x'.repeat(101))).toEqual([]);
  });
  it('removes ignoring case', () => {
    expect(removeSavedCategory(['Gym', 'Spa'], 'GYM')).toEqual(['Spa']);
  });
  it('knows a new name', () => {
    expect(isNewCategory([], {}, 'Grocery')).toBe(false);
    expect(isNewCategory([], {}, 'gym')).toBe(true);
    expect(isNewCategory([], { savedCategories: ['Gym'] }, 'GYM')).toBe(false);
    expect(isNewCategory([], {}, '  ')).toBe(false);
  });
});

describe('extra category styles', () => {
  it('gives each extra an icon and keeps the fallback', () => {
    expect(categoryStyle('Personal care').icon).toBe('🧴');
    expect(categoryStyle('Travel').icon).toBe('✈️');
    expect(categoryStyle('Car').icon).toBe('🚗');
    expect(categoryStyle('Totally unknown').icon).toBe('🧩');
  });
});

describe('order for a new user', () => {
  it('puts everyday categories first when nothing is used yet', () => {
    expect(pickableCategories([], {}).slice(0, 4)).toEqual(['Grocery', 'Food ordering', 'Transport', '家用']);
  });
});
