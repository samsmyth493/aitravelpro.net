/*
 * PostEngine sign-in settings (Supabase).
 *
 * Fill in both values from your Supabase project: Project Settings > API Keys
 * (or the "Connect" button at the top of the dashboard).
 *
 * Both values are meant to be public and are safe in this file:
 *   - supabaseUrl  looks like https://abcdefghijklmnop.supabase.co
 *   - supabaseKey  is the PUBLISHABLE key (starts with sb_publishable_) or the legacy "anon" key.
 *
 * Never put the secret key (sb_secret_...) or the legacy service_role key here.
 */
window.POSTENGINE_AUTH = {
  supabaseUrl: 'YOUR_SUPABASE_PROJECT_URL',
  supabaseKey: 'YOUR_SUPABASE_PUBLISHABLE_KEY'
};
