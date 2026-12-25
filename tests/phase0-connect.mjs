// Read-only phase 0 check. Run from the repository root with Node 22+.
const { SUPABASE_URL: url, SUPABASE_PUBLISHABLE_KEY: apikey } = process.env;
if (!/^https:\/\/[a-z0-9]+\.supabase\.co\/?$/.test(url) || !apikey?.startsWith('sb_publishable_')) {
  throw Error('Expected a hosted project URL and publishable key');
}
try {
  const response = await fetch(new URL('/auth/v1/settings', url), {
    headers: {apikey}, redirect:'error', signal:AbortSignal.timeout(10000)
  });
  if (!response.ok) throw Error('Auth settings HTTP '+response.status);
  const settings = await response.json();
  for (const provider of ['email','google']) {
    const enabled = settings.external?.[provider];
    if (typeof enabled !== 'boolean') throw Error('Unexpected Auth settings response');
    console.log(provider, enabled ? 'enabled' : 'disabled');
  }
  console.log('Sign-in flows still require end-to-end testing.');
} catch (err) {
  console.error('Auth settings check failed:', err.cause?.code ?? err.message);
  process.exitCode = 1;
}
