import { getRequest } from '@tanstack/react-start/server';

import { asksFirst, choiceIn, counted } from '@/lib/privacy';

// The preview never asks: it counts every visit, so its owner sees their analytics at once.
export function askFirstHere(request = getRequest()) {
  if (import.meta.env.DEV) return false;
  const cf = (request as Request & { cf?: { country?: unknown } }).cf;
  const country =
    typeof cf?.country === 'string'
      ? cf.country
      : request.headers.get('cf-ipcountry');
  return asksFirst(country);
}

// Whether this request's visitor is counted: their choice, else where they are.
export function countedHere(request = getRequest()) {
  return counted(
    choiceIn(request.headers.get('cookie')),
    askFirstHere(request)
  );
}
