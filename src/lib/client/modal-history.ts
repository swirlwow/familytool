/**
 * Lets the phone's back button close an open form instead of leaving the page.
 * One extra history entry exists while any form is open; going back consumes it.
 */
type Leave = () => boolean;

const MARK = "__familytoolModal";
const open: Leave[] = [];
let marked = false;
let path = "";
/** True while our own history.back() is in flight. */
let removing = false;
let listening = false;
let timer: ReturnType<typeof setTimeout> | undefined;

// Deferred, so closing one form and opening another in the same tick keeps a single entry.
function sync() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (removing) return;
    if (open.length && !marked) {
      marked = true;
      path = window.location.pathname;
      // Keep the router's own state: without it Next.js reloads the page on back.
      window.history.pushState({ ...window.history.state, [MARK]: true }, "");
    } else if (!open.length && marked) {
      marked = false;
      // After a navigation the current entry is another page's; leave it alone.
      if (window.history.state?.[MARK]) {
        removing = true;
        window.history.back();
      }
    }
  }, 0);
}

function onPopState() {
  if (removing) {
    removing = false;
    sync();
    return;
  }
  if (!marked) return;
  marked = false;
  if (window.location.pathname !== path) return;
  const leave = open[open.length - 1];
  if (leave && !leave()) sync();
}

/** `leave` runs when the person goes back; it returns false to keep the form open. */
export function trackOpenModal(leave: Leave) {
  if (!listening) {
    listening = true;
    window.addEventListener("popstate", onPopState);
  }
  open.push(leave);
  sync();
  return () => {
    const index = open.indexOf(leave);
    if (index >= 0) open.splice(index, 1);
    sync();
  };
}
