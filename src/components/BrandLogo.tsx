import React from 'react';

interface BrandLogoProps {
  hideWordmarkOnMobile?: boolean;
}

export const BrandLogo = React.memo(function BrandLogo({
  hideWordmarkOnMobile = false,
}: BrandLogoProps) {
  return (
    <span className="inline-flex items-center gap-2 shrink-0 select-none" aria-label="VisualMania">
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="30 255 940 490"
        className="h-[15px] w-auto shrink-0"
        aria-hidden="true"
      >
        <polygon
          fill="#F67070"
          points="425,260 540,260 675,600 810,260 925,260 965,740 865,740 838,395 718,740 632,740 512,395 485,740 385,740"
        />
        <polygon
          fill="#3B82F6"
          points="35,260 145,260 270,600 395,260 505,260 335,740 205,740"
        />
      </svg>
      <span
        className={`text-[15px] font-bold tracking-tight leading-none ${
          hideWordmarkOnMobile ? 'hidden sm:inline' : 'inline'
        }`}
      >
        <span style={{ color: '#3B82F6' }}>Visual</span>
        <span style={{ color: '#F67070' }}>Mania</span>
      </span>
    </span>
  );
});
