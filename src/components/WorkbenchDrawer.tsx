import React from 'react';
import { t } from '../i18n';
import { type DrawerTab, useWorkbenchStore } from '../store/useWorkbenchStore';
import {
  ChevronDownIcon,
  ChevronUpIcon,
  EyeIcon,
  FileOutputIcon,
  Maximize2Icon,
  TerminalIcon,
  VariablesIcon,
} from './Icons';
import { StdinPanel } from './StdinPanel';
import { StdoutPanel } from './StdoutPanel';
import { VariableInspector, WatchPanel } from './VariableInspector';

export const WorkbenchDrawer = React.memo(function WorkbenchDrawer({ ioOnly = false }: { ioOnly?: boolean }) {
  const locale = useWorkbenchStore((s) => s.locale);
  const selected = useWorkbenchStore((s) => s.activeDrawerTab);
  const activeDrawerTab = ioOnly && selected !== 'stdout' ? 'stdin' : selected;
  const drawerCollapsed = useWorkbenchStore((s) => s.drawerCollapsed);
  const watchCount = useWorkbenchStore((s) => s.watchExprs.length);
  const setActiveDrawerTab = useWorkbenchStore((s) => s.setActiveDrawerTab);
  const toggleDrawerCollapsed = useWorkbenchStore((s) => s.toggleDrawerCollapsed);
  const toggleMaximize = useWorkbenchStore((s) => s.toggleMaximize);
  const tabRefs = React.useRef<Array<HTMLButtonElement | null>>([]);

  const hasOutput = useWorkbenchStore(s => (s.trace?.steps[s.stepIndex]?.io.stdoutLen ?? 0) > 0);
  const stdin = useWorkbenchStore(s => s.interactiveStdinMode ? s.interactiveBuffer : s.stdin);
  const lastTokenEnd = React.useMemo(() => stdin.trimEnd().length, [stdin]);
  const needsInput = useWorkbenchStore(s => s.trace?.status === 'waiting_for_input' ||
    (s.isStale ? 0 : s.trace?.steps[s.stepIndex]?.io.stdinCharsConsumed ?? 0) < lastTokenEnd);

  const tabs: Array<{
    id: DrawerTab;
    label: string;
    icon: React.ReactNode;
    accent: string;
  }> = [
    {
      id: 'stdin',
      label: t(locale, 'panel.stdin'),
      icon: <TerminalIcon className="w-3.5 h-3.5" />,
      accent: 'var(--accent-run)',
    },
    {
      id: 'stdout',
      label: t(locale, 'panel.stdout'),
      icon: <FileOutputIcon className="w-3.5 h-3.5" />,
      accent: 'var(--accent-run)',
    },
    {
      id: 'variables',
      label: t(locale, 'inspector.title'),
      icon: <VariablesIcon className="w-3.5 h-3.5" />,
      accent: 'var(--accent-warn)',
    },
    {
      id: 'watch',
      label: t(locale, 'inspector.watchTab'),
      icon: <EyeIcon className="w-3.5 h-3.5" />,
      accent: 'var(--accent-primary)',
    },
  ];

  const maximizeTarget =
    activeDrawerTab === 'variables' ? 'inspector' : activeDrawerTab;
  const visibleTabs = ioOnly ? tabs.slice(0, 2) : tabs;
  const onTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft' && event.key !== 'Home' && event.key !== 'End') {
      return;
    }
    event.preventDefault();
    let next = idx;
    if (event.key === 'ArrowRight') next = (idx + 1) % visibleTabs.length;
    else if (event.key === 'ArrowLeft') next = (idx - 1 + visibleTabs.length) % visibleTabs.length;
    else if (event.key === 'Home') next = 0;
    else next = visibleTabs.length - 1;
    const targetTab = visibleTabs[next];
    if (!targetTab) return;
    setActiveDrawerTab(targetTab.id);
    tabRefs.current[next]?.focus();
  };

  return (
    <div className="lc-card h-full min-h-0 flex flex-col bg-panel rounded-lg border border-subtle overflow-hidden">
      <div
        role="tablist"
        aria-label={t(locale, 'panel.workbenchTabs')}
        className="h-9 shrink-0 bg-elevated border-b border-subtle px-2 flex items-center justify-between gap-1 select-none"
      >
        <div className="flex items-center min-w-0 overflow-x-auto">
          {visibleTabs.map((tab, idx) => {
            const isSelected = activeDrawerTab === tab.id;
            const isActive = isSelected && !drawerCollapsed;
            return (
              <React.Fragment key={tab.id}>
                {idx > 0 && (
                  <span
                    className="h-3.5 w-px bg-subtle mx-1 shrink-0"
                    aria-hidden="true"
                  />
                )}
                <button
                  ref={(el) => {
                    tabRefs.current[idx] = el;
                  }}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  tabIndex={isSelected ? 0 : -1}
                  onKeyDown={(event) => onTabKeyDown(event, idx)}
                  onClick={() => setActiveDrawerTab(tab.id)}
                  className={`h-7 px-2 rounded text-[12px] inline-flex items-center gap-1.5 shrink-0 ${
                    isActive
                      ? 'text-primary font-medium'
                      : isSelected && drawerCollapsed
                      ? 'text-primary font-medium hover:bg-hover'
                      : 'text-secondary hover:text-primary hover:bg-hover'
                  }`}
                >
                  <span style={{ color: isActive ? tab.accent : 'var(--text-muted)' }}>
                    {tab.icon}
                  </span>
                  <span>{tab.label}</span>
                  {((tab.id === 'stdout' && hasOutput) || (tab.id === 'stdin' && needsInput)) && (
                    <span
                      title={t(locale, tab.id === 'stdin' ? 'panel.pendingInput' : 'panel.hasOutput')}
                      style={{ backgroundColor: tab.id === 'stdin' ? 'var(--accent-warn)' : 'var(--accent-run)' }}
                      className="w-1.5 h-1.5 rounded-full shrink-0"
                    />
                  )}
                  {tab.id === 'watch' && watchCount > 0 && (
                    <span className="text-[10px] font-mono tabular-nums text-muted">
                      {watchCount}
                    </span>
                  )}
                </button>
              </React.Fragment>
            );
          })}
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={toggleDrawerCollapsed}
            title={t(
              locale,
              drawerCollapsed ? 'panel.expandDrawer' : 'panel.collapseDrawer'
            )}
            aria-label={t(
              locale,
              drawerCollapsed ? 'panel.expandDrawer' : 'panel.collapseDrawer'
            )}
            className="h-7 w-7 flex items-center justify-center rounded text-secondary hover:text-primary hover:bg-hover"
          >
            {drawerCollapsed ? (
              <ChevronUpIcon className="w-3.5 h-3.5" />
            ) : (
              <ChevronDownIcon className="w-3.5 h-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={() => toggleMaximize(maximizeTarget)}
            title={t(locale, 'panel.maximize')}
            aria-label={t(locale, 'panel.maximize')}
            className="h-7 w-7 flex items-center justify-center rounded text-secondary hover:text-primary hover:bg-hover"
          >
            <Maximize2Icon className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Unmount body when collapsed to release DOM nodes and save RAM */}
      {!drawerCollapsed && (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          {activeDrawerTab === 'stdin' && <StdinPanel embedded />}
          {activeDrawerTab === 'stdout' && <StdoutPanel embedded />}
          {activeDrawerTab === 'variables' && <VariableInspector embedded />}
          {activeDrawerTab === 'watch' && <WatchPanel embedded />}
        </div>
      )}
    </div>
  );
});
