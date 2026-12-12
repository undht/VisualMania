import React, { useRef, useState } from 'react';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';

interface ResizeDividerProps {
  direction: 'vertical' | 'horizontal';
  onDrag: (clientX: number, clientY: number) => void;
  onReset: () => void;
}

export const ResizeDivider = React.memo(function ResizeDivider({
  direction,
  onDrag,
  onReset,
}: ResizeDividerProps) {
  const locale = useWorkbenchStore((s) => s.locale);
  const [dragging, setDragging] = useState(false);
  const rafRef = useRef<number | null>(null);
  const latestPointRef = useRef<{ x: number; y: number } | null>(null);

  const isVertical = direction === 'vertical';

  const startDrag = (startEvent: React.MouseEvent | React.TouchEvent) => {
    startEvent.preventDefault();
    setDragging(true);
    const isTouch = startEvent.type === 'touchstart';

    const flush = () => {
      rafRef.current = null;
      if (latestPointRef.current) {
        onDrag(latestPointRef.current.x, latestPointRef.current.y);
      }
    };

    const handleMove = (moveEvent: MouseEvent | TouchEvent) => {
      const point = isTouch
        ? (moveEvent as TouchEvent).touches?.[0]
        : (moveEvent as MouseEvent);
      if (!point) return;
      latestPointRef.current = { x: point.clientX, y: point.clientY };
      if (rafRef.current === null) {
        rafRef.current = requestAnimationFrame(flush);
      }
    };

    const handleEnd = () => {
      setDragging(false);
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleEnd);
      window.removeEventListener('touchmove', handleMove);
      window.removeEventListener('touchend', handleEnd);
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
    };

    document.body.style.userSelect = 'none';
    document.body.style.cursor = isVertical ? 'col-resize' : 'row-resize';
    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleEnd);
    window.addEventListener('touchmove', handleMove, { passive: false });
    window.addEventListener('touchend', handleEnd);
  };

  return (
    <div
      role="separator"
      aria-orientation={isVertical ? 'vertical' : 'horizontal'}
      onMouseDown={startDrag}
      onTouchStart={startDrag}
      onDoubleClick={onReset}
      title={t(locale, 'panel.dragResize')}
      className={`group relative shrink-0 select-none flex items-center justify-center transition-colors ${
        isVertical ? 'w-2.5 cursor-col-resize' : 'h-2.5 cursor-row-resize'
      }`}
    >
      <div
        className={`pointer-events-none rounded-full transition-all duration-150 ${
          isVertical ? 'w-[3px] h-8 group-hover:h-14' : 'h-[3px] w-8 group-hover:w-14'
        }`}
        style={{
          backgroundColor: dragging ? 'var(--accent-primary)' : 'var(--border-active)',
        }}
      />
    </div>
  );
});
