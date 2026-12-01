import { useEffect, useRef } from "react";
import { useLocation } from "react-router";
import { analytics } from "@/lib/analytics";

export interface AdPlacement {
  placementId: string;
  campaignId?: string;
  creativeId?: string;
  publishedVersion?: number;
}

export function useAdTracking<ElementType extends HTMLElement>(
  slotKey: "web-app-text-banner" | "web-schedule-banner",
  placement: AdPlacement | undefined,
  format: string,
  position: number,
  imageUrl?: string,
) {
  const { pathname } = useLocation();
  const surface = useRef<ElementType>(null);
  const click = useRef<() => void>(undefined);
  const { placementId, campaignId, creativeId, publishedVersion } = placement ?? {};

  useEffect(() => {
    const element = surface.current;
    if (!analytics || !element || !placementId) return;
    const reporter = analytics;
    const image = imageUrl ? element.querySelector<HTMLImageElement>('[data-current="true"] img') : null;
    let showId: string | undefined;
    const fields = () => ({
      ads_app_id: "buaa-classhopper", slot_key: slotKey, placement_id: placementId,
      show_id: showId ??= crypto.randomUUID(), format, position,
      ...(campaignId ? { campaign_id: campaignId } : {}),
      ...(creativeId ? { creative_id: creativeId } : {}),
      ...(publishedVersion === undefined ? {} : { published_version: publishedVersion }),
    });
    let visible = false;
    let impressed = false;
    click.current = () => reporter.trackAd("ad_click", { ...fields(), open_mode: "external" });

    function checkImpression() {
      if (impressed || !visible || document.visibilityState === "hidden") return;
      if (imageUrl && (!image?.complete || !image.naturalWidth)) return;
      impressed = true;
      reporter.trackAd("ad_impression", fields());
    }

    const observer = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting && entry.intersectionRatio >= 0.5;
      checkImpression();
    }, { threshold: 0.5 });
    observer?.observe(element);
    image?.addEventListener("load", checkImpression);
    document.addEventListener("visibilitychange", checkImpression);
    return () => {
      impressed = true;
      click.current = undefined;
      observer?.disconnect();
      image?.removeEventListener("load", checkImpression);
      document.removeEventListener("visibilitychange", checkImpression);
    };
  }, [pathname, slotKey, placementId, campaignId, creativeId, publishedVersion, format, position, imageUrl]);

  return { surface, trackClick: () => click.current?.() };
}
