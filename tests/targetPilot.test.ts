import { describe, expect, it } from 'vitest';
import {
  formatAutopilotStatus,
  getPilotName,
  resolveTargetPilotId,
  type PilotOption
} from '@/core/utils/targetPilot';

const PILOTS: PilotOption[] = [
  { characterId: 101, characterName: 'Alpha Main' },
  { characterId: 202, characterName: 'Beta Scout' }
];

describe('targetPilot helpers', () => {
  it('resolveTargetPilotId prefers valid selectedCharId, then activeCharacterId, then first pilot', () => {
    expect(resolveTargetPilotId(202, 101, PILOTS)).toBe(202);
    expect(resolveTargetPilotId(null, 101, PILOTS)).toBe(101);
    expect(resolveTargetPilotId(999, 202, PILOTS)).toBe(202);
    expect(resolveTargetPilotId(999, 888, PILOTS)).toBe(101);
    expect(resolveTargetPilotId(null, null, PILOTS)).toBe(101);
    expect(resolveTargetPilotId(101, 202, [])).toBeNull();
  });

  it('getPilotName returns matching character name or null', () => {
    expect(getPilotName(101, PILOTS)).toBe('Alpha Main');
    expect(getPilotName(202, PILOTS)).toBe('Beta Scout');
    expect(getPilotName(999, PILOTS)).toBeNull();
    expect(getPilotName(null, PILOTS)).toBeNull();
  });

  it('formatAutopilotStatus formats destination and waypoint messages with optional pilot name', () => {
    expect(formatAutopilotStatus('destination', 'Deepari', 'Beta Scout')).toBe(
      'Autopilot destination set to Deepari for Beta Scout.'
    );
    expect(formatAutopilotStatus('destination', 'Deepari', null)).toBe(
      'Autopilot destination set to Deepari.'
    );
    expect(formatAutopilotStatus('waypoint', 'Jita', 'Alpha Main')).toBe(
      'Autopilot waypoint added: Jita for Alpha Main.'
    );
    expect(formatAutopilotStatus('waypoint', 'Jita', null)).toBe(
      'Autopilot waypoint added: Jita.'
    );
  });
});
