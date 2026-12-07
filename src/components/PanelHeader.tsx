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
    <div className="h-9 shrink-0 bg-elevated border-b border-subtle px-3 flex items-center justify-between gap-2 select-none">
      <div className="flex items-center gap-2 min-w-0">
        {icon && <span className="text-secondary shrink-0 flex items-center">{icon}</span>}
        <span className="text-[12.5px] font-medium text-primary truncate">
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
            className={`h-6 px-1.5 inline-flex items-center gap-1 rounded text-[11px] font-medium transition-colors duration-100 ${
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
