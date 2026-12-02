"use client";

import { useEffect } from "react";

/**
 * Next's dev tools badge (in `next dev` only; next.config puts it in the top left corner) placed by `css` while the
 * calling page is up: a style put into the badge's shadow root (its own inline top and left lose to `!important`),
 * again whenever the badge is drawn anew, and taken out on leaving. Nothing in the deployed site.
 */
export function useDevBadgeAt(css: string) {
  useEffect(() => {
    if (process.env.NODE_ENV !== "development") return;
    const style = document.createElement("style");
    style.textContent = css;
    const place = () => {
      const root = document.querySelector("nextjs-portal")?.shadowRoot;
      if (root && style.parentNode !== root) root.appendChild(style);
    };
    place();
    // The badge comes after the page, and may be drawn again.
    const seen = new MutationObserver(place);
    seen.observe(document.body, { childList: true });
    return () => {
      seen.disconnect();
      style.remove();
    };
  }, [css]);
}
