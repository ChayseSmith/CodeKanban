// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { revealInBoard } from '../kanban/revealInBoard';
const rect = (top: number, bottom: number, left = 0, right = 200) =>
  ({
    top,
    bottom,
    left,
    right,
    height: bottom - top,
    width: right - left,
    x: left,
    y: top,
    toJSON: () => ({}),
  }) as DOMRect;
const setup = (targetRect: DOMRect) => {
  const container = document.createElement('div');
  const target = document.createElement('div');
  vi.spyOn(container, 'getBoundingClientRect').mockReturnValue(rect(0, 200));
  vi.spyOn(target, 'getBoundingClientRect').mockReturnValue(targetRect);
  return { container, target };
};
afterEach(() => vi.restoreAllMocks());
describe('Board target reveal', () => {
  it('scrolls only enough to reveal an item below the viewport', () => {
    const { container, target } = setup(rect(400, 460));
    revealInBoard(container, target);
    expect(container.scrollTop).toBe(260);
  });
  it('reveals items above the viewport', () => {
    const { container, target } = setup(rect(-60, -20));
    container.scrollTop = 300;
    revealInBoard(container, target);
    expect(container.scrollTop).toBe(240);
  });
  it('keeps visible and oversized viewport-spanning items in place', () => {
    for (const bounds of [rect(20, 100), rect(-40, 300)]) {
      const { container, target } = setup(bounds);
      container.scrollTop = 150;
      revealInBoard(container, target);
      expect(container.scrollTop).toBe(150);
    }
  });
  it('aligns an oversized offscreen item to its start', () => {
    const { container, target } = setup(rect(400, 800));
    revealInBoard(container, target);
    expect(container.scrollTop).toBe(400);
  });
  it('does nothing when the view has no visible viewport', () => {
    const { container, target } = setup(rect(400, 460));
    vi.mocked(container.getBoundingClientRect).mockReturnValue(rect(0, 0));
    revealInBoard(container, target);
    expect(container.scrollTop).toBe(0);
  });
});
