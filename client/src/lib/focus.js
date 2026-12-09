// Moving keyboard focus once React has drawn a change. While handling a click, call
// focusLater(id); after the next render, the element with that id gets the focus. Used when
// the button just pressed disappears or moves, which would otherwise drop focus to the page.
import { useCallback, useEffect, useRef } from 'react';

/** @returns focusLater(id): focus that element after the next render (null does nothing) */
export function useFocusLater() {
  const next = useRef(null);
  useEffect(() => {
    if (!next.current) return;
    document.getElementById(next.current)?.focus();
    next.current = null;
  });  // after every render: a cheap check, and the change might come in any of them
  return useCallback((id) => { next.current = id; }, []);
}
