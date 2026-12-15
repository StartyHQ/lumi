// Worker entry. Importing the env first validates every server variable when
// the Worker starts, so a missing or invalid value fails the deploy instead of
// individual requests. A published Starty app has no scheduled or queue handlers.
import '@/env';
import handler from '@tanstack/react-start/server-entry';

export default handler;
