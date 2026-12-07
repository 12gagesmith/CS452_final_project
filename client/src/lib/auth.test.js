import { describe, expect, test } from 'vitest';
import { linkError, signInMessage } from './auth.js';

describe('linkError', () => {
  test('explains an expired or used magic link', () => {
    expect(linkError('#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired'))
      .toBe('That sign-in link has expired or was already used. Send yourself a new one.');
  });

  test('passes on Supabase\'s reason for any other failure', () => {
    expect(linkError('#error=server_error&error_description=Database+error+saving+new+user'))
      .toBe('That sign-in link didn\'t work (Database error saving new user). Send yourself a new one.');
  });

  test('is null for a successful login or an ordinary address', () => {
    expect(linkError('#access_token=abc&expires_in=3600&refresh_token=def&token_type=bearer')).toBeNull();
    expect(linkError('')).toBeNull();
  });
});

describe('signInMessage', () => {
  test('rewords the email rate limit and network failures', () => {
    expect(signInMessage({ code: 'over_email_send_rate_limit', message: 'email rate limit exceeded' })).toMatch(/Too many sign-in emails/);
    expect(signInMessage({ name: 'AuthRetryableFetchError', message: 'Failed to fetch' })).toMatch(/Can't reach the sign-in service/);
  });

  test('passes anything else on in Supabase\'s words', () => {
    expect(signInMessage({ code: 'over_request_rate_limit', message: 'For security purposes, you can only request this after 42 seconds.' }))
      .toBe('For security purposes, you can only request this after 42 seconds.');
  });
});
