// Keeps track of who is signed in, and shares it with the whole app through AuthContext
// (BUILD_PLAN.md Phase 5). main.jsx wraps <App> in it; components read it with useAuth().
import { useEffect, useMemo, useState } from 'react';
import { AuthContext, linkError, signInMessage } from '../lib/auth.js';
import { supabase } from '../lib/supabase.js';

export default function AuthProvider({ children }) {
  const [session, setSession] = useState(null);  // Supabase's session: the user and their tokens
  const [ready, setReady] = useState(false);     // false until the saved login has been read
  // Read once, on load: why a magic link failed, if one just did.
  const [failedLink] = useState(() => linkError(window.location.hash));

  // Take the error out of the address, so a reload doesn't show it again.
  useEffect(() => {
    if (failedLink) window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
  }, [failedLink]);

  useEffect(() => {
    let current = true;  // false once this component is gone, so late answers are ignored
    // The login saved from an earlier visit, or the one a magic link just brought.
    supabase.auth.getSession().then(({ data }) => {
      if (!current) return;
      setSession(data.session);
      setReady(true);
    });
    // Then every change after that: signing in, signing out, and token refreshes.
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, next) => setSession(next));
    return () => {
      current = false;
      subscription.unsubscribe();
    };
  }, []);

  // useMemo: components using useAuth() re-render only when the login actually changes.
  const value = useMemo(() => ({
    session,
    user: session?.user ?? null,
    ready,
    failedLink,
    /** Emails a magic link. Throws an Error with a message for the student if it can't. */
    async signIn(email) {
      const { error } = await supabase.auth.signInWithOtp({
        email,
        options: { emailRedirectTo: window.location.origin },  // come back to this page
      });
      if (error) throw new Error(signInMessage(error));
    },
    /** Signs out on this device only; other devices stay signed in. */
    signOut: () => supabase.auth.signOut({ scope: 'local' }),
  }), [session, ready, failedLink]);

  return <AuthContext value={value}>{children}</AuthContext>;
}
