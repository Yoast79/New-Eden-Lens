import { Shield } from 'lucide-react';
import type { ModuleDefinition } from '@shared/types/module';
import { StandingsModule } from './StandingsModule';

export const standingsModule: ModuleDefinition = {
  id: 'standings',
  name: 'Standings',
  description: 'Player, Corp, Alliance, and In-App standings with notes and EVE contact sync.',
  category: 'intel',
  icon: Shield,
  requiredEsiScopes: [
    'esi-characters.read_contacts.v1',
    'esi-corporations.read_contacts.v1',
    'esi-alliances.read_contacts.v1'
  ],
  acceptedClipboardFormats: [],
  defaultEnabled: true,
  defaultOrder: 17,
  component: StandingsModule
};
