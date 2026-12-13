import { useCallback, useEffect, useRef, useState } from 'react';

export interface ZoomPanState {
  scale: number;
  tx: number;
  ty: number;
}

export interface PointMapping {
  x: number;
  y: number;
  scaleFactor: number;
}

export interface UseZoomPanOptions {
  minScale?: number;
  maxScale?: number;
  mapPoint?: (clientX: number, clientY: number, rect: DOMRect) => PointMapping;
  onTransform: (state: ZoomPanState) => void;
  onReset?: () => void;
  resetKey?: string | number;
}

export function computeZoomAroundPoint(
  state: ZoomPanState,
  pivotX: number,
  pivotY: number,
  factor: number,
  minScale = 0.25,
  maxScale = 5
): ZoomPanState {
  const safeScale = state.scale > 0 ? state.scale : 1;
  const nextScale = Math.max(minScale, Math.min(maxScale, safeScale * factor));
  const ratio = nextScale / safeScale;
  return {
    scale: nextScale,
    tx: pivotX - (pivotX - state.tx) * ratio,
    ty: pivotY - (pivotY - state.ty) * ratio,
  };
}

export function getSvgViewBoxScale(
  rect: Pick<DOMRect, 'width' | 'height'>,
  viewBox: { width: number; height: number }
): number {
  if (rect.width <= 0 || rect.height <= 0 || viewBox.width <= 0 || viewBox.height <= 0) {
    return 1;
  }
  return Math.min(rect.width / viewBox.width, rect.height / viewBox.height) || 1;
}

export function createSvgViewBoxMapper(
  getViewBox: () => { width: number; height: number },
  alignY: 'mid' | 'min' = 'mid'
): (clientX: number, clientY: number, rect: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>) => PointMapping {
  return (clientX, clientY, rect) => {
    const vb = getViewBox();
    const svgScale = getSvgViewBoxScale(rect, vb);
    const padX = (rect.width - vb.width * svgScale) / 2;
    const padY = alignY === 'min' ? 0 : (rect.height - vb.height * svgScale) / 2;
    return {
      x: (clientX - rect.left - padX) / svgScale,
      y: (clientY - rect.top - padY) / svgScale,
      scaleFactor: svgScale,
    };
  };
}

const IDENTITY: ZoomPanState = { scale: 1, tx: 0, ty: 0 };

export function useZoomPan({
  minScale = 0.25,
  maxScale = 5,
  mapPoint,
  onTransform,
  onReset,
  resetKey,
}: UseZoomPanOptions) {
  const [viewportEl, setViewportEl] = useState<HTMLDivElement | null>(null);
  const viewportElRef = useRef<HTMLDivElement | null>(null);
  const zoomLabelRef = useRef<HTMLSpanElement | null>(null);
  const stateRef = useRef<ZoomPanState>({ ...IDENTITY });
  const rafRef = useRef<number | null>(null);
  const prevResetKeyRef = useRef<string | number | undefined>(resetKey);

  const onTransformRef = useRef(onTransform);
  onTransformRef.current = onTransform;
  const onResetRef = useRef(onReset);
  onResetRef.current = onReset;
  const mapPointRef = useRef(mapPoint);
  mapPointRef.current = mapPoint;

  const syncLabel = useCallback(() => {
    if (zoomLabelRef.current) {
      zoomLabelRef.current.textContent = `${Math.round(stateRef.current.scale * 100)}%`;
    }
  }, []);

  const viewportRef = useCallback((el: HTMLDivElement | null) => {
    viewportElRef.current = el;
    setViewportEl(el);
    if (el) {
      if (zoomLabelRef.current) {
        zoomLabelRef.current.textContent = `${Math.round(stateRef.current.scale * 100)}%`;
      }
      onTransformRef.current(stateRef.current);
    }
  }, []);

  const scheduleApply = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      syncLabel();
      onTransformRef.current(stateRef.current);
    });
  }, [syncLabel]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (resetKey === undefined) return;
    if (prevResetKeyRef.current === resetKey) {
      syncLabel();
      return;
    }
    prevResetKeyRef.current = resetKey;
    stateRef.current = { ...IDENTITY };
    onResetRef.current?.();
    scheduleApply();
  }, [resetKey, scheduleApply, syncLabel]);

  const zoomBy = useCallback(
    (factor: number) => {
      const el = viewportElRef.current;
      let pivotX = 0;
      let pivotY = 0;
      if (el) {
        const rect = el.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        if (mapPointRef.current) {
          const pt = mapPointRef.current(cx, cy, rect);
          pivotX = pt.x;
          pivotY = pt.y;
        } else {
          pivotX = rect.width / 2;
          pivotY = rect.height / 2;
        }
      }
      stateRef.current = computeZoomAroundPoint(
        stateRef.current,
        pivotX,
        pivotY,
        factor,
        minScale,
        maxScale
      );
      scheduleApply();
    },
    [minScale, maxScale, scheduleApply]
  );

  const resetView = useCallback(() => {
    stateRef.current = { ...IDENTITY };
    onResetRef.current?.();
    scheduleApply();
  }, [scheduleApply]);

  const getState = useCallback(() => stateRef.current, []);

  const setTransformState = useCallback(
    (patch: Partial<ZoomPanState>) => {
      const nextScale =
        patch.scale !== undefined
          ? Math.max(minScale, Math.min(maxScale, patch.scale))
          : stateRef.current.scale;
      stateRef.current = {
        scale: nextScale,
        tx: patch.tx ?? stateRef.current.tx,
        ty: patch.ty ?? stateRef.current.ty,
      };
      scheduleApply();
    },
    [minScale, maxScale, scheduleApply]
  );

  const fitToBounds = useCallback(
    (contentWidth: number, contentHeight: number, padding = 20) => {
      const el = viewportElRef.current;
      if (!el || contentWidth <= 0 || contentHeight <= 0) {
        resetView();
        return;
      }
      const rect = el.getBoundingClientRect();
      const availW = Math.max(60, rect.width - padding * 2);
      const availH = Math.max(60, rect.height - padding * 2);
      const fitScale = Math.max(
        minScale,
        Math.min(maxScale, Math.min(availW / contentWidth, availH / contentHeight))
      );
      if (mapPointRef.current) {
        const cx = rect.width / 2;
        const cy = rect.height / 2;
        stateRef.current = {
          scale: fitScale,
          tx: (cx * (1 - fitScale)) / fitScale,
          ty: (cy * (1 - fitScale)) / fitScale,
        };
      } else {
        const tx = Math.max(0, (rect.width - contentWidth * fitScale) / 2);
        const ty = Math.max(0, (rect.height - contentHeight * fitScale) / 2);
        stateRef.current = { scale: fitScale, tx, ty };
      }
      scheduleApply();
    },
    [minScale, maxScale, resetView, scheduleApply]
  );

  useEffect(() => {
    if (!viewportEl) return;

    const pointers = new Map<number, { x: number; y: number }>();
    let lastPinchDist: number | null = null;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();

      let dy = e.deltaY;
      if (e.deltaMode === 1) dy *= 16;
      else if (e.deltaMode === 2) dy *= 120;
      const clamped = Math.max(-120, Math.min(120, dy));
      if (clamped === 0) return;

      const factor = Math.exp(-clamped * (e.ctrlKey ? 0.008 : 0.0018));
      const rect = viewportEl.getBoundingClientRect();
      const pt = mapPointRef.current
        ? mapPointRef.current(e.clientX, e.clientY, rect)
        : { x: e.clientX - rect.left, y: e.clientY - rect.top, scaleFactor: 1 };

      stateRef.current = computeZoomAroundPoint(
        stateRef.current,
        pt.x,
        pt.y,
        factor,
        minScale,
        maxScale
      );
      scheduleApply();
    };

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-no-pan], button, input, select, textarea, a')) return;
      if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1) return;
      if (e.button === 1) e.preventDefault();

      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try {
        viewportEl.setPointerCapture(e.pointerId);
      } catch {
        // ignore capture failures on synthetic events
      }
      if (pointers.size === 2) {
        const [a, b] = Array.from(pointers.values());
        lastPinchDist = Math.hypot(b.x - a.x, b.y - a.y);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (pointers.size === 1) {
        const dx = e.clientX - prev.x;
        const dy = e.clientY - prev.y;
        if (dx === 0 && dy === 0) return;
        const rect = viewportEl.getBoundingClientRect();
        const sf = mapPointRef.current
          ? mapPointRef.current(e.clientX, e.clientY, rect).scaleFactor
          : 1;
        stateRef.current = {
          scale: stateRef.current.scale,
          tx: stateRef.current.tx + dx / (sf || 1),
          ty: stateRef.current.ty + dy / (sf || 1),
        };
        scheduleApply();
      } else if (pointers.size >= 2) {
        const [a, b] = Array.from(pointers.values());
        const dist = Math.hypot(b.x - a.x, b.y - a.y);
        if (lastPinchDist && lastPinchDist > 0 && dist > 0) {
          const factor = dist / lastPinchDist;
          const midX = (a.x + b.x) / 2;
          const midY = (a.y + b.y) / 2;
          const rect = viewportEl.getBoundingClientRect();
          const pt = mapPointRef.current
            ? mapPointRef.current(midX, midY, rect)
            : { x: midX - rect.left, y: midY - rect.top, scaleFactor: 1 };
          stateRef.current = computeZoomAroundPoint(
            stateRef.current,
            pt.x,
            pt.y,
            factor,
            minScale,
            maxScale
          );
          scheduleApply();
        }
        lastPinchDist = dist;
      }
    };

    const endPointer = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) lastPinchDist = null;
      try {
        if (viewportEl.hasPointerCapture?.(e.pointerId)) {
          viewportEl.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore
      }
    };

    const onDoubleClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-no-pan], button, input, select, textarea, a')) return;
      stateRef.current = { ...IDENTITY };
      onResetRef.current?.();
      scheduleApply();
    };

    viewportEl.addEventListener('wheel', onWheel, { passive: false });
    viewportEl.addEventListener('pointerdown', onPointerDown);
    viewportEl.addEventListener('pointermove', onPointerMove);
    viewportEl.addEventListener('pointerup', endPointer);
    viewportEl.addEventListener('pointercancel', endPointer);
    viewportEl.addEventListener('dblclick', onDoubleClick);

    return () => {
      viewportEl.removeEventListener('wheel', onWheel);
      viewportEl.removeEventListener('pointerdown', onPointerDown);
      viewportEl.removeEventListener('pointermove', onPointerMove);
      viewportEl.removeEventListener('pointerup', endPointer);
      viewportEl.removeEventListener('pointercancel', endPointer);
      viewportEl.removeEventListener('dblclick', onDoubleClick);
    };
  }, [viewportEl, minScale, maxScale, scheduleApply]);

  return {
    viewportRef,
    viewportElRef,
    zoomLabelRef,
    getState,
    setTransformState,
    fitToBounds,
    zoomBy,
    resetView,
  };
}
