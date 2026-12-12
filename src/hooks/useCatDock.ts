import { useCallback, useEffect, useRef, useState } from 'react';

interface DockPos {
  right: number;
  bottom: number;
}

interface BubbleSize {
  w: number;
  h: number | null;
}

const DEFAULT_POS: DockPos = { right: 12, bottom: 10 };
const DEFAULT_BUBBLE: BubbleSize = { w: 304, h: null };
const HEADER_SAFE_TOP = 42;

function readJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return { ...fallback, ...JSON.parse(raw) };
  } catch {
    return fallback;
  }
}

export function useCatDock(storagePrefix: string, catSize: number) {
  const posKey = `${storagePrefix}_pos_v1`;
  const sizeKey = `${storagePrefix}_size_v1`;

  const rootRef = useRef<HTMLDivElement | null>(null);
  const justDraggedRef = useRef(false);

  const [pos, setPos] = useState<DockPos>(() => readJson(posKey, DEFAULT_POS));
  const [bubbleSize, setBubbleSize] = useState<BubbleSize>(() => readJson(sizeKey, DEFAULT_BUBBLE));
  const [dragging, setDragging] = useState(false);
  const [resizing, setResizing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [alignLeft, setAlignLeft] = useState(false);
  const [placeBelow, setPlaceBelow] = useState(false);

  const posRef = useRef(pos);
  posRef.current = pos;
  const bubbleRef = useRef(bubbleSize);
  bubbleRef.current = bubbleSize;

  const getBounds = useCallback(() => {
    const parent = rootRef.current?.offsetParent as HTMLElement | null;
    const pw = parent?.clientWidth ?? 640;
    const ph = parent?.clientHeight ?? 420;
    return { pw, ph };
  }, []);

  const clampPos = useCallback(
    (next: DockPos): DockPos => {
      const { pw, ph } = getBounds();
      const maxRight = Math.max(8, pw - catSize - 8);
      const maxBottom = Math.max(8, ph - catSize - HEADER_SAFE_TOP);
      return {
        right: Math.round(Math.max(8, Math.min(maxRight, next.right))),
        bottom: Math.round(Math.max(8, Math.min(maxBottom, next.bottom))),
      };
    },
    [catSize, getBounds]
  );

  const syncFlipFlags = useCallback(
    (p: DockPos) => {
      const { pw, ph } = getBounds();
      const catCenterXFromLeft = pw - p.right - catSize / 2;
      const catCenterYFromTop = ph - p.bottom - catSize / 2;
      setAlignLeft(catCenterXFromLeft < pw * 0.42);
      setPlaceBelow(catCenterYFromTop < ph * 0.36);
    },
    [catSize, getBounds]
  );

  useEffect(() => {
    const parent = rootRef.current?.offsetParent as HTMLElement | null;
    const update = () => {
      const clamped = clampPos(posRef.current);
      if (clamped.right !== posRef.current.right || clamped.bottom !== posRef.current.bottom) {
        setPos(clamped);
      }
      syncFlipFlags(clamped);
    };
    update();
    if (!parent || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(update);
    ro.observe(parent);
    return () => ro.disconnect();
  }, [clampPos, syncFlipFlags]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const onCatPointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (e.button !== 0) return;
      setMenuOpen(false);
      const startX = e.clientX;
      const startY = e.clientY;
      const startPos = posRef.current;
      let moved = false;

      const onMove = (ev: PointerEvent) => {
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        if (!moved && Math.hypot(dx, dy) < 5) return;
        if (!moved) {
          moved = true;
          setDragging(true);
          document.body.style.userSelect = 'none';
          document.body.style.cursor = 'grabbing';
        }
        const next = clampPos({
          right: startPos.right - dx,
          bottom: startPos.bottom - dy,
        });
        setPos(next);
        syncFlipFlags(next);
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        document.body.style.userSelect = '';
        document.body.style.cursor = '';
        setDragging(false);
        if (moved) {
          justDraggedRef.current = true;
          setTimeout(() => {
            justDraggedRef.current = false;
          }, 0);
          try {
            window.localStorage.setItem(posKey, JSON.stringify(posRef.current));
          } catch {
            // ignore
          }
        }
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    },
    [clampPos, posKey, syncFlipFlags]
  );

  const onCatContextMenu = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setMenuOpen((v) => !v);
  }, []);

  const onBubbleResizePointerDown = useCallback(
    (e: React.PointerEvent, cardEl: HTMLElement | null) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const startX = e.clientX;
      const startY = e.clientY;
      const rect = cardEl?.getBoundingClientRect();
      const startW = rect ? Math.round(rect.width) : bubbleRef.current.w;
      const startH = rect ? Math.round(rect.height) : (bubbleRef.current.h ?? 180);
      const growRight = alignLeft;
      const growDown = placeBelow;

      setResizing(true);
      document.body.style.userSelect = 'none';
      document.body.style.cursor = 'nwse-resize';

      const onMove = (ev: PointerEvent) => {
        const { pw, ph } = getBounds();
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        const maxW = Math.max(220, Math.min(540, pw - 24));
        const maxH = Math.max(140, Math.min(440, ph - catSize - HEADER_SAFE_TOP - 16));
        const nextW = Math.round(Math.max(220, Math.min(maxW, growRight ? startW + dx : startW - dx)));
        const nextH = Math.round(Math.max(124, Math.min(maxH, growDown ? startH + dy : startH - dy)));
        setBubbleSize({ w: nextW, h: nextH });
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        document.body.style.userSelect = '';
        document.body.style.cursor = '';
        setResizing(false);
        try {
          window.localStorage.setItem(sizeKey, JSON.stringify(bubbleRef.current));
        } catch {
          // ignore
        }
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    },
    [alignLeft, catSize, getBounds, placeBelow, sizeKey]
  );

  const resetDock = useCallback(() => {
    const next = clampPos(DEFAULT_POS);
    setPos(next);
    setBubbleSize(DEFAULT_BUBBLE);
    syncFlipFlags(next);
    setMenuOpen(false);
    try {
      window.localStorage.removeItem(posKey);
      window.localStorage.removeItem(sizeKey);
    } catch {
      // ignore
    }
  }, [clampPos, posKey, sizeKey, syncFlipFlags]);

  const resetBubbleSize = useCallback(() => {
    setBubbleSize(DEFAULT_BUBBLE);
    try {
      window.localStorage.removeItem(sizeKey);
    } catch {
      // ignore
    }
  }, [sizeKey]);

  const consumeJustDragged = useCallback(() => {
    if (justDraggedRef.current) {
      justDraggedRef.current = false;
      return true;
    }
    return false;
  }, []);

  return {
    rootRef,
    pos,
    bubbleSize,
    dragging,
    resizing,
    menuOpen,
    setMenuOpen,
    alignLeft,
    placeBelow,
    onCatPointerDown,
    onCatContextMenu,
    onBubbleResizePointerDown,
    resetDock,
    resetBubbleSize,
    consumeJustDragged,
  };
}
