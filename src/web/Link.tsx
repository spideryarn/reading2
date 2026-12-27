/**
 * An `<a>` that navigates in-page — and, just as importantly, an `<a>` that
 * still behaves like one.
 *
 * It renders a real `href`, so the status bar shows where it goes, ⌘-click
 * opens a tab, right-click offers "copy link address", and a crawler or a
 * screen reader sees a link rather than a div with a handler. The click handler
 * only takes over the plain left-click case, which is the one where a full page
 * reload would be a waste.
 *
 * See router.ts for why the routing here is thirty lines of our own.
 */
import type { AnchorHTMLAttributes, MouseEvent, Ref } from "react";
import { navigate } from "./router.js";

/**
 * `ref` is spelled out because `AnchorHTMLAttributes` does not include it, and
 * something depends on it: a `<Tooltip>` gives its trigger a ref, and the
 * homepage masthead's links — Profile, and Admin for the administrator — are
 * triggers (Library.tsx). React 19 hands a
 * function component its `ref` as an ordinary prop, so the spread below already
 * carried it — but only by accident, with nothing to stop a later reader
 * replacing the spread with a list of named props and silently leaving Floating
 * UI without a reference element. tests/tooltip-on-link.test.tsx.
 */
/* No `title`: a native tooltip, which the app does not use (TipCard.tsx; plan
   261017g). Say `data-tip`, which the spread below carries like any `data-*`. */
type Props = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "title"> & {
  href: string;
  ref?: Ref<HTMLAnchorElement>;
  /* An `onNavigate` — called only when this tab really navigates, unlike
     `onClick`, which a ⌘-click reaches too — lived here from 2026-09-06 to
     2026-09-15 for one caller, the bar's link to the thread minting an activation
     token. The thread page now writes on arrival, so it went with its caller.
     If something needs to know about the *navigation* rather than the *click*
     again, 260906b § Stage 2 is the design. */
  /**
   * `false` to leave the page where it is: a link that changes only what a
   * band shows on the page the reader is already on, such as an answer's link
   * to another of their conversations (ThreadRef.tsx), where the article must
   * not jump to the top. `navigate`'s own option.
   */
  scroll?: boolean;
};

export function Link({ href, onClick, scroll, ...rest }: Props) {
  function handle(event: MouseEvent<HTMLAnchorElement>) {
    onClick?.(event);
    // Every one of these means the reader asked for something other than
    // "follow this link here": a new tab, a new window, a download, a
    // handler above us that has already dealt with it.
    if (event.defaultPrevented) return;
    if (event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (rest.target && rest.target !== "_self") return;
    event.preventDefault();
    if (scroll === false) navigate(href, { scroll: false });
    else navigate(href);
  }
  return <a href={href} onClick={handle} {...rest} />;
}
