import React, { useEffect, useState } from 'react';

export type CatPose =
  | 'idle'
  | 'celebrate'
  | 'happy'
  | 'alert'
  | 'wrong'
  | 'thinking'
  | 'talk'
  | 'sleepy'
  | 'crouch'
  | 'jump'
  | 'land';

interface OieCatMascotProps {
  size?: number;
  pose?: CatPose;
  facing?: 'right' | 'left';
  headOnly?: boolean;
  className?: string;
}

const HEAD_OUT = 'M2 0h1v1h-1zM16 0h1v1h-1zM1 1h1v1h-1zM3 1h1v1h-1zM15 1h1v1h-1zM17 1h1v1h-1zM1 2h1v1h-1zM4 2h1v1h-1zM14 2h1v1h-1zM17 2h1v1h-1zM1 3h1v1h-1zM5 3h9v1h-9zM17 3h1v1h-1zM1 4h1v1h-1zM17 4h1v1h-1zM1 5h1v1h-1zM17 5h1v1h-1zM1 6h1v1h-1zM17 6h1v1h-1zM1 7h1v1h-1zM17 7h1v1h-1zM0 8h2v1h-2zM17 8h2v1h-2zM1 9h1v1h-1zM17 9h1v1h-1zM0 10h2v1h-2zM17 10h2v1h-2zM1 11h1v1h-1zM17 11h1v1h-1zM2 12h1v1h-1zM16 12h1v1h-1z';
const HEAD_FILL = 'M2 1h1v1h-1zM16 1h1v1h-1zM2 2h2v1h-2zM15 2h2v1h-2zM2 3h3v1h-3zM14 3h3v1h-3zM2 4h15v1h-15zM2 5h15v1h-15zM2 6h15v1h-15zM2 7h15v1h-15zM2 8h15v1h-15zM2 9h15v1h-15zM2 10h15v1h-15zM2 11h15v1h-15zM3 12h13v1h-13z';
const CHIN_OUT = 'M3 13h13v1h-13z';
const NECK_OVERLAP = 'M5 12h9v1h-9z';
const BODY_OUT = 'M3 13h2v1h-2zM14 13h2v1h-2zM3 14h1v1h-1zM15 14h1v1h-1zM3 15h1v1h-1zM15 15h1v1h-1zM2 16h1v1h-1zM16 16h1v1h-1zM2 17h1v1h-1zM4 17h1v1h-1zM7 17h1v1h-1zM11 17h1v1h-1zM14 17h1v1h-1zM1 18h1v1h-1zM4 18h1v1h-1zM7 18h1v1h-1zM11 18h1v1h-1zM14 18h1v1h-1zM1 19h4v1h-4zM7 19h5v1h-5zM14 19h4v1h-4zM4 20h4v1h-4zM11 20h4v1h-4z';
const BODY_FILL = 'M5 13h9v1h-9zM4 14h11v1h-11zM4 15h11v1h-11zM3 16h13v1h-13zM3 17h1v1h-1zM5 17h2v1h-2zM8 17h3v1h-3zM12 17h2v1h-2zM15 17h2v1h-2zM2 18h2v1h-2zM5 18h2v1h-2zM8 18h3v1h-3zM12 18h2v1h-2zM15 18h2v1h-2zM5 19h2v1h-2zM12 19h2v1h-2z';
const JUMP_OUT = 'M3 13h2v1h-2zM14 13h2v1h-2zM3 14h1v1h-1zM15 14h1v1h-1zM2 15h1v1h-1zM16 15h1v1h-1zM1 16h1v1h-1zM4 16h1v1h-1zM14 16h1v1h-1zM17 16h1v1h-1zM1 17h1v1h-1zM4 17h1v1h-1zM7 17h5v1h-5zM14 17h1v1h-1zM17 17h1v1h-1zM2 18h2v1h-2zM5 18h2v1h-2zM12 18h2v1h-2zM15 18h2v1h-2z';
const JUMP_FILL = 'M5 13h9v1h-9zM4 14h11v1h-11zM3 15h13v1h-13zM2 16h2v1h-2zM5 16h9v1h-9zM15 16h2v1h-2zM2 17h2v1h-2zM5 17h2v1h-2zM12 17h2v1h-2zM15 17h2v1h-2z';
const TAIL_OUT = 'M19 13h1v1h-1zM18 14h1v1h-1zM20 14h1v1h-1zM18 15h1v1h-1zM20 15h1v1h-1zM17 16h1v1h-1zM20 16h1v1h-1zM19 17h1v1h-1zM17 18h2v1h-2z';
const TAIL_FILL = 'M19 14h1v1h-1zM19 15h1v1h-1zM18 16h2v1h-2zM17 17h2v1h-2z';

// Strictly integer pixel coordinates (no sub-pixel 0.55 rects and no scaleY breathing warping)
const EYES_NORMAL = 'M4 7h2v1h-2zM13 7h2v1h-2zM4 8h2v1h-2zM13 8h2v1h-2z';
const EYES_BLINK = 'M4 8h2v1h-2zM13 8h2v1h-2z';
const EYES_CELEBRATE = 'M4 6h1v1h-1zM14 6h1v1h-1zM5 7h1v1h-1zM13 7h1v1h-1zM4 8h1v1h-1zM14 8h1v1h-1z'; // > <
const EYES_HAPPY = 'M4 7h2v1h-2zM13 7h2v1h-2zM3 8h1v1h-1zM6 8h1v1h-1zM12 8h1v1h-1zM15 8h1v1h-1z';         // ^ ^
const EYES_ALERT = 'M4 6h2v1h-2zM13 6h2v1h-2zM4 7h2v1h-2zM13 7h2v1h-2zM4 8h2v1h-2zM13 8h2v1h-2z';
const EYES_ALERT_WHITE = 'M4 6h1v1h-1zM13 6h1v1h-1z';
const EYES_WRONG = 'M4 7h3v1h-3zM13 7h2v1h-2zM13 8h2v1h-2z';
const EYES_THINKING = 'M5 6h2v1h-2zM14 6h2v1h-2zM5 7h2v1h-2zM14 7h2v1h-2z';
const EYES_SLEEPY = 'M4 8h2v1h-2zM13 8h2v1h-2z';

const MOUTH_NORMAL = 'M7 9h1v1h-1zM9 9h1v1h-1zM11 9h1v1h-1zM8 10h1v1h-1zM10 10h1v1h-1z';
const MOUTH_TALK = 'M7 9h1v1h-1zM9 9h1v1h-1zM11 9h1v1h-1zM8 10h3v1h-3zM9 11h1v1h-1z';
const MOUTH_ALERT = 'M9 9h1v1h-1zM8 10h1v1h-1zM10 10h1v1h-1z';
const MOUTH_FLAT = 'M8 10h3v1h-3z';
const MOUTH_SLEEPY = 'M9 10h1v1h-1z';

export const OieCatMascot = React.memo(function OieCatMascot({
  size = 64,
  pose = 'idle',
  facing = 'right',
  headOnly = false,
  className = '',
}: OieCatMascotProps) {
  const [blinking, setBlinking] = useState(false);
  const [talkOpen, setTalkOpen] = useState(false);

  const canBlink = pose === 'idle' || pose === 'talk' || pose === 'wrong';

  useEffect(() => {
    if (headOnly || !canBlink) {
      setBlinking(false);
      return;
    }
    let alive = true;
    let t1: ReturnType<typeof setTimeout> | null = null;
    let t2: ReturnType<typeof setTimeout> | null = null;
    const schedule = () => {
      const wait = 2900 + Math.random() * 2400;
      t1 = setTimeout(() => {
        if (!alive) return;
        setBlinking(true);
        t2 = setTimeout(() => {
          if (!alive) return;
          setBlinking(false);
          schedule();
        }, 125);
      }, wait);
    };
    schedule();
    return () => {
      alive = false;
      if (t1) clearTimeout(t1);
      if (t2) clearTimeout(t2);
    };
  }, [headOnly, canBlink]);

  useEffect(() => {
    if (pose !== 'talk' || headOnly) {
      setTalkOpen(false);
      return;
    }
    const id = setInterval(() => setTalkOpen((v) => !v), 175);
    const stop = setTimeout(() => {
      clearInterval(id);
      setTalkOpen(false);
    }, 1200);
    return () => {
      clearInterval(id);
      clearTimeout(stop);
    };
  }, [pose, headOnly]);

  const isJump = pose === 'jump';
  let eyesPath = EYES_NORMAL;
  if (pose === 'celebrate') eyesPath = EYES_CELEBRATE;
  else if (pose === 'happy') eyesPath = EYES_HAPPY;
  else if (pose === 'alert') eyesPath = EYES_ALERT;
  else if (pose === 'sleepy') eyesPath = EYES_SLEEPY;
  else if (pose === 'thinking') eyesPath = EYES_THINKING;
  else if (blinking) eyesPath = EYES_BLINK;
  else if (pose === 'wrong') eyesPath = EYES_WRONG;

  let mouthPath = MOUTH_NORMAL;
  if (pose === 'celebrate') mouthPath = MOUTH_TALK;
  else if (pose === 'alert') mouthPath = MOUTH_ALERT;
  else if (pose === 'wrong' || pose === 'thinking') mouthPath = MOUTH_FLAT;
  else if (pose === 'sleepy') mouthPath = MOUTH_SLEEPY;
  else if (talkOpen) mouthPath = MOUTH_TALK;

  const bodyTransform =
    pose === 'crouch'
      ? 'scale(1.08, 0.88) translateY(2px)'
      : pose === 'land'
      ? 'scale(1.06, 0.92) translateY(1px)'
      : pose === 'jump'
      ? 'scale(0.95, 1.06) rotate(-6deg)'
      : 'scale(1, 1)';

  const flip = facing === 'left' ? 'scaleX(-1)' : '';

  if (headOnly) {
    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 19 14"
        width={size}
        height={Math.round((size * 14) / 19)}
        shapeRendering="crispEdges"
        className={className}
        style={{
          filter: 'none',
          display: 'block',
        }}
        aria-hidden="true"
      >
        <path d={HEAD_FILL} fill="#4a4c51" />
        <path d={HEAD_OUT + CHIN_OUT} fill="#2c2e33" />
        <path d={eyesPath} fill="#000000" />
        {pose === 'alert' && <path d={EYES_ALERT_WHITE} fill="#e5e7eb" />}
        <path d={mouthPath} fill="#000000" />
      </svg>
    );
  }

  const tailClass = isJump
    ? 'oie-cat-tail-jump'
    : pose === 'celebrate'
    ? 'oie-cat-tail-fast'
    : pose === 'sleepy'
    ? ''
    : 'oie-cat-tail';

  const outerAnimClass =
    pose === 'celebrate'
      ? 'oie-cat-celebrate-hop'
      : pose === 'alert'
      ? 'oie-cat-alert-nudge'
      : '';

  return (
    <div
      className={`inline-block select-none ${outerAnimClass} ${className}`}
      style={{
        width: size,
        height: size,
        transform: `${flip} ${bodyTransform}`.trim(),
        transformOrigin: '50% 92%',
        transition: 'transform 130ms cubic-bezier(0.22, 1, 0.36, 1)',
      }}
    >
      <style>{`
        @keyframes oieCatTailWag {
          0%, 100% { transform: rotate(-5deg); }
          50% { transform: rotate(8deg); }
        }
        @keyframes oieCatTailFast {
          0%, 100% { transform: rotate(-10deg); }
          50% { transform: rotate(14deg); }
        }
        @keyframes oieCatCelebrateHop {
          0%, 100% { transform: translateY(0px); }
          28% { transform: translateY(-6px); }
          55% { transform: translateY(0px); }
          76% { transform: translateY(-3px); }
        }
        @keyframes oieCatAlertNudge {
          0%, 100% { transform: translateX(0px); }
          25% { transform: translateX(-2px); }
          75% { transform: translateX(2px); }
        }
        .oie-cat-tail {
          transform-origin: 16.5px 17px;
          animation: oieCatTailWag 2.4s ease-in-out infinite;
        }
        .oie-cat-tail-fast {
          transform-origin: 16.5px 17px;
          animation: oieCatTailFast 0.65s ease-in-out infinite;
        }
        .oie-cat-tail-jump {
          transform-origin: 16.5px 17px;
          transform: rotate(22deg);
        }
        .oie-cat-celebrate-hop {
          animation: oieCatCelebrateHop 0.72s ease-out 1;
        }
        .oie-cat-alert-nudge {
          animation: oieCatAlertNudge 0.28s ease-in-out 1;
        }
      `}</style>
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 21 21"
        width={size}
        height={size}
        shapeRendering="crispEdges"
        style={{
          overflow: 'visible',
          filter:
            'drop-shadow(0 2px 4px rgba(0,0,0,0.32))',
        }}
      >
        {/* Cola */}
        <g className={tailClass}>
          <path d={TAIL_FILL} fill="#4a4c51" />
          <path d={TAIL_OUT} fill="#2c2e33" />
        </g>

        {/* Cuerpo + solape interno de cuello para evitar grietas */}
        <g>
          <path d={NECK_OVERLAP} fill="#4a4c51" />
          <path d={isJump ? JUMP_FILL : BODY_FILL} fill="#4a4c51" />
          <path d={isJump ? JUMP_OUT : BODY_OUT} fill="#2c2e33" />
        </g>

        {/* Cabeza solida sin huecos ni distorsion subpixel */}
        <g>
          <path d={HEAD_FILL} fill="#4a4c51" />
          <path d={HEAD_OUT} fill="#2c2e33" />
          <path d={eyesPath} fill="#000000" />
          {pose === 'alert' && <path d={EYES_ALERT_WHITE} fill="#e5e7eb" />}
          <path d={mouthPath} fill="#000000" />
        </g>
      </svg>
    </div>
  );
});
