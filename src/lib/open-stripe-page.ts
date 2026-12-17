// From the payments skill, never edit. Stripe won't open in the preview's frame: call it in the click.
export async function openStripePage(start: () => Promise<string>) {
  if (window.self === window.top) {
    window.location.assign(await start());
    return;
  }
  const tab = window.open('', '_blank');
  try {
    const url = await start();
    if (!tab) {
      window.open(url, '_blank', 'noopener');
      return;
    }
    tab.opener = null;
    tab.location.href = url;
  } catch (error) {
    tab?.close();
    throw error;
  }
}
