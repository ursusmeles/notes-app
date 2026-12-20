import { useEffect, useRef, type RefObject } from 'react';

const edgeWidth = 34;
const sampleWindow = 76;
const flickSpeed = .45;
const maxSettleMs = 210;
type Sample = { x: number; time: number };
type Gesture = { id: number; x: number; y: number; offset: number; samples: Sample[]; extreme: number; wasOpen: boolean; width: number; tracking: boolean; database: boolean };

function shouldOpen(start: Gesture, progress: number, x: number, velocity: number) {
  if (Math.abs(velocity) > flickSpeed) return velocity > 0;
  // A substantial pull back cancels a drag even if slow frames lost its velocity.
  if (Math.abs(x - start.extreme) >= start.width * .18) return start.wasOpen;
  return progress >= (start.wasOpen ? .6 : .4);
}

function releaseMotion(distance: number, width: number, speed: number): KeyframeAnimationOptions {
  // A fast flick coasts to rest with constant deceleration. For a slow drag,
  // cap the travel time and match the curve's initial slope to the finger.
  const duration = Math.min(maxSettleMs * Math.sqrt(distance / width), speed > 0 ? 2 * distance / speed : Infinity);
  const slope = distance ? Math.max(0, speed) * duration / distance : 0;
  return { duration, easing: `cubic-bezier(.333, ${slope / 3}, .667, 1)`, fill: 'both' };
}

export function useDrawerSwipe(drawer: RefObject<HTMLDialogElement | null>, open: () => Promise<unknown>, close: () => void) {
  const callbacks = useRef({ open, close });
  callbacks.current = { open, close };
  const cancel = useRef(() => {});
  const scrim = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let gesture: Gesture | undefined;
    let slide: Animation | undefined;
    let fade: Animation | undefined;

    function clearPreview() {
      slide?.cancel();
      fade?.cancel();
      slide = fade = undefined;
      const panel = drawer.current;
      if (panel) {
        delete panel.dataset.tracking;
        panel.style.removeProperty('transform');
      }
      scrim.current?.style.removeProperty('opacity');
    }
    function stopTracking() {
      window.removeEventListener('touchmove', move);
      gesture = undefined;
    }
    function reset() {
      stopTracking();
      clearPreview();
    }
    cancel.current = reset;

    function sample(start: Gesture, x: number, now: number) {
      start.extreme = start.wasOpen ? Math.min(start.extreme, x) : Math.max(start.extreme, x);
      const tail = start.samples;
      // Keep the sample just before the window on a slow frame, but discard
      // momentum when the user has held the drawer still before lifting.
      while (tail.length > 1 && now - tail[1]!.time > sampleWindow) tail.shift();
      if (tail.length === 1 && now - tail[0]!.time > sampleWindow) tail.shift();
      // A reversal should win even when the earlier motion was much faster.
      const last = tail.at(-1), before = tail.at(-2);
      if (last && before && (x - last.x) * (last.x - before.x) < 0) tail.splice(0, tail.length - 1);
      tail.push({ x, time: now });
      const first = tail[0]!;
      return (x - first.x) / Math.max(12, now - first.time);
    }
    function begin(event: TouchEvent) {
      if (gesture) reset();
      const panel = drawer.current;
      const touch = event.touches[0];
      if (!panel || event.touches.length !== 1 || !touch) return;
      const target = event.target instanceof Element ? event.target : null;
      if (document.querySelector('dialog[open]:not(.note-drawer), :popover-open')) return;
      const rect = panel.getBoundingClientRect();
      if (panel.open) {
        if (!target?.closest('.note-drawer') || target.closest('.tree-row, .pinned-note-row')) return;
      } else if (touch.clientX > Math.max(edgeWidth, rect.right) || target?.closest('.editor-dock, .row-slide, .note-breadcrumbs, .db-scrollbar, .db-resize, .db-drag-handle, .db-quick-title, .note-tabs, .cover-frame[data-crop]')) return;
      // Only a gesture that began at the database's left edge can claim a
      // horizontal scroll. Ordinary swipes never wait for a touchmove handler.
      const database = !panel.open && !!target?.closest('.database-view');
      window.addEventListener('touchmove', move, { passive: !database });
      const width = rect.width || innerWidth * .9;
      gesture = { id: touch.identifier, x: touch.clientX, y: touch.clientY, extreme: touch.clientX, samples: [{ x: touch.clientX, time: event.timeStamp }], wasOpen: panel.open,
        offset: rect.width && !reduced.matches ? Math.max(-width, rect.x) : panel.open ? 0 : -width,
        width, tracking: false, database };
    }
    function offsetAt(start: Gesture, x: number) {
      return Math.min(0, Math.max(-start.width, start.offset + x - start.x));
    }
    function move(event: TouchEvent) {
      const touch = event.touches[0];
      const panel = drawer.current;
      const veil = scrim.current;
      if (!gesture || !touch || touch.identifier !== gesture.id || !panel || !veil) return;
      const dx = touch.clientX - gesture.x;
      sample(gesture, touch.clientX, event.timeStamp);
      if (!gesture.tracking) {
        const dy = Math.abs(touch.clientY - gesture.y);
        if (Math.max(Math.abs(dx), dy) < 7) return;
        if (dy > Math.abs(dx) * .65 || (gesture.offset >= -1 && dx > 0) || (gesture.offset <= -gesture.width && dx < 0)) {
          stopTracking();
          return;
        }
        gesture.tracking = true;
        if (slide) clearPreview();
        if (!reduced.matches) panel.dataset.tracking = '';
      }
      if (gesture.database && event.cancelable) event.preventDefault();
      if (reduced.matches) return;
      // Write directly to both layers without an extra frame of latency or
      // invalidating inherited styles across the entire note tree.
      const offset = offsetAt(gesture, touch.clientX);
      panel.style.transform = `translateX(${offset}px)`;
      veil.style.opacity = String(1 + offset / gesture.width);
    }
    function end(event: TouchEvent) {
      const start = gesture;
      if (!start) return;
      stopTracking();
      const touch = Array.from(event.changedTouches).find(t => t.identifier === start.id);
      if (!start.tracking) return;
      if (!touch) return reset();
      const velocity = sample(start, touch.clientX, event.timeStamp);
      const offset = offsetAt(start, touch.clientX);
      const progress = 1 + offset / start.width;
      const show = event.type === 'touchcancel' ? start.wasOpen : shouldOpen(start, progress, touch.clientX, velocity);

      const panel = drawer.current;
      const veil = scrim.current;
      if (panel && veil && !reduced.matches) {
        const target = show ? 0 : -start.width;
        const motion = releaseMotion(Math.abs(target - offset), start.width, show ? velocity : -velocity);
        slide = panel.animate([{ transform: `translateX(${offset}px)` }, { transform: `translateX(${target}px)` }], motion);
        fade = veil.animate([{ opacity: progress }, { opacity: Number(show) }], motion);
        // Start on the release frame, even when React is busy showing the note.
        const now = document.timeline.currentTime;
        if (now !== null) slide.startTime = fade.startTime = now;
        panel.style.removeProperty('transform');
        veil.style.removeProperty('opacity');
      } else clearPreview();
      // Slide immediately, including while the editor is finishing an offline save.
      const current = slide;
      const saving = show && !start.wasOpen ? callbacks.current.open() : undefined;
      if (!show && start.wasOpen) callbacks.current.close();
      if (current) void Promise.allSettled([current.finished, saving]).then(() => {
        if (slide === current) clearPreview();
      });
    }
    window.addEventListener('touchstart', begin, { passive: true });
    window.addEventListener('touchend', end, { passive: true });
    window.addEventListener('touchcancel', end, { passive: true });
    return () => {
      reset();
      window.removeEventListener('touchstart', begin);
      window.removeEventListener('touchend', end);
      window.removeEventListener('touchcancel', end);
    };
  }, [drawer]);
  return { cancelSwipe: () => cancel.current(), scrim };
}
