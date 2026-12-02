import { useEffect, useRef } from "react";
import { useLocation } from "wouter";

const publicPages = new Set([
  "/", "/kids-martial-arts", "/adult-kickboxing", "/programs",
  "/programs/kickboxing", "/homeschool", "/summer-camp", "/birthday-parties",
  "/schedule", "/events", "/testimonials", "/about", "/contact",
]);

function analyticsAllowed() {
  try {
    return localStorage.getItem("cookie-consent") === "true"
      && JSON.parse(localStorage.getItem("cookie-preferences") ?? "{}").analytics === true;
  } catch {
    return false;
  }
}

export function FlowSitesTraffic() {
  const [path] = useLocation();
  const lastPath = useRef<string | null>(null);

  useEffect(() => {
    const record = () => {
      // Dashboard previews are not genuine visitor traffic.
      if (window.top !== window.self || !publicPages.has(path) || !analyticsAllowed()) {
        lastPath.current = null;
        return;
      }
      if (lastPath.current === path) return;
      try {
        let sessionId = sessionStorage.getItem("flowsites-anonymous-session");
        if (!sessionId) {
          sessionId = crypto.randomUUID();
          sessionStorage.setItem("flowsites-anonymous-session", sessionId);
        }
        lastPath.current = path;
        const device = /tablet|ipad/i.test(navigator.userAgent) ? "tablet"
          : /mobile|android/i.test(navigator.userAgent) ? "mobile" : "desktop";
        // Do not include query strings, referrer URLs, contact details or account identifiers.
        void fetch("https://flow-sites.com/api/trpc/analytics.trackMyDojo", {
          method: "POST",
          credentials: "omit",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ json: { path, sessionId, device } }),
          keepalive: true,
        }).catch(() => {});
      } catch {
        // Browser storage or network restrictions must not affect the visitor's experience.
      }
    };
    record();
    window.addEventListener("mydojo:cookiePreferencesChanged", record);
    window.addEventListener("storage", record);
    return () => {
      window.removeEventListener("mydojo:cookiePreferencesChanged", record);
      window.removeEventListener("storage", record);
    };
  }, [path]);

  return null;
}
