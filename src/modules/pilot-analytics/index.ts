import { Activity } from 'lucide-react';
import type { ModuleDefinition } from '@shared/types/module';
import { PilotAnalyticsModule } from './PilotAnalyticsModule';

export const pilotAnalyticsModule: ModuleDefinition = {
  id: 'pilot-analytics',
  name: 'Statistics',
  description: 'Character wealth, clones & implants, plus Corporation and Alliance details.',
  category: 'character',
  icon: Activity,
  requiredEsiScopes: [
    'esi-wallet.read_character_wallet.v1',
    'esi-assets.read_assets.v1',
    'esi-clones.read_clones.v1',
    'esi-clones.read_implants.v1',
    'esi-location.read_location.v1',
    'esi-location.read_ship_type.v1',
    'esi-skills.read_skills.v1',
    'esi-skills.read_skillqueue.v1',
    'esi-corporations.read_corporation_membership.v1',
    'esi-wallet.read_corporation_wallets.v1'
  ],
  acceptedClipboardFormats: [],
  defaultEnabled: true,
  defaultOrder: 8,
  component: PilotAnalyticsModule
};

