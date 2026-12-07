// The browser's Supabase client (spec §3, §7), used only to log in. Everything else goes
// through the Express API. Vite copies the VITE_ variables from client/.env into the page;
// the publishable key is meant to be public, and the database's own access rules don't rely on it.
import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
if (!url || !key) {
  throw new Error('VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY aren\'t set. Copy client/.env.example to client/.env and fill them in.');
}

// The defaults do what the app needs: keep the login in this browser's localStorage between
// visits, refresh the token before it expires, and pick up the login from the address when a
// magic link brings the student back to the page.
export const supabase = createClient(url, key);
