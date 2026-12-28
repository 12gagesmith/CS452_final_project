// The "Drop a pin" button, under the search box. It turns on drop mode, where the next click or
// tap on the map drops a pin there, as a new stop at the end of the list. Then drop mode ends.
// While it's on, the button reads Cancel, and Esc also cancels (App listens for it).
// Pins need a mouse or a finger: there's no keyboard way to drop one (spec §1, Known limitations).

/**
 * @param dropping  drop mode is on
 * @param onToggle  turns drop mode on or off
 * @param full  10 stops already: no more pins (SearchBox shows the message)
 * @param message  why the last pin wasn't placed, such as "That spot is too far…", or ''
 */
export default function DropPin({ dropping, onToggle, full, message }) {
  return (
    <div className="drop-pin">
      <button type="button" className="secondary" onClick={onToggle} disabled={full && !dropping}>
        {dropping ? 'Cancel' : 'Drop a pin'}
      </button>
      {/* Always in the page, so screen readers announce each new message (aria-live). */}
      <p className={dropping ? 'status' : 'status warning'} aria-live="polite">
        {dropping ? 'Tap the map where you want the pin.' : message}
      </p>
    </div>
  );
}
