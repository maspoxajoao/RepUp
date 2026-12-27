"use client";

import { useEffect } from "react";

// Registra o Service Worker para instalabilidade PWA e casca offline
export const ServiceWorkerRegistrar: React.FC = () => {
  useEffect(() => {
    if (
      typeof window !== "undefined" &&
      "serviceWorker" in navigator &&
      window.isSecureContext
    ) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);

  return null;
};
