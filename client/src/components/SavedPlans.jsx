// The "Saved plans" section (spec §2, flow 5), between the stops and the directions.
// Signed out, it offers sign-in. Signed in, MyPlans saves, opens and deletes plans.
import { useState } from 'react';
import { useAuth } from '../lib/auth.js';
import MyPlans from './MyPlans.jsx';
import SignIn from './SignIn.jsx';

/** @param plansProps  what MyPlans needs: stops, arriveBy, avoidStairs, onOpen */
export default function SavedPlans(plansProps) {
  const { user, ready } = useAuth();
  // Why the student was just signed out, such as "Your sign-in has expired. Sign in again."
  // Kept here, because MyPlans, where the failed request was made, disappears on sign-out.
  const [notice, setNotice] = useState(null);

  return (
    <section className="saved-plans" aria-labelledby="plans-heading">
      <h2 id="plans-heading">Saved plans</h2>
      {/* Always in the page, so screen readers announce it; takes no space when empty. */}
      <p className="notice warning" aria-live="polite">{user ? '' : notice}</p>
      {/* Nothing until the saved login has been read, so a signed-in student never sees
          the sign-in button flash up first. */}
      {ready && !user && <SignIn />}
      {user && <MyPlans key={user.id} user={user} setNotice={setNotice} {...plansProps} />}
    </section>
  );
}
