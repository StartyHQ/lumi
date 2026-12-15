import { queryOptions } from '@tanstack/react-query';
import { createServerFn } from '@tanstack/react-start';

// Example server function: the handler runs only on the server (the Worker);
// in the browser, calling getServerTime() makes an RPC request to it.
export const getServerTime = createServerFn({ method: 'GET' }).handler(() => ({
  time: new Date().toISOString(),
}));

export const serverTimeQueryOptions = queryOptions({
  queryKey: ['server-time'],
  queryFn: () => getServerTime(),
});
