// Login state shared across the app (BUILD_PLAN.md Phase 5). <AuthProvider> fills it in, and
// any component can call useAuth() to get { user, session, ready, failedLink, signIn, signOut }.
// The two message helpers are pure, so they have tests.
import { createContext, useContext } from 'react';

export const AuthContext = createContext(null);

export function useAuth() {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error('useAuth() needs an <AuthProvider> around the app (see main.jsx).');
  return auth;
}

/**
 * A magic link that didn't work comes back to the page with the reason in the address, such as
 * #error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired.
 * Supabase ignores it quietly, so the app reads it to tell the student.
 * @param {string} hash  window.location.hash
 * @returns {string | null}  a message to show, or null when the address holds no error
 */
export function linkError(hash) {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  if (!params.has('error') && !params.has('error_code') && !params.has('error_description')) return null;
  // Links work once, and expire. Some email apps also open links to scan them, which uses them up.
  if (params.get('error_code') === 'otp_expired') {
    return 'That sign-in link has expired or was already used. Send yourself a new one.';
  }
  return `That sign-in link didn't work (${params.get('error_description') || 'no reason given'}). Send yourself a new one.`;
}

/** What to tell the student when Supabase won't send the sign-in email. */
export function signInMessage(error) {
  if (error.code === 'over_email_send_rate_limit') {
    return 'Too many sign-in emails have been sent. Try again later.';
  }
  if (error.name === 'AuthRetryableFetchError') {
    return 'Can\'t reach the sign-in service. Check your connection and try again.';
  }
  return error.message;  // Supabase's own words, such as "For security purposes, you can only request this after 42 seconds."
}
