import { describe, expect, test } from 'vitest';
import { plannedFor, provoNow, tripFields } from './trip.js';

describe('provoNow', () => {
  test('gives the day and time in Provo, not UTC', () => {
    // 16:41 UTC on Monday 7 December is 9:41 in Provo (UTC−7 in winter).
    expect(provoNow(new Date('2026-12-07T16:41:00Z'))).toEqual({ day_of_week: 1, time: '09:41' });
  });

  test('moves to the day before when UTC has passed midnight but Provo hasn\'t', () => {
    // 03:30 UTC on Wednesday 1 July is 21:30 on Tuesday in Provo (UTC−6 in summer).
    expect(provoNow(new Date('2026-07-01T03:30:00Z'))).toEqual({ day_of_week: 2, time: '21:30' });
  });
});

describe('tripFields', () => {
  test('leaves both out for now', () => {
    expect(tripFields(null)).toEqual({});
  });

  test('sends the day and time once picked', () => {
    expect(tripFields({ day_of_week: 3, time: '14:05' })).toEqual({ day_of_week: 3, time: '14:05' });
  });

  test('sends just the day when the time box is empty', () => {
    expect(tripFields({ day_of_week: 3, time: '' })).toEqual({ day_of_week: 3 });
  });
});

describe('plannedFor', () => {
  test('reads like a sentence, on a 12-hour clock', () => {
    expect(plannedFor({ day_of_week: 1, time: '09:41', avoid_stairs: false })).toBe('Monday at 9:41 AM');
    expect(plannedFor({ day_of_week: 0, time: '17:05', avoid_stairs: false })).toBe('Sunday at 5:05 PM');
  });

  test('gets midnight and noon right', () => {
    expect(plannedFor({ day_of_week: 2, time: '00:00', avoid_stairs: false })).toBe('Tuesday at 12:00 AM');
    expect(plannedFor({ day_of_week: 2, time: '12:30', avoid_stairs: false })).toBe('Tuesday at 12:30 PM');
  });

  test('says when stairs were avoided', () => {
    expect(plannedFor({ day_of_week: 1, time: '10:00', avoid_stairs: true })).toBe('Monday at 10:00 AM, avoiding stairs');
  });
});
