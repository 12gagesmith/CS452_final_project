// One box that always adds a stop (BUILD_PLAN Phase 4). Type "JKB 3106", press Enter or Add,
// and the room is looked up. The server checks the format, so its message is shown as is.
import { useState } from 'react';
import { findRoom } from '../lib/api.js';
import { FULL_MESSAGE, SEARCH_ID } from '../lib/stops.js';

/**
 * @param {(room) => Promise<{ added: boolean, message: string | null }>} onFound
 *   App adds the room as a stop, or says why it didn't
 * @param {boolean} full  10 stops already: the box is disabled
 */
export default function SearchBox({ onFound, full }) {
  const [text, setText] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();  // stop the browser reloading the page
    setBusy(true);
    setMessage('');
    try {
      const { added, message } = await onFound(await findRoom(text));
      setMessage(message ?? '');
      if (added) setText('');  // ready for the next room
    } catch (err) {
      setMessage(err.message);  // such as "That room is not mapped"
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="search" onSubmit={handleSubmit}>
      <label htmlFor={SEARCH_ID}>Add a room</label>
      <div className="search-row">
        <input
          id={SEARCH_ID}
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="JKB 3106"
          maxLength={40}  // the server rejects anything longer (spec §7)
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          disabled={full}
          aria-describedby="start-hint search-message"  // the hint is there only before the first stop
        />
        <button type="submit" disabled={full || busy}>Add</button>
      </div>
      {/* Always in the page, so screen readers announce each new message (aria-live). */}
      <p id="search-message" className="search-message" aria-live="polite">
        {full ? FULL_MESSAGE : message}
      </p>
    </form>
  );
}
