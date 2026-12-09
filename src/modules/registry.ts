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
  intelHubModule,             // 2. Intel (Local & D-scan, Live Chatlog Intel, Killboard, Standings)
  skillPlannerModule,         // 3. Skills & Training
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
