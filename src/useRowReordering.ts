import {
  KeyboardSensor, MouseSensor, TouchSensor, useDraggable, useDroppable, useSensor, useSensors, type KeyboardCoordinateGetter,
} from '@dnd-kit/core';
import { useCallback } from 'react';

// dnd-kit installs a window-wide, non-passive touchmove listener for iOS
// Safari. Chromium can keep swipes off the main thread until a drag starts.
export class DragTouchSensor extends TouchSensor {
  static setup() {
    return navigator.userAgent.includes('Chrome/') ? () => {} : super.setup();
  }
}

export function useRowReordering(ids: string[], touchDelay = 150, mouseSensor = MouseSensor, axis: 'horizontal' | 'vertical' = 'vertical') {
  const keyboardCoordinates: KeyboardCoordinateGetter = (event, { active, currentCoordinates, context }) => {
    const [backward, forward] = axis === 'horizontal' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
    if (event.code !== backward && event.code !== forward) return;
    event.preventDefault();
    const currentId = context.over?.id ?? active;
    const index = ids.indexOf(String(currentId));
    const next = index >= 0 ? ids[index + (event.code === backward ? -1 : 1)] : undefined;
    const currentRect = context.droppableRects.get(currentId);
    const nextRect = next && context.droppableRects.get(next);
    if (currentRect && nextRect) return axis === 'horizontal'
      ? { ...currentCoordinates, x: currentCoordinates.x + nextRect.left - currentRect.left }
      : { ...currentCoordinates, y: currentCoordinates.y + nextRect.top - currentRect.top };
  };
  return useSensors(useSensor(mouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(DragTouchSensor, { activationConstraint: { delay: touchDelay, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: keyboardCoordinates }));
}

export function useReorderableRow<T extends HTMLElement>(id: string, disabled = false) {
  const { setNodeRef: dragRef, setActivatorNodeRef, listeners, attributes, isDragging } = useDraggable({ id, disabled });
  const { setNodeRef: dropRef, isOver } = useDroppable({ id, disabled });
  const row = useCallback((element: T | null) => { dragRef(element); dropRef(element); }, [dragRef, dropRef]);
  return { row, setActivatorNodeRef, listeners, attributes, isDragging, isOver };
}
