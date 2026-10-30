import {useEffect, type RefObject} from 'react';

/** Smooth scrolling, unless the visitor asked for less motion. */
export function scrollBehavior(smooth = true): ScrollBehavior {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  return smooth && !reduced ? 'smooth' : 'auto';
}

/** A sideways scroller: the vertical wheel scrolls sideways, a mouse drag pans, and a drag never counts as a click. */
export function useSideScroll(scrollerRef: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    let drag: {pointerId: number; startX: number; startLeft: number; moved: boolean} | null = null;
    let swallowClick = false;

    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey) return;
      const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      const unit = event.deltaMode === 1 ? 32 : event.deltaMode === 2 ? scroller.clientWidth : 1;
      scroller.scrollLeft += delta * unit;
      event.preventDefault();
    };
    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || event.button !== 0) return;
      drag = {pointerId: event.pointerId, startX: event.clientX, startLeft: scroller.scrollLeft, moved: false};
    };
    const onPointerMove = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.pointerId) return;
      const distance = event.clientX - drag.startX;
      if (!drag.moved && Math.abs(distance) > 5) {
        drag.moved = true;
        try {
          scroller.setPointerCapture(event.pointerId);
        } catch {
          // The pointer is already gone (released between events): dragging still works without capture.
        }
        scroller.classList.add('is-dragging');
      }
      if (drag.moved) scroller.scrollLeft = drag.startLeft - distance;
    };
    const onPointerUp = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.pointerId) return;
      if (drag.moved) {
        swallowClick = true;
        window.setTimeout(() => {
          swallowClick = false;
        }, 0);
      }
      drag = null;
      scroller.classList.remove('is-dragging');
    };
    const onClickCapture = (event: MouseEvent) => {
      if (!swallowClick) return;
      event.stopPropagation();
      event.preventDefault();
    };

    scroller.addEventListener('wheel', onWheel, {passive: false});
    scroller.addEventListener('pointerdown', onPointerDown);
    scroller.addEventListener('pointermove', onPointerMove);
    scroller.addEventListener('pointerup', onPointerUp);
    scroller.addEventListener('pointercancel', onPointerUp);
    scroller.addEventListener('click', onClickCapture, true);
    return () => {
      scroller.removeEventListener('wheel', onWheel);
      scroller.removeEventListener('pointerdown', onPointerDown);
      scroller.removeEventListener('pointermove', onPointerMove);
      scroller.removeEventListener('pointerup', onPointerUp);
      scroller.removeEventListener('pointercancel', onPointerUp);
      scroller.removeEventListener('click', onClickCapture, true);
    };
  }, [scrollerRef]);
}
