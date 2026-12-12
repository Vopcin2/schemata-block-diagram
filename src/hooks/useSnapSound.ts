import { useEffect, useRef } from 'react';
import { useDiagramStore } from '../engine';

let sharedAudioContext: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (sharedAudioContext) return sharedAudioContext;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    sharedAudioContext = new AudioCtx();
    return sharedAudioContext;
  } catch {
    return null;
  }
}

function playTactileSnapClick(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }

    const now = ctx.currentTime;
    const duration = 0.018;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(920, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + duration);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.045, now + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + duration + 0.002);
  } catch {
    // Web Audio may be unavailable or blocked prior to user gesture.
  }
}

export function useSnapSound(): void {
  const lastSnapEventId = useDiagramStore((s) => s.lastSnapEventId);
  const soundEffects = useDiagramStore((s) => s.document.settings.soundEffects);

  const prevSnapIdRef = useRef<number>(lastSnapEventId);
  const lastPlayedAtRef = useRef<number>(0);

  useEffect(() => {
    if (lastSnapEventId <= 0 || lastSnapEventId <= prevSnapIdRef.current) {
      prevSnapIdRef.current = lastSnapEventId;
      return;
    }

    prevSnapIdRef.current = lastSnapEventId;
    if (!soundEffects) return;

    const now = performance.now();
    if (now - lastPlayedAtRef.current < 30) return;
    lastPlayedAtRef.current = now;

    playTactileSnapClick();
  }, [lastSnapEventId, soundEffects]);
}
