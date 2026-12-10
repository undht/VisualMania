import React from 'react';

export type CatPose = 'idle' | 'crouch' | 'jump' | 'land';

export interface OieCatMascotProps {
  pose?: CatPose;
  size?: number;
  headOnly?: boolean;
  className?: string;
  onClick?: () => void;
  title?: string;
}

export const OieCatMascot = React.memo(function OieCatMascot({
  pose = 'idle',
  size = 44,
  headOnly = false,
  className = '',
  onClick,
  title,
}: OieCatMascotProps) {
  const viewBox = headOnly ? '2 0 15 13' : '0 0 20 22';
  const height = headOnly ? Math.round((size * 13) / 15) : Math.round((size * 22) / 20);

  return (
    <svg
      width={size}
      height={height}
      viewBox={viewBox}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
      aria-label={title}
      className={`oie-cat-svg oie-cat-pose-${pose} ${onClick ? 'cursor-pointer' : ''} ${className}`}
      style={{
        filter: 'drop-shadow(0 1px 1px rgba(0, 0, 0, 0.25))',
        overflow: 'visible',
      }}
    >
      <style>{
        `
        .oie-cat-svg {
          transform-origin: 50% 100%;
          transition: transform 160ms cubic-bezier(0.22, 1, 0.36, 1);
        }
        .oie-cat-pose-idle {
          animation: oieCatContainerBreath 3.2s ease-in-out infinite;
        }
        .oie-cat-pose-crouch {
          transform: translateY(1.2px) scaleX(1.06) scaleY(0.92);
        }
        .oie-cat-pose-jump {
          transform: translateY(-3.5px) scaleX(0.96) scaleY(1.04);
        }
        .oie-cat-pose-land {
          transform: translateY(0.6px) scaleX(1.04) scaleY(0.95);
        }
        .oie-cat-eye {
          transform-origin: center 7.5px;
          animation: oieCatBlink 4.6s ease-in-out infinite;
        }
        .oie-cat-tail {
          transform-origin: 14px 18px;
          animation: oieCatTailSway 2.8s ease-in-out infinite;
        }
        @keyframes oieCatContainerBreath {
          0%, 100% { transform: scaleY(1); }
          50% { transform: scaleY(1.016); }
        }
        @keyframes oieCatBlink {
          0%, 92%, 100% { transform: scaleY(1); }
          95% { transform: scaleY(0.12); }
        }
        @keyframes oieCatTailSway {
          0%, 100% { transform: rotate(0deg); }
          50% { transform: rotate(7deg); }
        }
        `
      }</style>

      {!headOnly && (
        <g className="oie-cat-body">
          {/* Cola */}
          <path
            className="oie-cat-tail"
            d="M14 18c2.4 0 3.8-1.4 3.8-3.4 0-1-.5-1.6-1.2-1.6-.6 0-1 .5-1 1.1 0 .9-.6 1.7-1.6 1.9"
            stroke="#4a4c51"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          {/* Solape interno en el cuello para evitar grietas en cualquier pose */}
          <path d="M5 12h9v1h-9z" fill="#4a4c51" />
          {/* Torso */}
          <rect x="4.5" y="12.5" width="10" height="7" rx="3" fill="#4a4c51" />
          {/* Pecho claro */}
          <ellipse cx="9.5" cy="15.8" rx="2.6" ry="2.5" fill="#d4d7dd" />
          {/* Patas */}
          <rect x="5.4" y="18.2" width="2.5" height="2.4" rx="1" fill="#3a3c41" />
          <rect x="11.1" y="18.2" width="2.5" height="2.4" rx="1" fill="#3a3c41" />
          <rect x="5.6" y="19.6" width="2.1" height="1" rx="0.5" fill="#d4d7dd" />
          <rect x="11.3" y="19.6" width="2.1" height="1" rx="0.5" fill="#d4d7dd" />
        </g>
      )}

      {/* Cabeza (sin translateY independiente) */}
      <g className="oie-cat-head">
        {/* Orejas */}
        <path d="M4.5 5.2L4.8 1.2L8.2 3.8Z" fill="#4a4c51" />
        <path d="M14.5 5.2L14.2 1.2L10.8 3.8Z" fill="#4a4c51" />
        <path d="M5.3 4.4L5.5 2.2L7.3 3.8Z" fill="#d48c99" />
        <path d="M13.7 4.4L13.5 2.2L11.7 3.8Z" fill="#d48c99" />
        {/* Cráneo */}
        <rect x="3.5" y="3.2" width="12" height="9.2" rx="4.4" fill="#4a4c51" />
        {/* Ojos */}
        <rect className="oie-cat-eye" x="6.1" y="6.6" width="1.7" height="2" rx="0.8" fill="#f8fafc" />
        <rect className="oie-cat-eye" x="11.2" y="6.6" width="1.7" height="2" rx="0.8" fill="#f8fafc" />
        <circle className="oie-cat-eye" cx="7.0" cy="7.5" r="0.55" fill="#18181b" />
        <circle className="oie-cat-eye" cx="12.1" cy="7.5" r="0.55" fill="#18181b" />
        {/* Hocico y nariz */}
        <ellipse cx="9.5" cy="9.7" rx="2.1" ry="1.35" fill="#d4d7dd" />
        <path d="M8.9 9.1h1.2l-.6.7z" fill="#e07a8b" />
        {/* Bigotes */}
        <path d="M2.2 8.4l2.1.3M2.2 9.8l2.1-.1M16.8 8.4l-2.1.3M16.8 9.8l-2.1-.1" stroke="#9ca3af" strokeWidth="0.65" strokeLinecap="round" />
      </g>
    </svg>
  );
});
