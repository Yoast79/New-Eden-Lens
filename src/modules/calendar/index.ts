import { CalendarDays } from 'lucide-react';
import type { ModuleDefinition } from '@shared/types/module';
import { CalendarModule } from './CalendarModule';

export const calendarModule: ModuleDefinition = {
  id: 'calendar',
  name: 'Calendar',
  description: 'In-game EVE calendar events (Corp, Alliance, Self) and custom in-app reminders.',
  category: 'character',
  icon: CalendarDays,
  requiredEsiScopes: [
    'esi-calendar.read_calendar_events.v1',
    'esi-calendar.respond_calendar_events.v1'
  ],
  acceptedClipboardFormats: [],
  defaultEnabled: true,
  defaultOrder: 16,
  component: CalendarModule
};
