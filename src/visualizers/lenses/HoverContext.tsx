import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import type { HoveredEntity } from '../structures/types';

export interface HoverContextValue {
  hoveredEntity: HoveredEntity | null;
  setHoveredEntity: (entity: HoveredEntity | null) => void;
  clearHover: () => void;
  isHoveredMatch: (
    structureId?: string,
    indices?: readonly number[],
    nodeId?: string | number,
    range?: readonly [number, number]
  ) => boolean;
}

const DEFAULT_HOVER_VALUE: HoverContextValue = {
  hoveredEntity: null,
  setHoveredEntity: () => {},
  clearHover: () => {},
  isHoveredMatch: () => false,
};

const HoverContext = createContext<HoverContextValue>(DEFAULT_HOVER_VALUE);

function sameNumArray(a?: readonly number[], b?: readonly number[]): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function sameHoveredEntity(a: HoveredEntity | null, b: HoveredEntity | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.structureId === b.structureId &&
    a.frameId === b.frameId &&
    a.nodeId === b.nodeId &&
    sameNumArray(a.indices, b.indices) &&
    sameNumArray(a.range, b.range)
  );
}

export const HoverProvider: React.FC<{
  children: React.ReactNode;
  externalHovered?: HoveredEntity | null;
  onExternalHoverChange?: (entity: HoveredEntity | null) => void;
}> = ({ children, externalHovered, onExternalHoverChange }) => {
  const [internalHovered, setInternalHovered] = useState<HoveredEntity | null>(null);
  const effectiveHovered = externalHovered !== undefined ? externalHovered : internalHovered;

  const setHoveredEntity = useCallback(
    (next: HoveredEntity | null) => {
      if (externalHovered === undefined) {
        setInternalHovered((prev) => (sameHoveredEntity(prev, next) ? prev : next));
      }
      onExternalHoverChange?.(next);
    },
    [externalHovered, onExternalHoverChange]
  );

  const clearHover = useCallback(() => {
    setHoveredEntity(null);
  }, [setHoveredEntity]);

  const isHoveredMatch = useCallback(
    (
      structureId?: string,
      indices?: readonly number[],
      nodeId?: string | number,
      range?: readonly [number, number]
    ): boolean => {
      if (!effectiveHovered) return false;
      if (structureId && effectiveHovered.structureId && effectiveHovered.structureId !== structureId) {
        return false;
      }
      if (nodeId !== undefined && effectiveHovered.nodeId !== undefined) {
        return effectiveHovered.nodeId === nodeId;
      }
      if (indices && effectiveHovered.indices) {
        return sameNumArray(indices, effectiveHovered.indices);
      }
      if (range && effectiveHovered.range) {
        return range[0] === effectiveHovered.range[0] && range[1] === effectiveHovered.range[1];
      }
      if (
        nodeId === undefined &&
        indices === undefined &&
        range === undefined &&
        structureId !== undefined
      ) {
        return effectiveHovered.structureId === structureId;
      }
      return false;
    },
    [effectiveHovered]
  );

  const value = useMemo<HoverContextValue>(
    () => ({
      hoveredEntity: effectiveHovered,
      setHoveredEntity,
      clearHover,
      isHoveredMatch,
    }),
    [effectiveHovered, setHoveredEntity, clearHover, isHoveredMatch]
  );

  return <HoverContext.Provider value={value}>{children}</HoverContext.Provider>;
};

export function useHoverEntity(): HoverContextValue {
  return useContext(HoverContext);
}

export interface LensPrefsState {
  primaryLens: string;
  splitEnabled: boolean;
  secondaryLens: string;
}

export interface StageLensContextValue {
  canSplit: boolean;
  getPrefs: (key: string, defaultPrimary: string, defaultSecondary: string) => LensPrefsState;
  setPrefs: (key: string, patch: Partial<LensPrefsState>, defaultPrimary: string, defaultSecondary: string) => void;
}

const StageLensContext = createContext<StageLensContextValue | null>(null);

export const StageLensProvider: React.FC<{
  canSplit: boolean;
  prefsMap: Record<string, LensPrefsState>;
  onChangePrefs: (key: string, next: LensPrefsState) => void;
  children: React.ReactNode;
}> = ({ canSplit, prefsMap, onChangePrefs, children }) => {
  const getPrefs = useCallback(
    (key: string, defaultPrimary: string, defaultSecondary: string): LensPrefsState =>
      prefsMap[key] ?? {
        primaryLens: defaultPrimary,
        splitEnabled: false,
        secondaryLens: defaultSecondary,
      },
    [prefsMap]
  );

  const setPrefs = useCallback(
    (
      key: string,
      patch: Partial<LensPrefsState>,
      defaultPrimary: string,
      defaultSecondary: string
    ) => {
      const cur = prefsMap[key] ?? {
        primaryLens: defaultPrimary,
        splitEnabled: false,
        secondaryLens: defaultSecondary,
      };
      onChangePrefs(key, { ...cur, ...patch });
    },
    [prefsMap, onChangePrefs]
  );

  const value = useMemo<StageLensContextValue>(
    () => ({ canSplit, getPrefs, setPrefs }),
    [canSplit, getPrefs, setPrefs]
  );

  return <StageLensContext.Provider value={value}>{children}</StageLensContext.Provider>;
};

export function useStructureLens(
  structureKey: string,
  validLensIds: readonly string[],
  defaultPrimary = validLensIds[0] ?? 'default',
  defaultSecondary = validLensIds[1] ?? validLensIds[0] ?? 'default'
) {
  const stageCtx = useContext(StageLensContext);
  const localWide = useSplitViewport(0);
  const [localState, setLocalState] = useState<LensPrefsState>(() => ({
    primaryLens: defaultPrimary,
    splitEnabled: false,
    secondaryLens: defaultSecondary,
  }));

  const raw = stageCtx
    ? stageCtx.getPrefs(structureKey, defaultPrimary, defaultSecondary)
    : localState;

  const primaryLens = validLensIds.includes(raw.primaryLens)
    ? raw.primaryLens
    : defaultPrimary;
  const fallbackSecondary =
    validLensIds.find((id) => id !== primaryLens) ?? primaryLens;
  const secondaryLens =
    validLensIds.includes(raw.secondaryLens) && raw.secondaryLens !== primaryLens
      ? raw.secondaryLens
      : fallbackSecondary;
  const canSplit = (stageCtx ? stageCtx.canSplit : localWide) && validLensIds.length > 1;
  const splitEnabled = canSplit && raw.splitEnabled && secondaryLens !== primaryLens;

  const update = useCallback(
    (patch: Partial<LensPrefsState>) => {
      if (stageCtx) {
        stageCtx.setPrefs(structureKey, patch, defaultPrimary, defaultSecondary);
      } else {
        setLocalState((prev) => ({ ...prev, ...patch }));
      }
    },
    [stageCtx, structureKey, defaultPrimary, defaultSecondary]
  );

  const setPrimaryLens = useCallback(
    (id: string) => {
      update({ primaryLens: id });
    },
    [update]
  );

  const toggleSplit = useCallback(() => {
    update({ splitEnabled: !raw.splitEnabled });
  }, [raw.splitEnabled, update]);

  const setSecondaryLens = useCallback(
    (id: string) => {
      update({ secondaryLens: id });
    },
    [update]
  );

  return {
    primaryLens,
    secondaryLens,
    splitEnabled,
    canSplit,
    setPrimaryLens,
    toggleSplit,
    setSecondaryLens,
  };
}

export function useSplitViewport(pinnedCount = 0): boolean {
  const [wide, setWide] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1280 : false
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => {
      setWide(window.innerWidth >= 1280);
    };
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, []);

  return wide && pinnedCount <= 1;
}
