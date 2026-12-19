import type { CommunicationDto, MailHeaderDto } from '@shared/types/modules-data';
import { speakTts } from '@/core/utils/alertSounds';

export type MailSoundId =
  | 'aura-ping'
  | 'concord-chime'
  | 'envelope-drop'
  | 'crystal-note'
  | 'neocom-pop'
  | 'tts-male'
  | 'tts-female';

export const MAIL_SOUND_OPTIONS: Array<{ id: MailSoundId; label: string }> = [
  { id: 'aura-ping', label: 'Aura Soft Ping' },
  { id: 'concord-chime', label: 'CONCORD Dispatch' },
  { id: 'envelope-drop', label: 'Mail Drop' },
  { id: 'crystal-note', label: 'Crystal Note' },
  { id: 'neocom-pop', label: 'Neocom Pop' },
  { id: 'tts-male', label: 'TTS Voice (Male)' },
  { id: 'tts-female', label: 'TTS Voice (Female)' }
];

export type CommCategoryKey =
  | 'agents'
  | 'bills'
  | 'bounties'
  | 'clones'
  | 'contacts'
  | 'contracts'
  | 'corporate'
  | 'expertSystems'
  | 'factionWarfare'
  | 'insurance'
  | 'insurgencies'
  | 'killReports'
  | 'miscellaneous'
  | 'moonMining'
  | 'old'
  | 'seasonalChallenges'
  | 'sovereignty'
  | 'structures'
  | 'war';

export const COMM_CATEGORY_LIST: Array<{ key: CommCategoryKey; label: string }> = [
  { key: 'agents', label: 'Agents' },
  { key: 'bills', label: 'Bills' },
  { key: 'bounties', label: 'Bounties & ESS' },
  { key: 'clones', label: 'Clone Activation' },
  { key: 'contacts', label: 'Contacts' },
  { key: 'contracts', label: 'Contracts' },
  { key: 'corporate', label: 'Corporate' },
  { key: 'expertSystems', label: 'Expert System Expired' },
  { key: 'factionWarfare', label: 'Faction Warfare' },
  { key: 'insurance', label: 'Insurance' },
  { key: 'insurgencies', label: 'Insurgencies' },
  { key: 'killReports', label: 'Kill Reports (Victim / Final Blow)' },
  { key: 'miscellaneous', label: 'Miscellaneous' },
  { key: 'moonMining', label: 'Moon Mining' },
  { key: 'old', label: 'Old' },
  { key: 'seasonalChallenges', label: 'Seasonal Challenge Completed' },
  { key: 'sovereignty', label: 'Sovereignty' },
  { key: 'structures', label: 'Structures' },
  { key: 'war', label: 'War' }
];

export interface MailNotificationSettings {
  desktopEnabled: boolean;
  soundEnabled: boolean;
  soundId: MailSoundId;
  soundVolume: number; // 0.0 - 1.0
  sidebarMailDot: boolean;
  sidebarCommDot: boolean;
  mailCategories: {
    allMails: boolean;
    inbox: boolean;
    sent: boolean;
    corp: boolean;
    alliance: boolean;
    mailingList: boolean;
  };
  commCategories: Record<'allComms' | CommCategoryKey, boolean>;
}

const NOTIF_SETTINGS_KEY = 'nel:mail-notification-settings:v3';
const LOCAL_READ_COMM_KEY = 'nel:comm-local-read:v1';
const LOCAL_READ_MAIL_KEY = 'nel:mail-local-read:v1';
const LOCAL_TRASH_MAIL_KEY = 'nel:mail-local-trash:v1';
const LOCAL_DELETED_COMM_KEY = 'nel:comm-local-deleted:v1';

export const DEFAULT_MAIL_NOTIFICATION_SETTINGS: MailNotificationSettings = {
  desktopEnabled: true,
  soundEnabled: true,
  soundId: 'aura-ping',
  soundVolume: 0.6,
  sidebarMailDot: true,
  sidebarCommDot: true,
  mailCategories: {
    allMails: true,
    inbox: true,
    sent: true,
    corp: true,
    alliance: true,
    mailingList: true
  },
  commCategories: {
    allComms: true,
    agents: true,
    bills: true,
    bounties: true,
    clones: true,
    contacts: true,
    contracts: true,
    corporate: true,
    expertSystems: true,
    factionWarfare: true,
    insurance: true,
    insurgencies: true,
    killReports: true,
    miscellaneous: true,
    moonMining: true,
    old: true,
    seasonalChallenges: true,
    sovereignty: true,
    structures: true,
    war: true
  }
};

export function loadMailNotificationSettings(): MailNotificationSettings {
  try {
    const raw = window.localStorage.getItem(NOTIF_SETTINGS_KEY);
    if (!raw) return DEFAULT_MAIL_NOTIFICATION_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<MailNotificationSettings>;
    return {
      desktopEnabled: parsed.desktopEnabled ?? true,
      soundEnabled: parsed.soundEnabled ?? true,
      soundId: parsed.soundId ?? 'aura-ping',
      soundVolume:
        typeof parsed.soundVolume === 'number'
          ? Math.min(1, Math.max(0, parsed.soundVolume))
          : 0.6,
      sidebarMailDot: parsed.sidebarMailDot ?? true,
      sidebarCommDot: parsed.sidebarCommDot ?? true,
      mailCategories: {
        ...DEFAULT_MAIL_NOTIFICATION_SETTINGS.mailCategories,
        ...(parsed.mailCategories ?? {})
      },
      commCategories: {
        ...DEFAULT_MAIL_NOTIFICATION_SETTINGS.commCategories,
        ...(parsed.commCategories ?? {})
      }
    };
  } catch {
    return DEFAULT_MAIL_NOTIFICATION_SETTINGS;
  }
}

export function saveMailNotificationSettings(settings: MailNotificationSettings): void {
  try {
    window.localStorage.setItem(NOTIF_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
  window.dispatchEvent(new CustomEvent('nel:mail-notif-settings'));
}

export function commKey(c: Pick<CommunicationDto, 'characterId' | 'notificationId'>): string {
  return `${c.characterId}:${c.notificationId}`;
}

export function mailItemKey(h: Pick<MailHeaderDto, 'characterId' | 'mailId'>): string {
  return `${h.characterId}:${h.mailId}`;
}

export function loadLocalReadMailKeys(): Set<string> {
  try {
    const raw = window.localStorage.getItem(LOCAL_READ_MAIL_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw) as string[];
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

export function saveLocalReadMailKeys(keys: Set<string>): void {
  try {
    const arr = Array.from(keys).slice(-10000);
    window.localStorage.setItem(LOCAL_READ_MAIL_KEY, JSON.stringify(arr));
  } catch {
    // ignore storage errors
  }
}

export function loadLocalReadCommKeys(): Set<string> {
  try {
    const raw = window.localStorage.getItem(LOCAL_READ_COMM_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw) as string[];
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

export function saveLocalReadCommKeys(keys: Set<string>): void {
  try {
    const arr = Array.from(keys).slice(-10000);
    window.localStorage.setItem(LOCAL_READ_COMM_KEY, JSON.stringify(arr));
  } catch {
    // ignore storage errors
  }
}

export function loadLocalTrashMailKeys(): Set<string> {
  try {
    const raw = window.localStorage.getItem(LOCAL_TRASH_MAIL_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw) as string[];
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

export function saveLocalTrashMailKeys(keys: Set<string>): void {
  try {
    const arr = Array.from(keys).slice(-2000);
    window.localStorage.setItem(LOCAL_TRASH_MAIL_KEY, JSON.stringify(arr));
  } catch {
    // ignore storage errors
  }
}

export function loadLocalDeletedCommKeys(): Set<string> {
  try {
    const raw = window.localStorage.getItem(LOCAL_DELETED_COMM_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw) as string[];
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

export function saveLocalDeletedCommKeys(keys: Set<string>): void {
  try {
    const arr = Array.from(keys).slice(-2000);
    window.localStorage.setItem(LOCAL_DELETED_COMM_KEY, JSON.stringify(arr));
  } catch {
    // ignore storage errors
  }
}

export function getMailCategoryForNotif(
  h: MailHeaderDto
): 'inbox' | 'sent' | 'corp' | 'alliance' | 'mailingList' {
  if (h.fromId === h.characterId) return 'sent';
  const recipientTypes = new Set(h.recipients.map((r) => r.recipientType));
  if (h.fromType === 'alliance' || recipientTypes.has('alliance') || h.labels.includes(8)) {
    return 'alliance';
  }
  if (
    (h.fromType === 'corporation' && h.fromId >= 2_000_000) ||
    recipientTypes.has('corporation') ||
    h.labels.includes(4)
  ) {
    return 'corp';
  }
  if (h.fromType === 'mailing_list' || recipientTypes.has('mailing_list')) {
    return 'mailingList';
  }
  return 'inbox';
}

export function isMailNotifEnabled(h: MailHeaderDto, s: MailNotificationSettings): boolean {
  if (!s.mailCategories.allMails) return false;
  const cat = getMailCategoryForNotif(h);
  return s.mailCategories[cat];
}

export function getCommCategoryForNotif(n: CommunicationDto): CommCategoryKey {
  const t = `${n.type} ${n.title}`.toLowerCase();
  if (t.includes('locate') || t.includes('agent') || t.includes('mission') || t.includes('storyline')) {
    return 'agents';
  }
  if (t.includes('bill')) {
    return 'bills';
  }
  if (t.includes('contact') || t.includes('buddy') || t.includes('standing')) {
    return 'contacts';
  }
  if (t.includes('facwar') || t.includes('factionwar') || t.includes('fw')) {
    return 'factionWarfare';
  }
  if (t.includes('insurance')) {
    return 'insurance';
  }
  if (
    t.includes('insurgenc') ||
    t.includes('corruption') ||
    t.includes('suppression') ||
    t.includes('pirate')
  ) {
    return 'insurgencies';
  }
  if (t.includes('sov') || t.includes('entosis') || t.includes('tcu') || t.includes('ihub')) {
    return 'sovereignty';
  }
  if (
    t.includes('structure') ||
    t.includes('moonmining') ||
    t.includes('tower') ||
    t.includes('orbital') ||
    t.includes('skyhook') ||
    t.includes('mercenaryden') ||
    t.includes('siphon')
  ) {
    return 'structures';
  }
  if (t.includes('war') || t.includes('surrender')) {
    return 'war';
  }
  if (
    t.includes('corp') ||
    t.includes('alliance') ||
    t.includes('dividend') ||
    t.includes('role') ||
    t.includes('application')
  ) {
    return 'corporate';
  }
  if (t.includes('old')) {
    return 'old';
  }
  return 'miscellaneous';
}

export function isCommNotifEnabled(n: CommunicationDto, s: MailNotificationSettings): boolean {
  if (!s.commCategories.allComms) return false;
  const cat = getCommCategoryForNotif(n);
  return s.commCategories[cat];
}

type MailTone = { freq: number; delay: number; duration: number; type: OscillatorType; scale?: number };

const MAIL_SOUND_PATTERNS: Record<Exclude<MailSoundId, 'tts-male' | 'tts-female'>, MailTone[]> = {
  'aura-ping': [
    { freq: 523.25, delay: 0, duration: 0.14, type: 'sine', scale: 0.9 },
    { freq: 659.25, delay: 0.1, duration: 0.22, type: 'sine', scale: 1.0 }
  ],
  'concord-chime': [
    { freq: 440, delay: 0, duration: 0.12, type: 'triangle', scale: 0.85 },
    { freq: 554.37, delay: 0.09, duration: 0.12, type: 'triangle', scale: 0.9 },
    { freq: 659.25, delay: 0.18, duration: 0.24, type: 'triangle', scale: 1.0 }
  ],
  'envelope-drop': [
    { freq: 783.99, delay: 0, duration: 0.11, type: 'sine', scale: 0.9 },
    { freq: 587.33, delay: 0.1, duration: 0.18, type: 'sine', scale: 0.85 }
  ],
  'crystal-note': [
    { freq: 987.77, delay: 0, duration: 0.28, type: 'sine', scale: 0.85 }
  ],
  'neocom-pop': [
    { freq: 698.46, delay: 0, duration: 0.06, type: 'triangle', scale: 0.85 },
    { freq: 932.33, delay: 0.06, duration: 0.12, type: 'triangle', scale: 0.9 }
  ]
};

export function playMailNotificationSound(soundId: MailSoundId, volume = 0.6, ttsText?: string): void {
  if (soundId === 'tts-male' || soundId === 'tts-female') {
    speakTts(ttsText || 'New EVE Mail', soundId === 'tts-female' ? 'female' : 'male', volume);
    return;
  }
  try {
    const clampedVol = Math.min(1, Math.max(0, volume));
    if (clampedVol <= 0.001) return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const pattern = MAIL_SOUND_PATTERNS[soundId] ?? MAIL_SOUND_PATTERNS['aura-ping'];
    let maxEnd = 0;

    for (const step of pattern) {
      const start = now + step.delay;
      const end = start + step.duration;
      if (end > maxEnd) maxEnd = end;

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = step.type;
      osc.frequency.setValueAtTime(step.freq, start);
      const peak = Math.max(0.002, 0.16 * clampedVol * (step.scale ?? 1));
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(peak, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, end);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(end + 0.01);
    }

    window.setTimeout(() => void ctx.close().catch(() => {}), (maxEnd - now + 0.15) * 1000);
  } catch {
    // ignore audio errors
  }
}
