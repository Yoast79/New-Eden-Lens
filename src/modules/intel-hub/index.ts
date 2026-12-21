import { Radar } from 'lucide-react';
import type { ModuleDefinition } from '@shared/types/module';
import { IntelHubModule } from './IntelHubModule';

export const intelHubModule: ModuleDefinition = {
  id: 'intel-hub',
  name: 'Intel',
  description: 'Combined Local & D-scan intel, Live Chatlog Intel, Killboard, and Standings.',
  category: 'intel',
  icon: Radar,
  requiredEsiScopes: [
    'esi-location.read_location.v1',
    'esi-characters.read_standings.v1',
    'esi-characters.read_contacts.v1',
    'esi-characters.write_contacts.v1',
    'esi-corporations.read_contacts.v1',
    'esi-alliances.read_contacts.v1'
  ],
  acceptedClipboardFormats: ['local', 'dscan'],
  defaultEnabled: true,
  defaultOrder: 2,
  component: IntelHubModule
};
