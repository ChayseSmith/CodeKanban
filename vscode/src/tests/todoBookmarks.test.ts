import { expect, it } from 'vitest';
import { findTodoBookmarks } from '../todoBookmarks';

it('extracts TODO titles and exact locations from the active file', () => {
  expect(findTodoBookmarks('// TODO: Fix this\r\n  /* todo update docs */\n// TODO\n// TODOs are different')).toEqual([
    { line: 0, character: 3, title: 'Fix this' },
    { line: 1, character: 5, title: 'update docs' },
  ]);
});
