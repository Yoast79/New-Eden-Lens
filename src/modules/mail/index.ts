import { Mail } from 'lucide-react';
import type { ModuleDefinition } from '@shared/types/module';
import { MailModule } from './MailModule';

export const mailModule: ModuleDefinition = {
  id: 'mail',
  name: 'EVE Mail',
  icon: Mail,
  category: 'character',
  description: 'Read, compose, reply, and manage EVE Mail per pilot or across all characters.',
  defaultEnabled: true,
  defaultOrder: 18,
  requiredEsiScopes: ['esi-mail.read_mail.v1', 'esi-mail.send_mail.v1', 'esi-mail.organize_mail.v1'],
  acceptedClipboardFormats: [],
  component: MailModule
};

