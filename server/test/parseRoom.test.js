import { describe, expect, it } from 'vitest';
import { parseRoom } from '../lib/parseRoom.js';

describe('parseRoom', () => {
  it.each([
    ['JKB 3106', 'JKB', '3106'],
    ['jkb3106', 'JKB', '3106'],         // spec §13: lowercase, no space
    ['MARB 130', 'MARB', '130'],
    ['  tmcb - 1170 ', 'TMCB', '1170'],  // dash and stray spaces
    ['JKB-3106', 'JKB', '3106'],
    ['jkb 1001a', 'JKB', '1001A'],       // room numbers are stored in uppercase (change 6)
    ['JKB 3119E', 'JKB', '3119E'],
    ['ASB B192', 'ASB', 'B192'],         // a letter before the number
  ])('reads %j as %s %s', (input, building, roomNumber) => {
    expect(parseRoom(input)).toEqual({ building, roomNumber });
  });

  it.each([
    '', 'JKB', '3106', 'J 3106', 'JKBABC 3106', 'JKB 31066', 'JKB 3106 3108', 'JKB 31-06', 'JKB AB12',
    'JKB 3106' + ' '.repeat(40),  // too long, though it would match
    undefined, null, ['JKB 3106'], 3106,
  ])('rejects %j', (input) => {
    expect(parseRoom(input)).toBeNull();
  });
});
