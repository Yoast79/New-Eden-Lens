import { Swords } from 'lucide-react';
import type { ModuleDefinition } from '@shared/types/module';
import { FarmingTrackerModule } from './FarmingTrackerModule';

export const farmingTrackerModule: ModuleDefinition = {
  id: 'farming-tracker',
  name: 'Farming Tracker',
  category: 'market',
  description: 'Track ratting, mission, incursion, and Abyssal Deadspace ISK/hr, loot, and fun-fact stats.',
  icon: Swords,
  requiredEsiScopes: [],
  component: FarmingTrackerModule
};
