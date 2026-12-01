import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import type { CSSProperties } from "react";
import { api, httpUrl } from "@/lib/api";
import { useAdTracking, type AdPlacement } from "@/lib/ad-analytics";

interface TextBannerDelivery {
  format: string;
  items: (AdPlacement & {
    targetUrl: string | null;
    showAdLabel?: boolean;
    content: {
      presentation?: string;
      title: string;
      buttonText?: string;
      backgroundColor?: string;
      textColor?: string;
    };
  })[];
}

function bannerColorToCss(value: string | undefined) {
  if (!value || value.length !== 10 || !/^0x[0-9A-F]{8}$/.test(value)) return undefined;
  return `#${value.slice(4)}${value.slice(2, 4)}`;
}

export function TextBanner() {
  const { data, isError } = useQuery({
    queryKey: ["public", "app-text-banner"],
    queryFn: ({ signal }) =>
      api<TextBannerDelivery>("/ads/slots/web-app-text-banner", undefined, { signal }),
    staleTime: 300_000,
    retry: false,
  });

  const item = data?.items?.[0];
  const title = item?.content?.title?.trim();
  const placement = !isError && data?.format === "banner" && item?.content?.presentation === "text" && title
    ? item
    : undefined;
  const { surface, trackClick } = useAdTracking<HTMLElement>("web-app-text-banner", placement, "banner", 0);
  if (!placement) return null;

  const target = httpUrl(placement.targetUrl);
  const buttonText = placement.content.buttonText?.trim();
  const style = {
    "--text-banner-background": bannerColorToCss(placement.content.backgroundColor),
    "--text-banner-color": bannerColorToCss(placement.content.textColor),
  } as CSSProperties;
  const body = (
    <>
      {placement.showAdLabel !== false && <span className="text-banner-label">广告</span>}
      <span className="text-banner-copy">{title}</span>
    </>
  );

  return (
    <aside ref={surface} aria-label="文字广告">
      {target ? (
        <a
          className="text-banner-row" style={style} href={target} target="_blank" rel="noopener noreferrer"
          onClick={trackClick}
          onAuxClick={(event) => { if (event.button === 1) trackClick(); }}
        >
          {body}
          {buttonText ? <span className="text-banner-action">{buttonText}</span>
            : <ChevronRight className="text-banner-arrow" size={16} aria-hidden="true" />}
        </a>
      ) : <div className="text-banner-row" style={style}>{body}</div>}
    </aside>
  );
}
