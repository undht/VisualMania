import React from 'react';
import { t } from '../../i18n';
import type { Locale } from '../../types/trace';
import type { LensToolbarProps } from './types';

interface LocalizedLensToolbarProps extends LensToolbarProps {
  locale: Locale;
}

export const LensToolbar = React.memo(function LensToolbar({
  locale,
  lenses,
  activeLensId,
  onSelectLens,
  canSplit = false,
  splitEnabled = false,
  secondaryLensId,
  onToggleSplit,
  onSelectSecondaryLens,
  interpretationSlot,
  extraActionsSlot,
}: LocalizedLensToolbarProps) {
  const showLensTabs = lenses.length > 1;
  if (!showLensTabs && !interpretationSlot && !extraActionsSlot) return null;

  return (
    <div
      data-no-pan="true"
      className="flex flex-wrap items-center gap-1 text-[11px]"
    >
      {showLensTabs && (
        <div className="inline-flex items-center rounded border border-subtle bg-base/70 p-0.5 gap-0.5">
          {lenses.map((lens) => {
            const active = lens.id === activeLensId;
            const translated = t(locale, lens.labelKey);
            const label =
              translated && translated !== lens.labelKey ? translated : lens.fallbackLabel;
            return (
              <button
                key={lens.id}
                type="button"
                aria-pressed={active}
                data-lens={lens.id}
                onClick={() => onSelectLens(lens.id)}
                className={`px-2 py-0.5 rounded font-medium transition-colors duration-100 ${
                  active
                    ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                    : 'text-secondary hover:text-primary hover:bg-hover border border-transparent'
                }`}
              >
                {label}
                {lens.badge ? (
                  <span className="ml-1 text-[10px] opacity-75 font-mono">{lens.badge}</span>
                ) : null}
              </button>
            );
          })}
        </div>
      )}

      {showLensTabs && canSplit && onToggleSplit && (
        <button
          type="button"
          onClick={onToggleSplit}
          aria-pressed={splitEnabled}
          data-split-lens
          className={`px-2 py-0.5 rounded border font-medium transition-colors duration-100 ${
            splitEnabled
              ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
              : 'border-subtle text-secondary hover:text-primary hover:bg-hover'
          }`}
          title={t(locale, 'viz.splitLens')}
        >
          {t(locale, 'viz.splitLens')}
        </button>
      )}

      {showLensTabs && canSplit && splitEnabled && onSelectSecondaryLens && (
        <select
          aria-label={t(locale, 'viz.secondaryLens')}
          value={secondaryLensId ?? activeLensId}
          onChange={(e) => onSelectSecondaryLens(e.target.value)}
          className="h-6 px-1.5 rounded border border-subtle bg-elevated text-primary text-[11px] font-medium focus:outline-none focus:border-sky-500/60"
        >
          {lenses.map((lens) => {
            const translated = t(locale, lens.labelKey);
            const label =
              translated && translated !== lens.labelKey ? translated : lens.fallbackLabel;
            return (
              <option key={lens.id} value={lens.id} disabled={lens.id === activeLensId}>
                {label}
              </option>
            );
          })}
        </select>
      )}

      {interpretationSlot}
      {extraActionsSlot}
    </div>
  );
});
