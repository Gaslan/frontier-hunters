import { useEffect, useRef, useState, type PointerEvent } from 'react';
import {
  JOYSTICK_DEADZONE,
  JOYSTICK_MAX_RADIUS,
} from '../core/BalanceConfig';
import type { Simulation } from '../core/Simulation';

interface VirtualJoystickProps {
  simulation: Simulation;
}

interface JoystickVisualState {
  active: boolean;
  originX: number;
  originY: number;
  knobX: number;
  knobY: number;
}

const INACTIVE_VISUAL: JoystickVisualState = {
  active: false,
  originX: 0,
  originY: 0,
  knobX: 0,
  knobY: 0,
};

function computeKeyboardVector(keys: ReadonlySet<string>): {
  moveX: number;
  moveY: number;
} {
  let x = 0;
  let y = 0;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) x -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) x += 1;
  if (keys.has('KeyW') || keys.has('ArrowUp')) y -= 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) y += 1;

  const lenSq = x * x + y * y;
  if (lenSq > 1) {
    const invLen = 1 / Math.sqrt(lenSq);
    return { moveX: x * invLen, moveY: y * invLen };
  }
  return { moveX: x, moveY: y };
}

function isMovementKey(code: string): boolean {
  return (
    code === 'KeyW' ||
    code === 'KeyA' ||
    code === 'KeyS' ||
    code === 'KeyD' ||
    code === 'ArrowUp' ||
    code === 'ArrowDown' ||
    code === 'ArrowLeft' ||
    code === 'ArrowRight'
  );
}

export function VirtualJoystick({ simulation }: VirtualJoystickProps) {
  const zoneRef = useRef<HTMLDivElement | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const originRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const pressedKeysRef = useRef<Set<string>>(new Set());

  const [visual, setVisual] = useState<JoystickVisualState>(INACTIVE_VISUAL);

  useEffect(() => {
    const pressedKeys = pressedKeysRef.current;

    const applyKeyboardIfIdle = (): void => {
      if (activePointerIdRef.current !== null) {
        return;
      }
      simulation.setInput(computeKeyboardVector(pressedKeys));
    };

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (!isMovementKey(event.code)) {
        return;
      }
      event.preventDefault();
      pressedKeys.add(event.code);
      applyKeyboardIfIdle();
    };

    const handleKeyUp = (event: KeyboardEvent): void => {
      if (!pressedKeys.delete(event.code)) {
        return;
      }
      applyKeyboardIfIdle();
    };

    const handleBlur = (): void => {
      pressedKeys.clear();
      if (activePointerIdRef.current === null) {
        simulation.setInput({ moveX: 0, moveY: 0 });
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
      pressedKeys.clear();
      simulation.setInput({ moveX: 0, moveY: 0 });
    };
  }, [simulation]);

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (activePointerIdRef.current !== null) {
      return;
    }
    const zone = zoneRef.current;
    if (!zone) {
      return;
    }

    const rect = zone.getBoundingClientRect();
    const localX = event.clientX - rect.left;
    const localY = event.clientY - rect.top;

    activePointerIdRef.current = event.pointerId;
    originRef.current = { x: localX, y: localY };
    event.currentTarget.setPointerCapture(event.pointerId);

    setVisual({
      active: true,
      originX: localX,
      originY: localY,
      knobX: 0,
      knobY: 0,
    });
    simulation.setInput({ moveX: 0, moveY: 0 });
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    if (activePointerIdRef.current !== event.pointerId) {
      return;
    }
    const zone = zoneRef.current;
    if (!zone) {
      return;
    }

    const rect = zone.getBoundingClientRect();
    const dx = event.clientX - rect.left - originRef.current.x;
    const dy = event.clientY - rect.top - originRef.current.y;
    const dist = Math.hypot(dx, dy);

    if (dist <= JOYSTICK_DEADZONE) {
      setVisual({
        active: true,
        originX: originRef.current.x,
        originY: originRef.current.y,
        knobX: dx,
        knobY: dy,
      });
      simulation.setInput({ moveX: 0, moveY: 0 });
      return;
    }

    const clampedDist = Math.min(dist, JOYSTICK_MAX_RADIUS);
    const scale = clampedDist / dist;
    const knobX = dx * scale;
    const knobY = dy * scale;

    setVisual({
      active: true,
      originX: originRef.current.x,
      originY: originRef.current.y,
      knobX,
      knobY,
    });

    simulation.setInput({
      moveX: knobX / JOYSTICK_MAX_RADIUS,
      moveY: knobY / JOYSTICK_MAX_RADIUS,
    });
  };

  const releasePointer = (event: PointerEvent<HTMLDivElement>): void => {
    if (activePointerIdRef.current !== event.pointerId) {
      return;
    }
    activePointerIdRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }

    setVisual(INACTIVE_VISUAL);
    simulation.setInput(computeKeyboardVector(pressedKeysRef.current));
  };

  const ringSize = JOYSTICK_MAX_RADIUS * 2;
  const knobSize = 44;

  return (
    <div
      ref={zoneRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={releasePointer}
      onPointerCancel={releasePointer}
      className="absolute inset-x-0 bottom-0 h-[60%] touch-none select-none"
      aria-label="Sanal joystick kontrol alanı"
    >
      {visual.active && (
        <div
          className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#f2e8cf]/45 bg-[#1a1814]/35 backdrop-blur-[1px]"
          style={{
            left: `${visual.originX}px`,
            top: `${visual.originY}px`,
            width: `${ringSize}px`,
            height: `${ringSize}px`,
          }}
        >
          <div
            className="absolute left-1/2 top-1/2 rounded-full border border-[#f2e8cf]/70 bg-[#a62c2b]/75 shadow-md"
            style={{
              width: `${knobSize}px`,
              height: `${knobSize}px`,
              transform: `translate(calc(-50% + ${visual.knobX}px), calc(-50% + ${visual.knobY}px))`,
            }}
          />
        </div>
      )}
    </div>
  );
}
