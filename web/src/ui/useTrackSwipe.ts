import { useRef, type MouseEvent, type PointerEvent } from 'react';

export function useTrackSwipe(skip: () => void) {
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  const swiped = useRef(false);
  return {
    onPointerDown(e: PointerEvent<HTMLElement>) {
      swiped.current = false;
      start.current = null;
      if (!e.isPrimary || e.button !== 0) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      start.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
    },
    onPointerCancel() {
      start.current = null;
    },
    onPointerUp(e: PointerEvent<HTMLElement>) {
      const origin = start.current;
      start.current = null;
      if (!origin || e.pointerId !== origin.id) return;
      const left = origin.x - e.clientX;
      if (left < 48 || left < 1.5 * Math.abs(e.clientY - origin.y)) return;
      swiped.current = true;
      skip();
    },
    onClickCapture(e: MouseEvent<HTMLElement>) {
      if (swiped.current) {
        swiped.current = false;
        e.stopPropagation();
      }
    },
  };
}
