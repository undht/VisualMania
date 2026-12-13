import type { ReactNode } from 'react';
import type { StructureInterpretation } from '../structures/types';

export interface LensDefinition {
  id: string;
  labelKey: string;
  fallbackLabel: string;
  badge?: string;
}

export interface LensToolbarProps {
  lenses: readonly LensDefinition[];
  activeLensId: string;
  onSelectLens: (lensId: string) => void;
  canSplit?: boolean;
  splitEnabled?: boolean;
  secondaryLensId?: string;
  onToggleSplit?: () => void;
  onSelectSecondaryLens?: (lensId: string) => void;
  interpretationSlot?: ReactNode;
  extraActionsSlot?: ReactNode;
}

export interface InterpretationMenuProps {
  supported: readonly StructureInterpretation[];
  value: StructureInterpretation;
  onChange: (interp: StructureInterpretation) => void;
}
