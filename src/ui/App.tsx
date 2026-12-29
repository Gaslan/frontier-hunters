import { useCallback, useEffect, useRef, useState } from 'react';
import { SoundManager } from '../audio/SoundManager';
import { Simulation } from '../core/Simulation';
import { ThreeApp, type EffectsQuality } from '../render/ThreeApp';
import { LocalSaveManager } from '../storage/LocalSaveManager';
import { clearSavedMinimapFog } from '../storage/MinimapFog';
import { HudOverlay } from './HudOverlay';
import { VirtualJoystick } from './VirtualJoystick';

const EFFECTS_QUALITY_STORAGE_KEY = 'frontier_hunters_effects_quality';

function readInitialEffectsQuality(): EffectsQuality {
  try {
    const saved = window.localStorage.getItem(EFFECTS_QUALITY_STORAGE_KEY);
    return saved === 'low' ? 'low' : 'high';
  } catch {
    return 'high';
  }
}

export function App() {
  const [saveManager] = useState<LocalSaveManager>(() => new LocalSaveManager());
  const [soundManager] = useState<SoundManager>(() => new SoundManager());
  const [simulation, setSimulation] = useState<Simulation>(() => {
    const sim = new Simulation();
    saveManager.loadInto(sim);
    return sim;
  });
  const [sessionId, setSessionId] = useState<number>(0);
  const [isMuted, setIsMuted] = useState<boolean>(() => soundManager.isMuted());
  const [effectsQuality, setEffectsQuality] = useState<EffectsQuality>(() =>
    readInitialEffectsQuality()
  );

  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const threeAppRef = useRef<ThreeApp | null>(null);
  const effectsQualityRef = useRef<EffectsQuality>(effectsQuality);

  useEffect(() => {
    const detachSave = saveManager.attach(simulation);
    return () => {
      detachSave();
    };
  }, [saveManager, simulation]);

  useEffect(() => {
    const detachSound = soundManager.attach(simulation.events, {
      deferLootSound: true,
    });
    return () => {
      detachSound();
    };
  }, [soundManager, simulation]);

  useEffect(() => {
    return () => {
      soundManager.destroy();
    };
  }, [soundManager]);

  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) {
      return;
    }

    const threeApp = new ThreeApp(
      host,
      simulation,
      effectsQualityRef.current,
      () => {
        soundManager.playLootCollected();
      }
    );
    threeAppRef.current = threeApp;

    return () => {
      threeAppRef.current = null;
      threeApp.destroy();
    };
  }, [simulation, soundManager]);

  const handleToggleMute = useCallback(() => {
    soundManager.unlock();
    const nextMuted = soundManager.toggleMute();
    setIsMuted(nextMuted);
  }, [soundManager]);

  const handleToggleEffectsQuality = useCallback(() => {
    setEffectsQuality((prev) => {
      const next: EffectsQuality = prev === 'high' ? 'low' : 'high';
      effectsQualityRef.current = next;
      threeAppRef.current?.setHighQuality(next === 'high');
      try {
        window.localStorage.setItem(EFFECTS_QUALITY_STORAGE_KEY, next);
      } catch {
        // Ignore storage restrictions.
      }
      return next;
    });
  }, []);

  const handlePausedChange = useCallback((paused: boolean) => {
    threeAppRef.current?.setPaused(paused);
  }, []);

  const getPendingVisualRewards = useCallback(
    () => threeAppRef.current?.getPendingVisualRewards() ?? null,
    []
  );

  const handleResetProgress = useCallback(() => {
    saveManager.detach();
    saveManager.clear();
    clearSavedMinimapFog();
    threeAppRef.current?.setPaused(false);
    setSimulation(new Simulation());
    setSessionId((prev) => prev + 1);
  }, [saveManager]);

  return (
    <main className="flex h-[100dvh] w-[100dvw] items-center justify-center bg-[#161512]">
      <div className="game-frame relative overflow-hidden bg-[#26251f] shadow-2xl sm:rounded-xl sm:border sm:border-[#f2e8cf]/15">
        <div ref={canvasHostRef} className="absolute inset-0" />
        <VirtualJoystick key={sessionId} simulation={simulation} />
        <HudOverlay
          key={sessionId}
          simulation={simulation}
          isMuted={isMuted}
          onToggleMute={handleToggleMute}
          effectsQuality={effectsQuality}
          onToggleEffectsQuality={handleToggleEffectsQuality}
          onPausedChange={handlePausedChange}
          getPendingVisualRewards={getPendingVisualRewards}
          onResetProgress={import.meta.env.DEV ? handleResetProgress : undefined}
        />
      </div>
    </main>
  );
}
