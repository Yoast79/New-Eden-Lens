import type { ModuleDefinition } from '@shared/types/module';
import { assetsBrowserModule } from './assets-browser';
import { fleetPlannerModule } from './fleet-planner';
import { killboardModule } from './killboard';
import { localIntelModule } from './local-intel';
import { marketTrackerModule } from './market-tracker';
import { intelTrackerModule } from './intel-tracker';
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
import { standingsModule } from './standings';

export const MODULE_REGISTRY: readonly ModuleDefinition[] = Object.freeze([
  tacticalMapModule,          // 1. Navigation & Maps
  localIntelModule,           // 2. Local & D-scan
  intelTrackerModule,         // 3. Chat Log Intel
  killboardModule,            // 4. Killboard
  standingsModule,            // 5. Standings
  skillPlannerModule,         // 6. Skills & Training
  marketTrackerModule,
  farmingTrackerModule,        // 7. Finance
  pilotAnalyticsModule,       // 8. Statistics
  mailModule,                 // 9. Eve Mail
  calendarModule,             // 10. Calendar
  assetsBrowserModule,        // 11. Asset Browser
  structureTimersModule,      // 12. Structures
  shipFitterModule,           // 13. Ship Fitter
  fleetPlannerModule,         // 14. Fleet Composer
  industryCalculatorModule,   // 15. Industry Calculator
  miningTrackerModule,        // 16. Mining Tracker
  planetaryInteractionModule  // 17. Planetary Interaction
]);

export function getModuleById(id: string): ModuleDefinition | undefined {
  return MODULE_REGISTRY.find((m) => m.id === id);
}
