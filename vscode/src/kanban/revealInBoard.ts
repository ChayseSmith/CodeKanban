/** Reveal a target by scrolling only the Board webview's own scroll container. */
export function revealInBoard(container: HTMLElement, target: HTMLElement): void {
  const bounds = container.getBoundingClientRect();
  const item = target.getBoundingClientRect();
  const top = Math.max(bounds.top + container.clientTop, 0);
  const bottom = Math.min(bounds.bottom, window.innerHeight);
  const left = Math.max(bounds.left + container.clientLeft, 0);
  const right = Math.min(bounds.right, window.innerWidth);
  if (bottom <= top || right <= left || (item.height === 0 && item.width === 0)) return;
  // An oversized item already covering the viewport is already as visible as possible.
  const vertical =
    item.top < top && item.bottom > bottom
      ? 0
      : item.top < top
        ? item.top - top
        : item.bottom > bottom
          ? item.height > bottom - top
            ? item.top - top
            : item.bottom - bottom
          : 0;
  const horizontal =
    item.left < left && item.right > right
      ? 0
      : item.left < left
        ? item.left - left
        : item.right > right
          ? item.width > right - left
            ? item.left - left
            : item.right - right
          : 0;
  if (vertical) container.scrollTop += vertical;
  if (horizontal) container.scrollLeft += horizontal;
}
