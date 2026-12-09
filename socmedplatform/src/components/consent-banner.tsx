"use client";
import Script from "next/script";
import { useEffect, useState } from "react";
import Link from "next/link";

/**
 * Consent-first analytics. Nothing loads until the visitor accepts. Configure at build time:
 *   NEXT_PUBLIC_GA_ID (Google Analytics 4)  and/or  NEXT_PUBLIC_POSTHOG_KEY (+ NEXT_PUBLIC_POSTHOG_HOST)
 * If neither is configured the banner is not shown at all (we only set essential cookies).
 */
const GA = process.env.NEXT_PUBLIC_GA_ID;
const PH = process.env.NEXT_PUBLIC_POSTHOG_KEY;

export function ConsentBanner() {
  const [choice, setChoice] = useState<"accepted" | "declined" | "unset">("unset");
  useEffect(() => {
    try { const v = localStorage.getItem("mj_consent"); if (v === "accepted" || v === "declined") setChoice(v); } catch {}
  }, []);
  if (!GA && !PH) return null;
  const set = (v: "accepted" | "declined") => { try { localStorage.setItem("mj_consent", v); } catch {} setChoice(v); };
  return (
    <>
      {choice === "accepted" && GA && (
        <>
          <Script src={`https://www.googletagmanager.com/gtag/js?id=${GA}`} strategy="afterInteractive" />
          <Script id="ga-init" strategy="afterInteractive">{`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('config','${GA}',{anonymize_ip:true});`}</Script>
        </>
      )}
      {choice === "accepted" && PH && (
        <Script id="ph-init" strategy="afterInteractive">{`!function(t,e){var o,n,p,r;e.__SV||(window.posthog=e,e._i=[],e.init=function(i,s,a){function g(t,e){var o=e.split(".");2==o.length&&(t=t[o[0]],e=o[1]),t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}}(p=t.createElement("script")).type="text/javascript",p.async=!0,p.src=s.api_host+"/static/array.js",(r=t.getElementsByTagName("script")[0]).parentNode.insertBefore(p,r);var u=e;for(void 0!==a?u=e[a]=[]:a="posthog",u.people=u.people||[],u.toString=function(t){var e="posthog";return"posthog"!==a&&(e+="."+a),t||(e+=" (stub)"),e},u.people.toString=function(){return u.toString(1)+".people (stub)"},o="capture identify alias people.set people.set_once set_config register register_once unregister opt_out_capturing has_opted_out_capturing opt_in_capturing reset isFeatureEnabled onFeatureFlags getFeatureFlag getFeatureFlagPayload reloadFeatureFlags group updateEarlyAccessFeatureEnrollment getEarlyAccessFeatures getActiveMatchingSurveys getSurveys onSessionId".split(" "),n=0;n<o.length;n++)g(u,o[n]);e._i.push([i,s,a])},e.__SV=1)}(document,window.posthog||[]);posthog.init('${PH}',{api_host:'${process.env.NEXT_PUBLIC_POSTHOG_HOST ?? "https://eu.i.posthog.com"}',person_profiles:'identified_only'});`}</Script>
      )}
      {choice === "unset" && (
        <div role="dialog" aria-label="Cookie preferences" className="fixed inset-x-3 bottom-3 z-50 mx-auto max-w-xl rounded-2xl border border-line bg-white p-4 text-sm shadow-lg">
          <p>We use essential cookies to keep you signed in. With your permission we also use analytics cookies to improve the product. See our <Link href="/legal/cookies" className="underline">Cookie Policy</Link>.</p>
          <div className="mt-3 flex gap-2"><button className="btn-primary btn-sm" onClick={() => set("accepted")}>Accept analytics</button><button className="btn-secondary btn-sm" onClick={() => set("declined")}>Essential only</button></div>
        </div>
      )}
    </>
  );
}
