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
      className={`group relative shrink-0 select-none flex items-center justify-center ${
        isVertical
          ? 'w-1.5 cursor-col-resize'
          : 'h-1.5 cursor-row-resize'
      }`}
    >
      {/* Subtle pill grab handle: neutral on hover, accent blue only while dragging */}
      <div
        className={`pointer-events-none rounded-full transition-colors duration-100 ${
          isVertical ? 'w-[2px] h-7' : 'h-[2px] w-7'
        } ${dragging ? 'opacity-100' : 'bg-active/60 opacity-40 group-hover:opacity-100'}`}
        style={dragging ? { backgroundColor: '#3B82F6' } : undefined}
      />
    </div>
  );
});
