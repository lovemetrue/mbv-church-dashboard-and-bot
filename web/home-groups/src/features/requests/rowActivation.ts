import type { MouseEvent } from 'react';

export function isRequestRowSurface(event: MouseEvent<HTMLLIElement>): boolean {
  return event.target instanceof Element && !event.target.closest('button, a, input, label, [data-row-control]');
}

export function isRequestRowTap(event: MouseEvent<HTMLLIElement>): boolean {
  const pointer = (event.nativeEvent as PointerEvent).pointerType;
  return pointer ? pointer !== 'mouse' : window.matchMedia?.('(pointer: coarse)').matches === true;
}
