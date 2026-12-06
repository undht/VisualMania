import React from 'react';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import { Maximize2Icon, Minimize2Icon } from './Icons';

interface PanelHeaderProps {
  title: React.ReactNode;
  meta?: React.ReactNode;
  rightSlot?: React.ReactNode;
  isMaximized?: boolean;
  onToggleMaximize?: () => void;
}

export const PanelHeader = React.memo(function PanelHeader({
  title,
  meta,
  rightSlot,
  isMaximized = false,
  onToggleMaximize,
}: PanelHeaderProps) {
  const locale = useWorkbenchStore((s) => s.locale);

  return (
    <div className="h-8 shrink-0 bg-elevated border-b border-subtle px-2.5 flex items-center justify-between gap-2 select-none">
      <div className="flex items-center gap-2 min-w-0">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-secondary truncate">
          {title}
        </span>
        {meta && (
          <span className="text-[11px] font-mono text-muted tabular-nums shrink-0">
            {meta}
          </span>
        )}
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        {rightSlot}
        {onToggleMaximize && (
          <button
            type="button"
            onClick={onToggleMaximize}
            title={isMaximized ? t(locale, 'panel.restore') : t(locale, 'panel.maximize')}
            className={`h-5 px-1.5 inline-flex items-center gap-1 rounded border text-[10px] font-medium transition-colors duration-100 ${
              isMaximized
                ? 'border-accent-primary text-accent-primary bg-panel'
                : 'border-subtle text-secondary hover:text-primary hover:border-active bg-panel'
            }`}
          >
            {isMaximized ? (
              <>
                <Minimize2Icon className="w-3 h-3" />
                <span className="hidden sm:inline">Esc</span>
              </>
            ) : (
              <Maximize2Icon className="w-3 h-3" />
            )}
          </button>
        )}
      </div>
    </div>
  );
});
