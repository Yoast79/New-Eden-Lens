import type { ModuleDefinition } from '@shared/types/module';
import { assetsBrowserModule } from './assets-browser';
import { fleetPlannerModule } from './fleet-planner';
import { intelHubModule } from './intel-hub';
import { marketTrackerModule } from './market-tracker';
import { pilotAnalyticsModule } from './pilot-analytics';
import { shipFitterModule } from './ship-fitter';
import { skillPlannerModule } from './skill-planner';
import { structureTimersModule } from './structure-timers';
import { tacticalMapModule } from './tactical-map';
import { miningTrackerModule } from './mining-tracker';
import { farmingTrackerModule } from './farming-tracker';
import { industryCalculatorModule } from './industry-calculator';
import { mailModule } from './mail';
import { planetaryInteractionModule } from './planetary-interaction';
import { calendarModule } from './calendar';

export const MODULE_REGISTRY: readonly ModuleDefinition[] = Object.freeze([
  tacticalMapModule,          // 1. Navigation & Maps
  intelHubModule,             // 2. Intel
  skillPlannerModule,         // 3. Skills & Training
  marketTrackerModule,        // 4. Finance
  farmingTrackerModule,       // 5. Farming Tracker
  pilotAnalyticsModule,       // 6. Statistics
  mailModule,                 // 7. EVE Mail
  calendarModule,             // 8. Calendar
  assetsBrowserModule,        // 9. Assets Browser
  structureTimersModule,      // 10. Structures
  shipFitterModule,           // 11. Ship Fitter
  fleetPlannerModule,         // 12. Fleet Composer
  industryCalculatorModule,   // 13. Industry
  miningTrackerModule,        // 14. Mining
  planetaryInteractionModule  // 15. Planetary Interaction
]);

export function getModuleById(id: string): ModuleDefinition | undefined {
  return MODULE_REGISTRY.find((m) => m.id === id);
}
