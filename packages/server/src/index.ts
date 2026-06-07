// Phase 0 — placeholder. Phase 1 замінить це на `net.Server` з ручним
// парсером HTTP-запиту (request line, headers, body chunking).
import { measure } from '@relay/shared';

await measure('startup', () => {
  console.log('[relay/server] Phase 0 scaffold ready.');
  console.log('[relay/server] Next: Phase 1 — HTTP-parser over `net.Server`.');
});
