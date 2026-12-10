import React from 'react';
import { OieMascotTour } from '../oie/OieMascotTour';

export interface GuideModalProps {
  open?: boolean;
  locale?: string;
  onClose: () => void;
}

export const GuideModal = React.memo(function GuideModal({
  open = true,
  onClose,
}: GuideModalProps) {
  return <OieMascotTour open={open} onClose={onClose} />;
});

export default GuideModal;
