import { useServerFn } from "@tanstack/react-start";
import { useEffect } from "react";
import { umamiClientConfig } from "@/lib/analytics.functions";

export function UmamiScript() {
  const config = useServerFn(umamiClientConfig);

  useEffect(() => {
    let ignore = false;
    void config()
      .then((result) => {
        if (ignore || !result.load) return;
        if (document.querySelector(`script[src="${result.scriptSrc}"]`)) return;
        const script = document.createElement("script");
        script.defer = true;
        script.src = result.scriptSrc;
        script.dataset.websiteId = result.websiteId;
        document.head.appendChild(script);
      })
      .catch(() => {});
    return () => {
      ignore = true;
    };
  }, [config]);

  return null;
}
