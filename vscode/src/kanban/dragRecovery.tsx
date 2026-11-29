import * as React from 'react';
import { type DraggableProvided, type DraggableStateSnapshot } from 'react-beautiful-dnd';

/** Complete a mouse drag when the button was released outside the webview. */
export function useMouseDragRecovery() {
  const mouseInput = React.useRef(false);
  const activeMouseDrag = React.useRef(false);
  React.useEffect(() => {
    const down = (event: MouseEvent) => { if (event.button === 0) mouseInput.current = true; };
    const keyboard = () => { mouseInput.current = false; };
    const up = (event: MouseEvent) => { if (event.button === 0) activeMouseDrag.current = false; };
    const move = (event: MouseEvent) => {
      if (!activeMouseDrag.current || event.buttons !== 0) return;
      activeMouseDrag.current = false;
      window.dispatchEvent(new MouseEvent('mouseup', {
        bubbles: true, cancelable: true, button: 0, buttons: 0,
        clientX: event.clientX, clientY: event.clientY,
      }));
    };
    window.addEventListener('mousedown', down, true);
    window.addEventListener('keydown', keyboard, true);
    window.addEventListener('mouseup', up, true);
    window.addEventListener('mousemove', move, true);
    return () => {
      window.removeEventListener('mousedown', down, true);
      window.removeEventListener('keydown', keyboard, true);
      window.removeEventListener('mouseup', up, true);
      window.removeEventListener('mousemove', move, true);
    };
  }, []);
  return {
    start: () => { activeMouseDrag.current = mouseInput.current; },
    end: () => { activeMouseDrag.current = false; },
  };
}

/** Finish a drop if the browser never emits the transform transition's end event. */
export function DragTransitionGuard({ provided, snapshot, children }: {
  provided: DraggableProvided;
  snapshot?: DraggableStateSnapshot;
  children: React.ReactElement;
}) {
  const finish = provided.draggableProps.onTransitionEnd;
  const duration = snapshot?.dropAnimation?.duration;
  React.useEffect(() => {
    if (!snapshot?.isDropAnimating || !finish) return;
    const timer = window.setTimeout(() => {
      finish({ propertyName: 'transform' } as React.TransitionEvent);
    }, Math.max(0, (duration ?? 0.5) * 1000) + 300);
    return () => window.clearTimeout(timer);
  }, [snapshot?.isDropAnimating, duration, finish]);
  return children;
}
