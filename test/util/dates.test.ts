import { describe, expect, it } from 'vitest';
import { formatLisbon, timeLeft, toLisbonIso } from '../../src/util/dates.js';

const utc = (iso: string) => new Date(iso);

describe('Lisbon date formatting', () => {
  it('uses +00:00 in winter', () => {
    expect(toLisbonIso(utc('2026-11-24T23:59:00Z'))).toBe('2026-11-24T23:59:00+00:00');
  });

  it('uses +01:00 in summer (WEST)', () => {
    expect(toLisbonIso(utc('2026-07-01T22:59:00Z'))).toBe('2026-07-01T23:59:00+01:00');
  });

  it('formats a readable Portuguese date', () => {
    expect(formatLisbon(utc('2026-11-24T23:59:00Z'))).toBe('ter, 24/11/2026 às 23:59');
    expect(formatLisbon(utc('2026-07-01T22:59:00Z'))).toBe('qua, 01/07/2026 às 23:59');
  });
});

describe('timeLeft', () => {
  const now = utc('2026-11-17T10:00:00Z'); // Tuesday, 10:00 in Lisbon

  it('minutes when under an hour', () => {
    expect(timeLeft(utc('2026-11-17T10:25:00Z'), now)).toBe('em 25 minutos');
    expect(timeLeft(utc('2026-11-17T10:00:20Z'), now)).toBe('em 1 minuto');
  });

  it('"hoje às" later the same Lisbon day', () => {
    expect(timeLeft(utc('2026-11-17T18:00:00Z'), now)).toBe('hoje às 18:00');
  });

  it('"amanhã às" on the next Lisbon day', () => {
    expect(timeLeft(utc('2026-11-18T23:59:00Z'), now)).toBe('amanhã às 23:59');
  });

  it('"em N dias" further ahead, counted in calendar days', () => {
    expect(timeLeft(utc('2026-11-20T23:59:00Z'), now)).toBe('em 3 dias');
    // 23:59 tomorrow is still "amanhã" even if >24h away
    const lateNow = utc('2026-11-17T00:30:00Z');
    expect(timeLeft(utc('2026-11-18T23:59:00Z'), lateNow)).toBe('amanhã às 23:59');
  });

  it('uses the Lisbon calendar across the DST change', () => {
    // DST ends Sunday 2026-10-25. 13:00 Saturday → 23:59 Monday (Lisbon) = 2 days.
    expect(timeLeft(utc('2026-10-26T23:59:00Z'), utc('2026-10-24T12:00:00Z'))).toBe('em 2 dias');
    // Summer: 23:15Z is the same UTC day but already 00:15 of the next day in Lisbon.
    expect(timeLeft(utc('2026-07-01T23:15:00Z'), utc('2026-07-01T20:00:00Z'))).toBe(
      'amanhã às 00:15',
    );
  });

  it('"já passou" for past dates', () => {
    expect(timeLeft(utc('2026-11-17T09:00:00Z'), now)).toBe('já passou');
  });
});
