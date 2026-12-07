// Signing in to save plans (spec §2, flow 5). A button opens the form; the student types their
// email and Supabase sends a magic link. Opening the link brings them back here, signed in,
// and AuthProvider sees the new login. No password.
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../lib/auth.js';

export default function SignIn() {
  const { signIn, failedLink } = useAuth();
  // closed: just the button. open: the email form. sent: "Check your email".
  // A magic link that failed opens the form straight away, with the reason.
  const [step, setStep] = useState(failedLink ? 'open' : 'closed');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState({ text: failedLink ?? '', error: Boolean(failedLink) });
  const [busy, setBusy] = useState(false);

  // After a click, focus follows it: into the email box when the form opens, or to
  // "Use a different email" once the link is sent. Without this, the button just clicked
  // disappears and keyboard users are left at the top of the page.
  const emailRef = useRef(null);
  const againRef = useRef(null);
  const moveFocus = useRef(false);
  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    (step === 'open' ? emailRef : againRef).current?.focus();
  }, [step]);

  function goTo(next) {
    moveFocus.current = true;
    setStep(next);
  }

  async function handleSubmit(event) {
    event.preventDefault();  // stop the browser reloading the page
    const address = email.trim();
    setBusy(true);
    setMessage({ text: '', error: false });
    try {
      await signIn(address);
      setMessage({ text: `Check your email (${address}) for a sign-in link, and open it on this device.`, error: false });
      goTo('sent');
    } catch (err) {
      setMessage({ text: err.message, error: true });  // such as too many emails sent
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="sign-in">
      {step === 'closed' && (
        <button type="button" className="secondary" onClick={() => goTo('open')}>Sign in to save plans</button>
      )}
      {step === 'open' && (
        <form onSubmit={handleSubmit}>
          <label htmlFor="sign-in-email">Email</label>
          <div className="form-row">
            <input
              ref={emailRef}
              id="sign-in-email"
              type="email"  // the browser checks it looks like an email before sending
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-describedby="sign-in-hint sign-in-message"
            />
            <button type="submit" disabled={busy}>Send link</button>
          </div>
          <p id="sign-in-hint" className="hint">We'll email you a link that signs you in. No password needed.</p>
        </form>
      )}
      {/* Always in the page, so screen readers announce each new message (aria-live). */}
      <p id="sign-in-message" className={message.error ? 'status warning' : 'status'} aria-live="polite">
        {message.text}
      </p>
      {step === 'sent' && (
        <button
          ref={againRef}
          type="button"
          className="link-button"
          onClick={() => { setMessage({ text: '', error: false }); goTo('open'); }}
        >
          Use a different email
        </button>
      )}
    </div>
  );
}
