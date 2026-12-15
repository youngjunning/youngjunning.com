import 'server-only';
import fs from 'node:fs';
import path from 'node:path';
import type { ConversationKnowledge } from './twin-types';
export function getConversationKnowledge(): ConversationKnowledge {
  return JSON.parse(fs.readFileSync(path.join(process.cwd(), '.content/conversation.json'), 'utf8'));
}
