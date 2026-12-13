import React from 'react';
import { RotateCcwIcon, ZoomInIcon, ZoomOutIcon } from '../components/Icons';
import { t } from '../i18n';
import type { Locale } from '../types/trace';

interface ZoomControlsProps {
  locale: Locale;
  zoomLabelRef: React.RefObject<HTMLSpanElement>;
  onZoomOut: () => void;
  onZoomIn: () => void;
  onReset: () => void;
  resetTitle?: string;
  onFit?: () => void;
  followActive?: boolean;
  onToggleFollowActive?: () => void;
}

export const ZoomControls = React.memo(function ZoomControls({
  locale,
  zoomLabelRef,
  onZoomOut,
  onZoomIn,
  onReset,
  resetTitle,
  onFit,
  followActive,
  onToggleFollowActive,
}: ZoomControlsProps) {
  const hint = t(locale, 'viz.zoomHint');

  return (
    <div className="inline-flex items-center gap-0.5 shrink-0">
      <button
        type="button"
        onClick={onZoomOut}
        title={t(locale, 'viz.zoomOut')}
        aria-label={t(locale, 'viz.zoomOut')}
        className="h-6 w-6 flex items-center justify-center rounded text-secondary hover:text-primary hover:bg-hover transition-colors duration-100"
      >
        <ZoomOutIcon className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        onClick={onReset}
        title={hint}
        className="h-6 px-1.5 rounded text-[11px] font-medium tabular-nums text-secondary hover:text-primary hover:bg-hover transition-colors duration-100"
      >
        <span ref={zoomLabelRef} className="tabular-nums">
          100%
        </span>
      </button>
      <button
        type="button"
        onClick={onZoomIn}
        title={t(locale, 'viz.zoomIn')}
        aria-label={t(locale, 'viz.zoomIn')}
        className="h-6 w-6 flex items-center justify-center rounded text-secondary hover:text-primary hover:bg-hover transition-colors duration-100"
      >
        <ZoomInIcon className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        onClick={onFit ?? onReset}
        title={t(locale, 'viz.fitView')}
        className="h-6 px-1.5 rounded text-[10px] font-medium text-secondary hover:text-primary hover:bg-hover transition-colors duration-100"
      >
        {t(locale, 'viz.fitView')}
      </button>
      {onToggleFollowActive && (
        <button
          type="button"
          onClick={onToggleFollowActive}
          title={t(locale, 'viz.followActive')}
          className={`h-6 px-1.5 rounded text-[10px] font-medium transition-colors duration-100 border ${
            followActive
              ? 'bg-sky-500/20 text-sky-300 border-sky-500/40'
              : 'border-transparent text-secondary hover:text-primary hover:bg-hover'
          }`}
        >
          {t(locale, 'viz.followActive')}
        </button>
      )}
      <button
        type="button"
        onClick={onReset}
        title={resetTitle ?? t(locale, 'viz.resetView')}
        aria-label={resetTitle ?? t(locale, 'viz.resetView')}
        className="h-6 w-6 flex items-center justify-center rounded text-secondary hover:text-primary hover:bg-hover transition-colors duration-100"
      >
        <RotateCcwIcon className="w-3.5 h-3.5" />
      </button>
    </div>
  );
});

interface ZoomableSurfaceProps {
  viewportRef: (el: HTMLDivElement | null) => void;
  contentRef: React.RefObject<HTMLDivElement>;
  className?: string;
  children: React.ReactNode;
}

export const ZoomableSurface = React.memo(function ZoomableSurface({
  viewportRef,
  contentRef,
  className = '',
  children,
}: ZoomableSurfaceProps) {
  return (
    <div
      ref={viewportRef}
      className={`viz-dot-grid flex-1 min-h-0 overflow-hidden touch-none cursor-grab active:cursor-grabbing ${className}`}
    >
      <div
        ref={contentRef}
        style={{ transformOrigin: '0 0' }}
        className="min-w-full min-h-full will-change-transform"
      >
        {children}
      </div>
    </div>
  );
});
