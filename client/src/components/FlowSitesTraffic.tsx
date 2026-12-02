import { useEffect } from "react";

type Analytics = {
  enable(options: { paths: string[] }): void;
  disable(): void;
};

const paths = ["/", "/kids-martial-arts", "/adult-kickboxing", "/programs", "/programs/kickboxing", "/homeschool", "/summer-camp", "/birthday-parties", "/schedule", "/events", "/testimonials", "/about", "/contact"];

function consentGranted() {
  try {
    return localStorage.getItem("cookie-consent") === "true"
      && JSON.parse(localStorage.getItem("cookie-preferences") ?? "{}").analytics === true;
  } catch { return false; }
}

export function FlowSitesTraffic() {
  useEffect(() => {
    if (window.top !== window.self) return;
    const client = window as Window & { FlowSitesAnalytics?: Analytics };
    const syncConsent = () => {
      if (consentGranted()) {
        if (client.FlowSitesAnalytics) client.FlowSitesAnalytics.enable({ paths });
        else if (!document.getElementById("flowsites-tracking")) {
          const script = document.createElement("script");
          script.id = "flowsites-tracking";
          script.src = "https://flow-sites.com/flowsites-analytics.js";
          script.async = true;
          script.addEventListener("load", syncConsent, { once: true });
          script.addEventListener("error", () => script.remove(), { once: true });
          document.head.appendChild(script);
        }
      } else client.FlowSitesAnalytics?.disable();
    };
    syncConsent();
    window.addEventListener("storage", syncConsent);
    window.addEventListener("mydojo:cookiePreferencesChanged", syncConsent);
    return () => {
      window.removeEventListener("storage", syncConsent);
      window.removeEventListener("mydojo:cookiePreferencesChanged", syncConsent);
    };
  }, []);
  return null;
}
