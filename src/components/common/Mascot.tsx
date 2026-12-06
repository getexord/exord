import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

export type MascotState =
  | "rest"
  | "idle"
  | "pressed"
  | "generating"
  | "thinking"
  | "success"
  | "done"
  | "error";

export interface MascotProps {
  state?: MascotState;
  size?: number;
  className?: string;
  lean?: boolean;
  visible?: boolean;
}

// Prepared SVG path definitions for each state to preserve stroke notches without transforms (d-swap only)
const EYE_LEFT_PATHS = {
  rest: "m 240.53628,247.6872 c -17.35607,-98.25221 -108.46829,-73.96695 -106.72572,7.33423 -5.61357,27.69549 113.05376,16.25862 106.72572,-7.33423 z",
  blink: "m 240.53628,252 c -17,-12 -108,-12 -106.72572,3 -5.6,12 113,12 106.72572,-3 z",
  glance_left: "m 226.53628,247.6872 c -17.35607,-98.25221 -108.46829,-73.96695 -106.72572,7.33423 -5.61357,27.69549 113.05376,16.25862 106.72572,-7.33423 z",
  glance_right: "m 254.53628,247.6872 c -17.35607,-98.25221 -108.46829,-73.96695 -106.72572,7.33423 -5.61357,27.69549 113.05376,16.25862 106.72572,-7.33423 z",
  pressed: "m 240.53628,247.6872 c -17.35607,-118.25221 -108.46829,-93.96695 -106.72572,7.33423 -5.61357,35.69549 113.05376,24.25862 106.72572,-7.33423 z",
  success: "m 133.81,250 c 15,-55 90,-55 106.72,0 c -15,-30 -90,-30 -106.72,0 z",
  error: "m 240.53628,247.6872 c -17.35607,-98.25221 -108.46829,-73.96695 -106.72572,7.33423 -5.61357,27.69549 113.05376,16.25862 106.72572,-7.33423 z",
};

const EYE_RIGHT_PATHS = {
  rest: "m 386.22879,249.59016 c -46.16743,-100.12829 -109.32096,-63.18111 -126.9624,-4.92068 -5.57662,39.92869 135.41564,28.53968 126.9624,4.92068 z",
  blink: "m 386.22879,252 c -46,-12 -109,-12 -126.9624,-2 -5.5,12 135,12 126.9624,2 z",
  glance_left: "m 372.22879,249.59016 c -46.16743,-100.12829 -109.32096,-63.18111 -126.9624,-4.92068 -5.57662,39.92869 135.41564,28.53968 126.9624,4.92068 z",
  glance_right: "m 400.22879,249.59016 c -46.16743,-100.12829 -109.32096,-63.18111 -126.9624,-4.92068 -5.57662,39.92869 135.41564,28.53968 126.9624,4.92068 z",
  pressed: "m 386.22879,249.59016 c -46.16743,-120.12829 -109.32096,-83.18111 -126.9624,-4.92068 -5.57662,47.92869 135.41564,36.53968 126.9624,4.92068 z",
  success: "m 259.27,250 c 15,-55 110,-55 126.96,0 c -15,-30 -110,-30 -126.96,0 z",
  error: "m 386.22879,249.59016 c -46.16743,-100.12829 -109.32096,-63.18111 -126.9624,-4.92068 -5.57662,39.92869 135.41564,28.53968 126.9624,4.92068 z",
};

type RestEyeVariant = "rest" | "blink" | "glance_left" | "glance_right";

export const Mascot: React.FC<MascotProps> = ({
  state = "rest",
  size = 28,
  className = "",
  lean = false,
  visible = true,
}) => {
  const { t } = useTranslation();
  const [restEyeVariant, setRestEyeVariant] = useState<RestEyeVariant>("rest");
  const [generatingStep, setGeneratingStep] = useState<number>(0);
  const [docVisible, setDocVisible] = useState<boolean>(() => {
    return typeof document !== "undefined" ? !document.hidden : true;
  });

  // Stop every loop when the window is hidden
  useEffect(() => {
    if (typeof document === "undefined") return;
    const handleVisibility = () => {
      setDocVisible(!document.hidden);
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  }, []);

  const isAnimated = visible && docVisible;

  const isIdle = state === "idle";
  const isRest = state === "rest" || isIdle;
  const isThinking = state === "generating" || state === "thinking";
  const isDone = state === "success" || state === "done";
  const isError = state === "error";
  const isPressed = state === "pressed";

  useEffect(() => {
    if (!isRest || !isAnimated) {
      setRestEyeVariant("rest");
      return;
    }

    if (
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      setRestEyeVariant("rest");
      return;
    }

    let isMounted = true;
    let timeoutId: ReturnType<typeof setTimeout>;

    const scheduleNext = () => {
      const nextDelay = 3000 + Math.random() * 2000;
      timeoutId = setTimeout(() => {
        if (!isMounted) return;

        if (Math.random() < 0.7) {
          setRestEyeVariant("blink");
          timeoutId = setTimeout(() => {
            if (!isMounted) return;
            setRestEyeVariant("rest");
            scheduleNext();
          }, 150);
        } else {
          const direction: RestEyeVariant = Math.random() < 0.5 ? "glance_left" : "glance_right";
          setRestEyeVariant(direction);
          timeoutId = setTimeout(() => {
            if (!isMounted) return;
            setRestEyeVariant("rest");
            scheduleNext();
          }, 450);
        }
      }, nextDelay);
    };

    scheduleNext();

    return () => {
      isMounted = false;
      clearTimeout(timeoutId);
    };
  }, [isRest, isAnimated]);

  useEffect(() => {
    if (!isThinking || !isAnimated) {
      setGeneratingStep(0);
      return;
    }

    if (
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }

    const interval = setInterval(() => {
      setGeneratingStep((prev) => (prev + 1) % 4);
    }, 240);

    return () => clearInterval(interval);
  }, [isThinking, isAnimated]);

  let leftEyePath = EYE_LEFT_PATHS.rest;
  let rightEyePath = EYE_RIGHT_PATHS.rest;

  if (isRest) {
    leftEyePath = EYE_LEFT_PATHS[restEyeVariant];
    rightEyePath = EYE_RIGHT_PATHS[restEyeVariant];
  } else if (isPressed) {
    leftEyePath = EYE_LEFT_PATHS.pressed;
    rightEyePath = EYE_RIGHT_PATHS.pressed;
  } else if (isThinking) {
    const cycle: RestEyeVariant[] = ["glance_left", "rest", "glance_right", "rest"];
    const currentVariant = cycle[generatingStep];
    leftEyePath = EYE_LEFT_PATHS[currentVariant];
    rightEyePath = EYE_RIGHT_PATHS[currentVariant];
  } else if (isDone) {
    leftEyePath = EYE_LEFT_PATHS.success;
    rightEyePath = EYE_RIGHT_PATHS.success;
  } else if (isError) {
    leftEyePath = EYE_LEFT_PATHS.rest;
    rightEyePath = EYE_RIGHT_PATHS.rest;
  }

  // Base group styling: only transform and opacity on base group
  const baseClassName = [
    isPressed && isAnimated ? "dozy-base-pressed" : "",
    isIdle && isAnimated ? "dozy-base-idle" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const baseStyle: React.CSSProperties = {
    display: "inline",
    transformOrigin: "256px 422px",
    transform: lean && !isError ? "rotate(3.5deg)" : undefined,
    transition: "transform 150ms cubic-bezier(0.2, 0.8, 0.2, 1)",
  };

  if (!visible) {
    return null;
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="78 -8 442 438"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label={t("mascot.name")}
      className={`shrink-0 select-none ${isAnimated ? "dozy-enter" : ""} ${className}`}
      id="svg1"
      version="1.1"
      xmlSpace="preserve"
    >
      <defs id="defs1">
        <style>{`
          /* Popup enter: mascot pops in with overshoot, 180 ms */
          @keyframes dozy-pop-in {
            0% { transform: scale(0.65); opacity: 0; }
            75% { transform: scale(1.08); opacity: 1; }
            100% { transform: scale(1); opacity: 1; }
          }
          .dozy-enter {
            transform-origin: center center;
            animation: dozy-pop-in 180ms cubic-bezier(0.2, 0.8, 0.2, 1) 1;
          }

          /* Done: sparkle flashes once, 600 ms */
          @keyframes dozy-sparkle-flash {
            0% { transform: scale(1); opacity: 1; }
            35% { transform: scale(1.35); opacity: 0.95; }
            70% { transform: scale(0.95); opacity: 0.7; }
            100% { transform: scale(1); opacity: 1; }
          }
          .dozy-sparkle-active {
            transform-origin: 422px 88px;
            animation: dozy-sparkle-flash 600ms cubic-bezier(0.2, 0.8, 0.2, 1) 1;
          }

          /* Error: gentle dizzy wobble alternating between -4deg and +4deg with tiny horizontal shift (~500ms), settling on -3deg */
          @keyframes dozy-head-wobble {
            0% {
              transform: rotate(0deg) translateX(0);
            }
            18% {
              transform: rotate(-4deg) translateX(-3px);
            }
            38% {
              transform: rotate(4deg) translateX(3px);
            }
            58% {
              transform: rotate(-3.5deg) translateX(-2px);
            }
            78% {
              transform: rotate(1.5deg) translateX(1px);
            }
            90% {
              transform: rotate(-3.2deg) translateX(-0.5px);
            }
            100% {
              transform: rotate(-3deg) translateX(0);
            }
          }
          .dozy-wobble-error {
            transform-origin: 256px 422px;
            animation: dozy-head-wobble 500ms cubic-bezier(0.25, 0.1, 0.25, 1) forwards;
          }

          /* Error accent: coral alert badge pops in with bouncy scale transition */
          @keyframes dozy-badge-pop {
            0% {
              transform: scale(0);
              opacity: 0;
            }
            65% {
              transform: scale(1.18);
              opacity: 1;
            }
            85% {
              transform: scale(0.94);
              opacity: 1;
            }
            100% {
              transform: scale(1);
              opacity: 1;
            }
          }
          .dozy-badge-animated {
            transform-origin: 422px 88px;
            animation: dozy-badge-pop 420ms cubic-bezier(0.175, 0.885, 0.32, 1.275) 100ms forwards;
            opacity: 0;
          }

          /* Ground shadow sync wobble: compresses/stretches in sync with wobble */
          @keyframes dozy-shadow-wobble {
            0% {
              transform: scaleX(1) translateX(0);
            }
            18% {
              transform: scaleX(0.88) translateX(-3px);
            }
            38% {
              transform: scaleX(0.88) translateX(3px);
            }
            58% {
              transform: scaleX(0.92) translateX(-2px);
            }
            78% {
              transform: scaleX(0.96) translateX(1px);
            }
            90% {
              transform: scaleX(0.94) translateX(-0.5px);
            }
            100% {
              transform: scaleX(0.93) translateX(-1px);
            }
          }
          .dozy-ground-shadow {
            transform-origin: center center;
            animation: dozy-shadow-wobble 500ms cubic-bezier(0.25, 0.1, 0.25, 1) forwards;
          }

          /* Hotkey pressed: base does one small bounce under 300 ms (240 ms) */
          @keyframes dozy-base-bounce {
            0% { transform: scale(1, 1); }
            35% { transform: scale(1.05, 0.92) translateY(3px); }
            65% { transform: scale(0.97, 1.03) translateY(-4px); }
            85% { transform: scale(1.01, 0.99) translateY(1px); }
            100% { transform: scale(1, 1) translateY(0); }
          }
          .dozy-base-pressed {
            transform-origin: 256px 422px;
            animation: dozy-base-bounce 240ms cubic-bezier(0.2, 0.8, 0.2, 1) 1;
          }

          /* Idle: base breathes with a 3 s loop, scale between 1 and 1.02, transform on base only, off under reduced motion */
          @keyframes dozy-base-breathe {
            0%, 100% { transform: scale(1, 1); }
            50% { transform: scale(1.02, 1.02); }
          }
          .dozy-base-idle {
            transform-origin: 256px 422px;
            animation: dozy-base-breathe 3000ms ease-in-out infinite;
          }

          @media (prefers-reduced-motion: reduce) {
            .dozy-enter,
            .dozy-sparkle-active,
            .dozy-base-pressed,
            .dozy-base-idle,
            .dozy-wobble-error,
            .dozy-badge-animated,
            .dozy-ground-shadow {
              animation: none !important;
              transition: none !important;
            }
            .dozy-wobble-error {
              transform: none !important;
            }
            .dozy-badge-animated {
              opacity: 1 !important;
              transform: scale(1) !important;
            }
            .dozy-ground-shadow {
              transform: none !important;
            }
          }
        `}</style>
      </defs>

      {/* Head group: when isError, gentle dizzy wobble tilts head and eyes together */}
      <g
        id="head-group"
        className={isError && isAnimated ? "dozy-wobble-error" : ""}
      >
        {/* Base: outer outline and body fill (transform & opacity only) */}
        <g id="base" className={baseClassName} style={baseStyle}>
          <rect
            id="head-outline"
            width="341.56561"
            height="341.56561"
            x="86.585724"
            y="80.509506"
            ry="95.119553"
            opacity="1"
            fill="var(--mascot-outline)"
            stroke="none"
            strokeWidth="3.45889"
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ display: "inline", paintOrder: "markers fill stroke" }}
          />
          <rect
            id="head-fill"
            width="308.54727"
            height="308.54727"
            x="103.0949"
            y="97.018646"
            ry="85.924553"
            opacity="1"
            fill="var(--mascot-body)"
            stroke="none"
            strokeWidth="3.12452"
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ display: "inline", paintOrder: "markers fill stroke" }}
          />
        </g>

        {/* Eyes: notched paths with fixed stroke-dasharray (swapping d only, no transforms) */}
        <g id="eyes" style={{ display: "inline" }}>
          <path
            id="eye-left"
            d={leftEyePath}
            opacity="1"
            fill="var(--mascot-outline)"
            stroke="var(--mascot-outline)"
            strokeWidth="15"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray="75, 15"
            strokeDashoffset="15"
            strokeOpacity="1"
            style={{ display: "inline", paintOrder: "markers fill stroke" }}
          />
          <path
            id="eye-right"
            d={rightEyePath}
            opacity="1"
            fill="var(--mascot-outline)"
            stroke="var(--mascot-outline)"
            strokeWidth="15"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray="75, 15"
            strokeDashoffset="15"
            strokeOpacity="1"
            style={{ display: "inline", paintOrder: "markers fill stroke" }}
          />
        </g>
      </g>

      {/* Sparkle or Error Alert Badge (top-right corner) */}
      {isError ? (
        <g
          id="alert-badge"
          className={isAnimated ? "dozy-badge-animated" : ""}
          style={!isAnimated ? { opacity: 1, transform: "scale(1)" } : undefined}
        >
          {/* Coral / red circular badge */}
          <circle
            cx="422"
            cy="88"
            r="30"
            fill="var(--mascot-badge, #F05252)"
            stroke="var(--surface, #FFFDF8)"
            strokeWidth="5"
            paintOrder="stroke fill"
          />
          {/* Badge exclamation mark (!) */}
          <line
            x1="422"
            y1="73"
            x2="422"
            y2="90"
            stroke="#FFFFFF"
            strokeWidth="6"
            strokeLinecap="round"
          />
          <circle
            cx="422"
            cy="101"
            r="3.5"
            fill="#FFFFFF"
          />
        </g>
      ) : (
        <g
          id="sparkle"
          style={{ display: "inline" }}
          className={isDone && isAnimated ? "dozy-sparkle-active" : ""}
        >
          <path
            id="sparkle-outline"
            d="M 421.89831,4.97512 441.54319,69.17327 507.02610,88.43272 441.54319,107.69217 421.89831,171.89031 402.25343,107.69217 336.77052,88.43272 402.25343,69.17327 Z"
            fill="var(--mascot-outline)"
            fillOpacity="1"
            stroke="var(--mascot-outline)"
            strokeWidth="10"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray="80, 10"
            strokeDashoffset="0"
            strokeOpacity="1"
            style={{ display: "inline" }}
          />
          <path
            id="sparkle-fill"
            d="m 421.89831,46.32434 9.91179,32.39109 33.03930,9.71731 -33.03930,9.71730 -9.91179,32.39109 -9.91179,-32.39109 -33.03928,-9.71730 33.03928,-9.71731 z"
            fill="var(--mascot-spark)"
            fillOpacity="1"
            strokeWidth="3.28772"
            style={{ display: "inline" }}
          />
        </g>
      )}
    </svg>
  );
};

export const MascotWatermark: React.FC<{ className?: string }> = ({ className = "" }) => {
  return (
    <div
      className={`pointer-events-none select-none absolute bottom-0 right-0 overflow-hidden ${className}`}
      aria-hidden="true"
    >
      <svg
        width="220"
        height="220"
        viewBox="78 70 360 360"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="text-[var(--text)] opacity-[0.035] translate-x-8 translate-y-8"
      >
        <rect
          width="320"
          height="320"
          x="98"
          y="90"
          ry="90"
          fill="currentColor"
        />
        <path
          d="m 235,245 c -15,-80 -95,-60 -93,6 -5,22 98,13 93,-6 z"
          fill="var(--surface)"
        />
        <path
          d="m 365,247 c -40,-80 -95,-50 -110,-4 -5,32 118,23 110,4 z"
          fill="var(--surface)"
        />
      </svg>
    </div>
  );
};

export const MascotBadge: React.FC<{ size?: number; className?: string }> = ({
  size = 40,
  className = "",
}) => {
  return (
    <div
      style={{ width: size, height: size }}
      className={`rounded-2xl bg-[var(--butter)] flex items-center justify-center shrink-0 shadow-xs overflow-hidden select-none ${className}`}
      aria-hidden="true"
    >
      <svg
        viewBox="98 90 320 320"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-full"
      >
        <rect
          width="320"
          height="320"
          x="98"
          y="90"
          ry="90"
          fill="var(--butter, #F6D88C)"
        />
        <path
          d="m 235,245 c -15,-80 -95,-60 -93,6 -5,22 98,13 93,-6 z"
          fill="var(--mascot-outline, #28220B)"
        />
        <path
          d="m 365,247 c -40,-80 -95,-50 -110,-4 -5,32 118,23 110,4 z"
          fill="var(--mascot-outline, #28220B)"
        />
      </svg>
    </div>
  );
};


