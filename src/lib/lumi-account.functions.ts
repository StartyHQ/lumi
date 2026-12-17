import { createServerFn } from '@tanstack/react-start';
import { getCookie, setResponseHeader } from '@tanstack/react-start/server';

export const lastSignInMethod = createServerFn({ method: 'GET' }).handler(
  () => {
    setResponseHeader('Cache-Control', 'private, no-store');
    const method = getCookie('lumi_last_sign_in');
    return method === 'google' || method === 'email' ? method : null;
  }
);
