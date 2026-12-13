import React from 'react';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import { Maximize2Icon, Minimize2Icon } from './Icons';

interface PanelHeaderProps {
  title: React.ReactNode;
  icon?: React.ReactNode;
  meta?: React.ReactNode;
  rightSlot?: React.ReactNode;
  isMaximized?: boolean;
  onToggleMaximize?: () => void;
}

export const PanelHeader = React.memo(function PanelHeader({
  title,
  icon,
  meta,
  rightSlot,
  isMaximized = false,
  onToggleMaximize,
}: PanelHeaderProps) {
  const locale = useWorkbenchStore((s) => s.locale);

  return (
    <div className="min-h-9 shrink-0 bg-elevated border-b border-subtle px-2.5 py-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 select-none">
      <div className="flex items-center gap-1.5 min-w-0 max-w-full">
        {icon && (
          <span className="shrink-0 flex items-center" style={{ color: 'var(--accent-run)' }}>
            {icon}
          </span>
        )}
        <span className="text-[12px] font-medium text-primary truncate">{title}</span>
        {meta && (
          <span className="text-[11px] font-mono text-muted tabular-nums shrink-0 ml-1">
            {meta}
          </span>
        )}
      </div>

      <div className="flex items-center gap-1 min-w-0 max-w-full overflow-x-auto">
        {rightSlot}
        {onToggleMaximize && (
          <button
            type="button"
            onClick={onToggleMaximize}
            aria-pressed={isMaximized}
            title={isMaximized ? t(locale, 'panel.restore') : t(locale, 'panel.maximize')}
            aria-label={isMaximized ? t(locale, 'panel.restore') : t(locale, 'panel.maximize')}
            className={`h-6 px-1.5 inline-flex items-center gap-1 rounded text-[11px] font-medium ${
              isMaximized
                ? 'bg-control text-primary'
                : 'text-secondary hover:text-primary hover:bg-hover'
            }`}
          >
            {isMaximized ? (
              <>
                <Minimize2Icon className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Esc</span>
              </>
            ) : (
              <Maximize2Icon className="w-3.5 h-3.5" />
            )}
          </button>
        )}
      </div>
    </div>
  );
});
