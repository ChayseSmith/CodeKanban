// @vitest-environment jsdom
import * as React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { DragTransitionGuard, useMouseDragRecovery } from '../kanban/dragRecovery';

afterEach(() => { cleanup(); vi.useRealTimers(); });
function Harness() {
  const recovery = useMouseDragRecovery();
  return <><button onClick={recovery.start}>Start</button><button onClick={recovery.end}>End</button></>;
}
it('recovers a mouse drag when the pointer returns without a pressed button', () => {
  const view = render(<Harness />);
  const release = vi.fn();
  window.addEventListener('mouseup', release);
  fireEvent.mouseDown(window, { button: 0, buttons: 1 });
  fireEvent.click(view.getByText('Start'));
  fireEvent.mouseMove(window, { buttons: 1, clientX: 12, clientY: 24 });
  expect(release).not.toHaveBeenCalled();
  fireEvent.mouseMove(window, { buttons: 0, clientX: 12, clientY: 24 });
  expect(release).toHaveBeenCalledTimes(1);
  expect(release.mock.calls[0][0]).toMatchObject({ button: 0, clientX: 12, clientY: 24 });
  fireEvent.mouseMove(window, { buttons: 0 });
  expect(release).toHaveBeenCalledTimes(1);
  window.removeEventListener('mouseup', release);
});
it('does not synthesize a release for keyboard drags or after a normal release', () => {
  const view = render(<Harness />);
  const release = vi.fn();
  window.addEventListener('mouseup', release);
  fireEvent.keyDown(window, { key: ' ' });
  fireEvent.click(view.getByText('Start'));
  fireEvent.mouseMove(window, { buttons: 0 });
  expect(release).not.toHaveBeenCalled();
  fireEvent.mouseDown(window, { button: 0 });
  fireEvent.click(view.getByText('Start'));
  fireEvent.mouseUp(window, { button: 0 });
  fireEvent.mouseMove(window, { buttons: 0 });
  expect(release).toHaveBeenCalledTimes(1);
  window.removeEventListener('mouseup', release);
});
it('finishes an interrupted drop animation and cancels the fallback when it completes normally', () => {
  vi.useFakeTimers();
  const finish = vi.fn();
  const provided = { draggableProps: { onTransitionEnd: finish } } as never;
  const animating = { isDropAnimating: true, dropAnimation: { duration: 0.2 } } as never;
  const done = { isDropAnimating: false } as never;
  const view = render(<DragTransitionGuard provided={provided} snapshot={animating}><div /></DragTransitionGuard>);
  act(() => vi.advanceTimersByTime(499));
  expect(finish).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(1));
  expect(finish).toHaveBeenCalledWith(expect.objectContaining({ propertyName: 'transform' }));
  view.rerender(<DragTransitionGuard provided={provided} snapshot={done}><div /></DragTransitionGuard>);
  view.rerender(<DragTransitionGuard provided={provided} snapshot={animating}><div /></DragTransitionGuard>);
  view.rerender(<DragTransitionGuard provided={provided} snapshot={done}><div /></DragTransitionGuard>);
  act(() => vi.runAllTimers());
  expect(finish).toHaveBeenCalledTimes(1);
});
