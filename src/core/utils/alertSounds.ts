import type { AlertSoundId } from '@shared/types/modules-data';

export interface AlertSoundOption {
  id: AlertSoundId;
  label: string;
}

export const ALERT_SOUND_OPTIONS: AlertSoundOption[] = [
  { id: 'chime', label: 'Chime' },
  { id: 'chime-high', label: 'High Chime' },
  { id: 'siren', label: 'Siren' },
  { id: 'ping', label: 'Sonar Ping' },
  { id: 'radar', label: 'Radar Sweep' },
  { id: 'alarm', label: 'Red Alarm' },
  { id: 'klaxon', label: 'Klaxon' },
  { id: 'horn', label: 'Fleet Horn' },
  { id: 'double-beep', label: 'Double Beep' },
  { id: 'bell', label: 'Ship Bell' },
  { id: 'alert-pulse', label: 'Alert Pulse' },
  { id: 'subtle-tick', label: 'Subtle Tick' },
  { id: 'tts-male', label: 'TTS Voice (Male)' },
  { id: 'tts-female', label: 'TTS Voice (Female)' },
  { id: 'none', label: 'Silent (None)' }
];

export function isTtsSound(id: AlertSoundId): boolean {
  return id === 'tts-male' || id === 'tts-female';
}

let cachedVoices: SpeechSynthesisVoice[] = [];
if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  cachedVoices = window.speechSynthesis.getVoices();
  window.speechSynthesis.addEventListener?.('voiceschanged', () => {
    cachedVoices = window.speechSynthesis.getVoices();
  });
}

export function speakTts(text: string, gender: 'male' | 'female', volume = 0.7): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text.trim()) return;
  try {
    const utter = new SpeechSynthesisUtterance(text);
    const voices = window.speechSynthesis.getVoices();
    const allVoices = voices.length > 0 ? voices : cachedVoices;
    const enVoices = allVoices.filter((v) => v.lang.toLowerCase().startsWith('en'));
    const pool = enVoices.length > 0 ? enVoices : allVoices;
    const match = pool.find((v) =>
      gender === 'female'
        ? /female|zira|hazel|susan|samantha|victoria|karen|aria|jenny|libby|sonia/i.test(v.name)
        : /male|david|mark|george|daniel|alex|ryan|guy/i.test(v.name)
    );
    if (match) utter.voice = match;
    utter.pitch = gender === 'female' ? 1.25 : 0.85;
    utter.rate = 1.05;
    utter.volume = Math.max(0, Math.min(1, volume));
    window.speechSynthesis.speak(utter);
  } catch {
    // ignore speechSynthesis errors
  }
}

type ToneStep = {
  freq: number;
  endFreq?: number;
  delay: number;
  duration: number;
  type: OscillatorType;
  gainScale?: number;
};

const SOUND_PATTERNS: Record<Exclude<AlertSoundId, 'none' | 'tts-male' | 'tts-female'>, ToneStep[]> = {
  chime: [
    { freq: 880, delay: 0, duration: 0.25, type: 'sine', gainScale: 1 },
    { freq: 1174.66, delay: 0.12, duration: 0.35, type: 'sine', gainScale: 0.85 }
  ],
  'chime-high': [
    { freq: 1046.5, delay: 0, duration: 0.18, type: 'triangle', gainScale: 0.9 },
    { freq: 1318.5, delay: 0.1, duration: 0.18, type: 'triangle', gainScale: 0.9 },
    { freq: 1567.98, delay: 0.2, duration: 0.32, type: 'triangle', gainScale: 0.85 }
  ],
  siren: [
    { freq: 620, endFreq: 960, delay: 0, duration: 0.22, type: 'sawtooth', gainScale: 0.7 },
    { freq: 960, endFreq: 580, delay: 0.22, duration: 0.24, type: 'sawtooth', gainScale: 0.7 }
  ],
  ping: [
    { freq: 1320, endFreq: 1280, delay: 0, duration: 0.28, type: 'sine', gainScale: 0.95 }
  ],
  radar: [
    { freq: 1080, delay: 0, duration: 0.09, type: 'sine', gainScale: 0.85 },
    { freq: 1440, delay: 0.14, duration: 0.24, type: 'sine', gainScale: 0.75 }
  ],
  alarm: [
    { freq: 740, delay: 0, duration: 0.11, type: 'square', gainScale: 0.6 },
    { freq: 740, delay: 0.15, duration: 0.11, type: 'square', gainScale: 0.6 },
    { freq: 740, delay: 0.3, duration: 0.14, type: 'square', gainScale: 0.65 }
  ],
  klaxon: [
    { freq: 440, endFreq: 370, delay: 0, duration: 0.2, type: 'sawtooth', gainScale: 0.75 },
    { freq: 440, endFreq: 370, delay: 0.26, duration: 0.24, type: 'sawtooth', gainScale: 0.75 }
  ],
  horn: [
    { freq: 220, endFreq: 210, delay: 0, duration: 0.48, type: 'sawtooth', gainScale: 0.75 },
    { freq: 330, endFreq: 315, delay: 0, duration: 0.48, type: 'triangle', gainScale: 0.45 }
  ],
  'double-beep': [
    { freq: 980, delay: 0, duration: 0.09, type: 'sine', gainScale: 0.9 },
    { freq: 980, delay: 0.13, duration: 0.09, type: 'sine', gainScale: 0.9 }
  ],
  bell: [
    { freq: 1567.98, delay: 0, duration: 0.5, type: 'sine', gainScale: 0.9 },
    { freq: 2349.32, delay: 0, duration: 0.35, type: 'sine', gainScale: 0.4 }
  ],
  'alert-pulse': [
    { freq: 520, endFreq: 880, delay: 0, duration: 0.15, type: 'triangle', gainScale: 0.9 },
    { freq: 520, endFreq: 1040, delay: 0.18, duration: 0.2, type: 'triangle', gainScale: 0.9 }
  ],
  'subtle-tick': [
    { freq: 1650, endFreq: 900, delay: 0, duration: 0.055, type: 'triangle', gainScale: 0.65 }
  ]
};

let sharedAudioCtx: AudioContext | null = null;

function getSharedAudioContext(): AudioContext | null {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new AudioCtx();
  } else if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

const ALERT_DEDUP_KEY = 'nel:lastAlertSoundKey';

export function shouldPlayDeduplicatedAlert(eventKey: string, windowMs = 2000): boolean {
  if (!eventKey) return true;
  const now = Date.now();
  try {
    const raw = window.localStorage.getItem(ALERT_DEDUP_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { key?: string; at?: number };
      if (parsed.key === eventKey && typeof parsed.at === 'number' && now - parsed.at < windowMs) {
        return false;
      }
    }
    window.localStorage.setItem(ALERT_DEDUP_KEY, JSON.stringify({ key: eventKey, at: now }));
  } catch {
    // ignore storage errors
  }
  return true;
}

export function playAlertSound(soundId: AlertSoundId | undefined, volumePct = 70, ttsText?: string): void {
  if (!soundId || soundId === 'none') return;
  if (volumePct <= 0) return;
  if (soundId === 'tts-male' || soundId === 'tts-female') {
    speakTts(ttsText || 'Alert', soundId === 'tts-female' ? 'female' : 'male', volumePct / 100);
    return;
  }
  try {
    const ctx = getSharedAudioContext();
    if (!ctx) return;
    const masterGain = Math.max(0, Math.min(1, volumePct / 100)) * 0.24;
    const now = ctx.currentTime;
    const steps = SOUND_PATTERNS[soundId] ?? SOUND_PATTERNS.chime;

    for (const step of steps) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = step.type;
      const startAt = now + step.delay;
      const stopAt = startAt + step.duration;
      osc.frequency.setValueAtTime(step.freq, startAt);
      if (step.endFreq !== undefined) {
        osc.frequency.linearRampToValueAtTime(step.endFreq, stopAt);
      }
      const peak = Math.max(0.001, masterGain * (step.gainScale ?? 1));
      gain.gain.setValueAtTime(peak, startAt);
      gain.gain.exponentialRampToValueAtTime(0.001, stopAt);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(startAt);
      osc.stop(stopAt + 0.02);
    }
  } catch {
    // ignore WebAudio errors
  }
}

