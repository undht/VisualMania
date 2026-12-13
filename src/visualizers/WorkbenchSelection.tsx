import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import { HoverProvider, useHoverEntity, type LensPrefsState } from './lenses/HoverContext';
import type { VisualizationSelection } from './structures/types';

const initial: VisualizationSelection = { mode: 'auto', pinnedIds: [], interpretations: {} };
const Selection = createContext<{
  selection: VisualizationSelection;
  update: (next: VisualizationSelection) => void;
  prefs: Record<string, LensPrefsState>;
  changePrefs: (key: string, next: LensPrefsState) => void;
} | null>(null);

export const useWorkbenchSelection = () => useContext(Selection);

function ResetHover() {
  const { clearHover } = useHoverEntity();
  useEffect(() => useWorkbenchStore.subscribe((next, prev) => {
    if (next.trace !== prev.trace || next.stepIndex !== prev.stepIndex ||
        next.maximizedPanel !== prev.maximizedPanel) clearHover();
  }), [clearHover]);
  return null;
}

export function WorkbenchSelection({ children }: { children: ReactNode }) {
  const [selection, update] = useState(initial);
  const [prefs, setPrefs] = useState<Record<string, LensPrefsState>>({});
  const changePrefs = useCallback((key: string, next: LensPrefsState) => {
    setPrefs(prev => ({ ...prev, [key]: next }));
  }, []);
  useEffect(() => useWorkbenchStore.subscribe((next, prev) => {
    if (next.trace !== prev.trace) {
      update(initial);
      setPrefs({});
    }
  }), []);
  const value = useMemo(() => ({ selection, update, prefs, changePrefs }), [selection, prefs, changePrefs]);
  return <Selection.Provider value={value}>
    <HoverProvider><ResetHover />{children}</HoverProvider>
  </Selection.Provider>;
}
