// The signed-in part of "Saved plans" (spec §2, flow 5; BUILD_PLAN.md Phase 5): name and save
// what's on screen, and open or delete saved plans. SavedPlans makes a fresh one for each
// user (key={user.id}), so nothing from one account carries over to the next.
import { useEffect, useRef, useState } from 'react';
import { createPlan, deletePlan, getPlan, listPlans, updatePlan } from '../lib/api.js';
import { useAuth } from '../lib/auth.js';
import { cantSave, planBody, replaceQuestion, samePlan, withSaved } from '../lib/plans.js';

/**
 * @param user  the signed-in Supabase user
 * @param setNotice  SavedPlans' notice, for "Your sign-in has expired" after a 401 signs them out
 * @param stops, arriveBy, avoidStairs  what's on screen, to save
 * @param onOpen  App shows a saved plan; resolves to an error message, or null
 */
export default function MyPlans({ user, setNotice, stops, arriveBy, avoidStairs, onOpen }) {
  const { signOut } = useAuth();
  const [plans, setPlans] = useState(null);    // the list from the server, or null until it arrives
  const [open, setOpen] = useState(null);      // the plan on screen, as last opened or saved
  const [name, setName] = useState('');        // the "Plan name" box
  const [asking, setAsking] = useState(null);  // { id, kind: 'open' | 'delete', question } for one row
  const [busy, setBusy] = useState(false);     // a request is out: the buttons wait for it
  const [message, setMessage] = useState({ text: '', error: false });
  const say = (text, error = false) => setMessage({ text, error });

  // Focus follows the student's action: to Cancel when a row asks a question, back to the button
  // that asked when they cancel. Set focusNext to an element's id; it's focused after the next render.
  const focusNext = useRef(null);
  useEffect(() => {
    if (!focusNext.current) return;
    document.getElementById(focusNext.current)?.focus();
    focusNext.current = null;
  });

  /** Shows a failed request's message. A 401 has already signed them out (lib/api.js), and this
   *  component is about to disappear, so that message goes to SavedPlans instead. */
  function fail(err) {
    if (err.status === 401) setNotice(err.message);
    else say(err.message, true);
  }

  // Load the list once. This component is made fresh for each user.
  useEffect(() => {
    let current = true;  // false once it's gone, so a late answer is ignored
    listPlans()
      .then((list) => {
        if (!current) return;
        setPlans(list);
        setNotice(null);  // signed in and working: an old "sign-in expired" no longer applies
      })
      .catch((err) => {
        if (!current) return;
        if (err.status === 401) setNotice(err.message);  // as in fail(), below
        else setMessage({ text: err.message, error: true });
      });
    return () => { current = false; };
  }, [setNotice]);  // runs once: setNotice never changes

  const current = planBody(name, stops, arriveBy, avoidStairs);
  const notReady = cantSave(stops);
  const state = open
    ? (samePlan(current, open) ? 'All changes saved.' : 'Unsaved changes.')
    : (stops.length ? 'Not saved yet.' : '');

  /** Save updates the open plan (or makes one if none is open); Save as new always makes one. */
  async function handleSave(event) {
    event.preventDefault();  // stop the browser reloading the page
    const asNew = event.nativeEvent.submitter?.value === 'new';  // which button submitted the form
    if (!current.name) {
      say('Give the plan a name.', true);
      focusNext.current = 'plan-name';
      return;
    }
    setBusy(true);
    say('');
    try {
      const saved = open && !asNew ? await updatePlan(open.itinerary_id, current) : await createPlan(current);
      setOpen(saved);
      setName(saved.name);
      setPlans((list) => withSaved(list ?? [], saved));
      say(`Saved "${saved.name}".`);
    } catch (err) {
      if (err.code === 'ITINERARY_NOT_FOUND') {
        // Deleted since it was opened, maybe on another device. The next Save makes a new one.
        setPlans((list) => list?.filter((p) => p.itinerary_id !== open.itinerary_id) ?? null);
        setOpen(null);
        say('That plan no longer exists, maybe deleted on another device. Save again to keep this as a new plan.', true);
      } else {
        fail(err);
      }
    } finally {
      setBusy(false);
    }
  }

  /** Open: straight away, or ask first if it would throw away stops that aren't saved. */
  function askToOpen(entry) {
    const question = replaceQuestion(current, open, entry);
    if (!question) return openPlan(entry);
    setAsking({ id: entry.itinerary_id, kind: 'open', question });
    focusNext.current = `cancel-${entry.itinerary_id}`;
  }

  async function openPlan(entry) {
    setAsking(null);
    setBusy(true);
    say('');
    try {
      const plan = await getPlan(entry.itinerary_id);
      const problem = await onOpen(plan);  // App shows its stops, avoid-stairs and trip time
      setOpen(plan);
      setName(plan.name);
      say(problem ?? `Opened "${plan.name}".`, Boolean(problem));
    } catch (err) {
      if (err.code === 'ITINERARY_NOT_FOUND') {
        setPlans((list) => list.filter((p) => p.itinerary_id !== entry.itinerary_id));
        say(`"${entry.name}" no longer exists, maybe deleted on another device.`, true);
      } else {
        fail(err);
      }
    } finally {
      setBusy(false);
    }
  }

  function askToDelete(entry) {
    setAsking({ id: entry.itinerary_id, kind: 'delete', question: `Delete "${entry.name}"? This can't be undone.` });
    focusNext.current = `cancel-${entry.itinerary_id}`;  // so a stray Enter doesn't delete
  }

  async function deleteIt(entry) {
    setAsking(null);
    setBusy(true);
    say('');
    try {
      await deletePlan(entry.itinerary_id);
    } catch (err) {
      // Already gone is what was wanted; anything else stops here.
      if (err.code !== 'ITINERARY_NOT_FOUND') {
        fail(err);
        setBusy(false);
        return;
      }
    }
    setPlans((list) => list.filter((p) => p.itinerary_id !== entry.itinerary_id));
    if (open?.itinerary_id === entry.itinerary_id) setOpen(null);  // its stops stay on screen, unsaved
    say(`Deleted "${entry.name}".`);
    focusNext.current = 'plans-list-heading';  // its row is gone, so focus goes to the list
    setBusy(false);
  }

  function cancel() {
    focusNext.current = `${asking.kind}-${asking.id}`;  // back to the button that asked
    setAsking(null);
  }

  return (
    <>
      <p className="account">
        Signed in as <strong>{user.email}</strong>{' '}
        <button type="button" className="link-button" onClick={() => { setNotice(null); signOut(); }}>Sign out</button>
      </p>

      <form className="save-plan" onSubmit={handleSave}>
        <label htmlFor="plan-name">Plan name</label>
        <input
          id="plan-name"
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={100}  // the server's limit
          placeholder="Monday classes"
          autoComplete="off"
        />
        <div className="save-buttons">
          <button type="submit" value="save" className="primary" disabled={busy || Boolean(notReady)} aria-describedby="save-state">
            Save
          </button>
          {open && (
            <button type="submit" value="new" className="secondary" disabled={busy || Boolean(notReady)} aria-describedby="save-state">
              Save as new
            </button>
          )}
        </div>
        <p id="save-state" className="hint">{notReady ?? state}</p>
        {/* Always in the page, so screen readers hear what each action did. */}
        <p className={message.error ? 'status warning' : 'status'} aria-live="polite">{message.text}</p>
      </form>

      <h3 id="plans-list-heading" tabIndex={-1}>Your plans</h3>
      {plans === null && <p className="hint">Loading your plans…</p>}
      {plans?.length === 0 && <p className="hint">No saved plans yet.</p>}
      {plans?.length > 0 && (
        <ul className="plan-list">
          {plans.map((plan) => {
            const id = plan.itinerary_id;
            const isOpen = id === open?.itinerary_id;
            return (
              <li key={id}>
                <span className="plan-name">{plan.name}</span>{' '}
                <span className="hint">
                  ({plan.stop_count} stops{plan.avoid_stairs ? ', no stairs' : ''}){isOpen ? ' · open' : ''}
                </span>
                {asking?.id === id ? (
                  <div className="ask">
                    <p id={`ask-${id}`}>{asking.question}</p>
                    {/* aria-describedby: screen readers read the question along with each button. */}
                    <button
                      type="button"
                      className={asking.kind === 'delete' ? 'danger' : 'primary'}
                      onClick={() => (asking.kind === 'delete' ? deleteIt(plan) : openPlan(plan))}
                      aria-describedby={`ask-${id}`}
                    >
                      {asking.kind === 'delete' ? 'Delete' : 'Open it'}
                    </button>
                    <button id={`cancel-${id}`} type="button" className="secondary" onClick={cancel} aria-describedby={`ask-${id}`}>
                      Cancel
                    </button>
                  </div>
                ) : (
                  <div className="plan-actions">
                    <button id={`open-${id}`} type="button" className="link-button" disabled={busy} onClick={() => askToOpen(plan)} aria-label={`Open ${plan.name}`}>
                      Open
                    </button>
                    <button id={`delete-${id}`} type="button" className="link-button danger-link" disabled={busy} onClick={() => askToDelete(plan)} aria-label={`Delete ${plan.name}`}>
                      Delete
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
