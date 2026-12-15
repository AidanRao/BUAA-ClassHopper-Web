import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { Link, MemoryRouter, useLocation } from "react-router";
import { focusManager, onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { App } from "../src/App";
import { SessionContext } from "../src/auth/context";
import type { BrowserSession, SessionState } from "../src/auth/session";
const { trackAd, requestSignIn, finishSignInAnalytics } = vi.hoisted(() => ({
  trackAd: vi.fn(), requestSignIn: vi.fn(), finishSignInAnalytics: vi.fn(),
}));
vi.mock("../src/lib/analytics", () => ({ analytics: { trackAd, requestSignIn } }));

const course = {
  courseScheduleId: "one",
  courseId: "100",
  courseName: "矩阵理论与应用",
  courseType: "",
  weekDay: "2",
  courseNum: "MATH",
  teacherName: ["王福祥", "另一位教师"],
  classroomName: ["(三)311"],
  signStatus: 0,
  isReserved: false,
  classBeginTime: "2026-10-27 09:50:00",
  classEndTime: "2026-10-27 10:35:00",
};
const identity = { studentName: "张三", studentId: "00123456", academyName: "计算机学院" };
let authorized: boolean, signed: boolean, reserved: boolean;
let adDelivery: unknown;
let textAdDelivery: unknown;
const beginLogin = vi.fn<BrowserSession["begin"]>();
const completeLogin = vi.fn<BrowserSession["complete"]>();
const logout = vi.fn<BrowserSession["logout"]>();
const posts: Record<string, unknown>[] = [];
const insideSignWindow = Date.parse("2026-10-27T01:45:00Z");
const outsideSignWindow = insideSignWindow - 1;
beforeEach(() => {
  sessionStorage.clear();
  authorized = true;
  signed = false;
  reserved = false;
  adDelivery = { format: "banner", items: [] };
  textAdDelivery = { format: "banner", items: [] };
  posts.length = 0;
  trackAd.mockClear();
  requestSignIn.mockReset().mockReturnValue(finishSignInAnalytics);
  finishSignInAnalytics.mockClear();
  beginLogin.mockReset().mockResolvedValue(undefined);
  completeLogin.mockReset();
  logout.mockReset();
  vi.stubGlobal("scrollTo", vi.fn());
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const path = String(input);
      if (path.endsWith("/ads/slots/web-schedule-banner"))
        return Response.json({ code: 1, data: adDelivery });
      if (path.endsWith("/ads/slots/web-app-text-banner"))
        return textAdDelivery === null
          ? Response.json({ code: 0, data: null }, { status: 404 })
          : Response.json({ code: 1, data: textAdDelivery });
      if (path.endsWith("/authorization"))
        return Response.json({
          code: 1,
          data: authorized
            ? { authorized: true, authorizedAt: "2026-10-27T00:00:00Z", identity }
            : { authorized: false, authorizedAt: null, identity: null },
        });
      if (path.includes("course-schedules"))
        return Response.json({
          code: 1,
          data: {
            date: "2026-10-27",
            serverTime: "2026-10-27T00:00:00Z",
            items: [
              { ...course, signStatus: signed ? 1 : 0, isReserved: reserved },
              { ...course, courseScheduleId: "two" },
            ],
          },
        });
      if (path.includes("sign-ins")) {
        const body = JSON.parse(String(init?.body));
        posts.push(body);
        signed = true;
        return Response.json({ code: 1, data: { alreadySigned: false } });
      }
      return Response.json({ code: 0, msg: "不存在" }, { status: 404 });
    }),
  );
});
afterEach(() => {
  cleanup();
  focusManager.setFocused(undefined);
  onlineManager.setOnline(true);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
function LocationProbe() {
  const location = useLocation();
  return <>
    <output data-testid="location">{location.pathname}</output>
    <Link to="/">离开应用</Link>
    <Link to="/app">重新进入应用</Link>
  </>;
}
async function openCourse() {
  const rows = await screen.findAllByRole("button", { name: /矩阵理论与应用/ });
  fireEvent.click(rows[0]);
  return screen.findByRole("dialog", { name: "矩阵理论与应用" });
}
function mount(
  path: string,
  phase: SessionState["phase"] = "ready",
  profile: SessionState["profile"] = { id: "user-1" },
  tokenAvailable = true,
) {
  let state: SessionState = {
    phase,
    profile: phase === "ready" ? profile : null,
    error: null,
  };
  const listeners = new Set<() => void>();
  const session = {
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    snapshot: () => state,
    token: async () => "user-token",
    peekAccessToken: () => tokenAvailable && state.profile ? `ad-${state.profile.id}` : undefined,
    clear: vi.fn(),
    logout,
    begin: beginLogin,
    complete: completeLogin,
  } as unknown as BrowserSession;
  const query = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const view = render(
    <QueryClientProvider client={query}>
      <SessionContext.Provider value={session}>
        <MemoryRouter initialEntries={[path]}>
          <React.StrictMode>
            <App />
            <LocationProbe />
          </React.StrictMode>
        </MemoryRouter>
      </SessionContext.Provider>
    </QueryClientProvider>,
  );
  return {
    ...view,
    setSession(next: SessionState) {
      state = next;
      listeners.forEach((listener) => listener());
    },
  };
}
describe("mobile routes and course interactions", () => {
  const callsTo = (path: string) => vi.mocked(fetch).mock.calls
    .filter(([input]) => String(input).includes(path)).length;

  it("requests ads anonymously when a restored profile has no valid access token", async () => {
    mount("/app", "ready", { id: "expired" }, false);
    await waitFor(() => expect(callsTo("/ads/slots/web-schedule-banner")).toBeGreaterThan(0));
    expect(callsTo("/ads/slots/web-app-text-banner")).toBeGreaterThan(0);
    for (const [input, init] of vi.mocked(fetch).mock.calls) {
      if (String(input).includes("/ads/slots/")) expect(new Headers(init?.headers).has("Authorization")).toBe(false);
    }
    expect(callsTo("/oauth/token")).toBe(0);
  });

  it("scopes both ad slots to restored, switched and signed-out sessions", async () => {
    const view = mount("/app", "loading");
    const requests = (slot: string) => vi.mocked(fetch).mock.calls.filter(([input]) => String(input).endsWith("/ads/slots/" + slot));
    const slots = ["web-app-text-banner", "web-schedule-banner"];
    for (const slot of slots) expect(requests(slot)).toHaveLength(0);
    for (const id of ["first", "second", null]) {
      act(() => view.setSession(id ? { phase: "ready", profile: { id }, error: null } : { phase: "guest", profile: null, error: null }));
      for (const slot of slots) {
        await waitFor(() => {
          const last = requests(slot).at(-1);
          expect(last).toBeDefined();
          expect(new Headers(last?.[1]?.headers).get("Authorization")).toBe(id ? `Bearer ad-${id}` : null);
        });
      }
    }
  });

  it("drops an old ad response after switching accounts and clears visible ads on logout", async () => {
    const banner = (title: string) => ({ format: "banner", items: [{
      placementId: title, targetUrl: null, content: { presentation: "text", title },
    }] });
    const original = vi.mocked(fetch).getMockImplementation()!;
    let finish!: (r: Response) => void;
    const delayed = new Promise<Response>(resolve => { finish = resolve; });
    const signals: AbortSignal[] = [];
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      if (String(input).endsWith("/ads/slots/web-app-text-banner") &&
          new Headers(init?.headers).get("Authorization") === "Bearer ad-user-1") {
        signals.push(init!.signal!);
        return delayed;
      }
      return original(input, init);
    });
    const view = mount("/app/account");
    await waitFor(() => expect(signals.length).toBeGreaterThan(0));
    textAdDelivery = banner("第二个账号的广告");
    act(() => view.setSession({ phase: "ready", profile: { id: "second" }, error: null }));
    expect(await screen.findByText("第二个账号的广告")).toBeTruthy();
    expect(signals.every(signal => signal.aborted)).toBe(true);
    await act(async () => finish(Response.json({ code: 1, data: banner("过期广告") })));
    expect(screen.queryByText("过期广告")).toBeNull();
    textAdDelivery = banner("匿名广告");
    act(() => view.setSession({ phase: "guest", profile: null, error: null }));
    expect(screen.queryByText("第二个账号的广告")).toBeNull();
    expect(await screen.findByText("匿名广告")).toBeTruthy();
  });

  it("reports visible ad placements and associates clicks with their impressions", async () => {
    const observers = new Map<Element, (ratio: number) => void>();
    vi.stubGlobal("IntersectionObserver", class {
      private target?: Element;
      constructor(private readonly callback: IntersectionObserverCallback) {}
      observe(target: Element) {
        this.target = target;
        observers.set(target, (intersectionRatio) => {
          this.callback([{ isIntersecting: intersectionRatio > 0, intersectionRatio } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
        });
      }
      disconnect() {
        if (this.target) observers.delete(this.target);
      }
    });
    const targetUrl = "https://example.com/ad";
    textAdDelivery = { format: "banner", items: [{
      placementId: "text", targetUrl, content: { presentation: "text", title: "文字素材" },
    }] };
    adDelivery = { format: "carousel", items: ["first", "second"].map((placementId) => ({
      placementId, targetUrl, content: { imageUrl: `https://example.com/${placementId}.png`, title: placementId },
    })) };
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    const view = mount("/app/schedule/2026-10-27");
    const text = await screen.findByRole("complementary", { name: "文字广告" });
    const photo = await screen.findByRole("complementary", { name: "广告" });
    const surface = photo.querySelector(".banner-surface")!;
    await waitFor(() => expect(observers.size).toBe(2));
    observers.get(text)!(1);
    expect(trackAd).not.toHaveBeenCalled();
    visibility.mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    observers.get(text)!(1);
    fireEvent.click(within(text).getByRole("link"));
    observers.get(surface)!(0.4);
    expect(trackAd).toHaveBeenCalledTimes(2);
    observers.get(surface)!(1);
    expect(trackAd).toHaveBeenCalledTimes(2);
    const first = within(photo).getByRole("img", { name: "first" });
    Object.defineProperties(first, { complete: { value: true }, naturalWidth: { value: 400 } });
    fireEvent.load(first);
    fireEvent.click(within(photo).getByRole("link"));
    fireEvent.click(within(photo).getByRole("button", { name: "下一张广告" }));
    const second = within(photo).getByRole("img", { name: "second" });
    Object.defineProperties(second, { complete: { value: true }, naturalWidth: { value: 400 } });
    observers.get(surface)!(1);
    expect(trackAd.mock.calls.map(([event, fields]) => [event, fields.slot_key, fields.placement_id])).toEqual([
      ["ad_impression", "web-app-text-banner", "text"], ["ad_click", "web-app-text-banner", "text"],
      ["ad_impression", "web-schedule-banner", "first"], ["ad_click", "web-schedule-banner", "first"],
      ["ad_impression", "web-schedule-banner", "second"],
    ]);
    const shows = trackAd.mock.calls.map(([, fields]) => fields.show_id);
    expect(shows[0]).toBe(shows[1]);
    expect(shows[2]).toBe(shows[3]);
    expect(new Set(shows).size).toBe(3);
    view.unmount();
    expect(observers.size).toBe(0);
  });

  it.each([
    { targetUrl: "https://example.com/survey", buttonText: "参与问卷", showAdLabel: true },
    { targetUrl: "https://example.com/survey", buttonText: "", showAdLabel: false },
    { targetUrl: null, buttonText: "参与问卷", showAdLabel: true },
    { targetUrl: "buaa-classhopper://announcement/1", buttonText: "参与问卷", showAdLabel: true },
  ])("renders a text banner at the top of the schedule ($targetUrl, $buttonText)", async ({ targetUrl, buttonText, showAdLabel }) => {
    adDelivery = { format: "banner", items: [{
      placementId: "photo", targetUrl: null,
      content: { imageUrl: "https://example.com/survey.png", title: "图片广告" },
    }] };
    textAdDelivery = { format: "banner", items: [{
      targetUrl, showAdLabel, content: { presentation: "text", title: "填写满意度调查", buttonText },
    }] };
    mount("/app/schedule/2026-10-27");

    const region = await screen.findByRole("complementary", { name: "文字广告" });
    const banner = within(region);
    expect(screen.getByRole("main").firstElementChild).toBe(region);
    const calendar = screen.getByRole("region", { name: "课表日期" });
    expect(region.nextElementSibling).toBe(calendar);
    const photo = await screen.findByRole("img", { name: "图片广告" });
    expect(calendar.compareDocumentPosition(photo) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(banner.getByText("填写满意度调查")).toBeTruthy();
    expect(!!banner.queryByText("广告")).toBe(showAdLabel);
    expect(banner.queryByRole("img")).toBeNull();
    expect(banner.queryByRole("button")).toBeNull();
    if (targetUrl?.startsWith("https:")) {
      const link = banner.getByRole("link", { name: /填写满意度调查/ });
      expect(link.getAttribute("href")).toBe(targetUrl);
      expect(link.tabIndex).toBe(0);
      expect(link.querySelector("svg") !== null).toBe(!buttonText);
      if (buttonText) expect(within(link).getByText(buttonText)).toBeTruthy();
    } else {
      expect(banner.queryByRole("link")).toBeNull();
      expect(banner.queryByText(buttonText)).toBeNull();
      expect(region.querySelector("svg")).toBeNull();
    }
  });

  it.each([null, { format: "banner", items: [] }])("keeps the photo ad visible when the text slot is unavailable (%j)", async (response) => {
    textAdDelivery = response;
    adDelivery = { format: "banner", items: [{
      placementId: "photo", targetUrl: null,
      content: { imageUrl: "https://example.com/survey.png", title: "图片广告" },
    }] };
    mount("/app/schedule/2026-10-27");
    expect(await screen.findByRole("img", { name: "图片广告" })).toBeTruthy();
    expect(callsTo("/ads/slots/web-app-text-banner")).toBeGreaterThan(0);
    expect(screen.queryByRole("complementary", { name: "文字广告" })).toBeNull();
    expect(screen.getByRole("main").firstElementChild).toBe(screen.getByRole("region", { name: "课表日期" }));
  });

  it.each([
    ["0xFFF4FBF6", "0x80193B2D", "#F4FBF6FF", "#193B2D80"],
    ["blue", "#fff", "", ""],
  ])("converts ARGB colors to CSS and ignores invalid values (%s, %s)", async (backgroundColor, textColor, background, color) => {
    textAdDelivery = { format: "banner", items: [{
      targetUrl: null,
      content: { presentation: "text", title: "课表体验调查", backgroundColor, textColor },
    }] };
    mount("/app/schedule/2026-10-27");
    const row = (await screen.findByText("课表体验调查")).parentElement!;
    expect(row.style.getPropertyValue("--text-banner-background")).toBe(background);
    expect(row.style.getPropertyValue("--text-banner-color")).toBe(color);
  });

  it.each(["/app/account", "/app/announcements", "/app/announcements/notice"])("shows the text banner first on %s", async (path) => {
    textAdDelivery = { format: "banner", items: [{
      targetUrl: null, content: { presentation: "text", title: "网站通知" },
    }] };
    mount(path, "guest");
    const region = await screen.findByRole("complementary", { name: "文字广告" });
    expect(screen.getByRole("main").firstElementChild).toBe(region);
  });

  it("updates the carousel dots and ad label when switching placements", async () => {
    const surveyUrl = "https://example.com/survey";
    const announcementUrl = "https://example.com/app/announcements/announcement";
    adDelivery = {
      format: "carousel",
      items: [
        {
          placementId: "survey",
          showAdLabel: true,
          targetUrl: surveyUrl,
          content: { imageUrl: "https://example.com/survey.png", title: "满意度调查" },
        },
        {
          placementId: "announcement",
          showAdLabel: false,
          targetUrl: announcementUrl,
          content: { imageUrl: "https://example.com/announcement.png", title: "" },
        },
      ],
    };

    mount("/app/schedule/2026-10-27");
    const banner = within(await screen.findByRole("complementary", { name: "广告" }));
    expect(banner.getByRole("img", { name: "满意度调查" }).getAttribute("src"))
      .toBe("https://example.com/survey.png");
    expect(banner.getByRole("link").getAttribute("href")).toBe(surveyUrl);
    expect(banner.getByText("广告")).toBeTruthy();
    expect(banner.getAllByRole("button")).toHaveLength(2);
    const indicators = banner.getByRole("group", { name: "第 1 张，共 2 张" });
    const dots = Array.from(indicators.querySelectorAll(".banner-dot"));
    expect(dots.map((dot) => dot.getAttribute("data-current"))).toEqual(["true", "false"]);

    fireEvent.click(banner.getByRole("button", { name: "下一张广告" }));
    expect(banner.getByRole("img", { name: "广告" }).getAttribute("src"))
      .toBe("https://example.com/announcement.png");
    expect(banner.getByRole("link").getAttribute("href")).toBe(announcementUrl);
    expect(within(banner.getByRole("link")).queryByText("广告")).toBeNull();
    expect(banner.getByText("广告").closest("[inert]")?.getAttribute("aria-hidden")).toBe("true");
    expect(banner.getByRole("group", { name: "第 2 张，共 2 张" })).toBe(indicators);
    expect(dots.map((dot) => dot.getAttribute("data-current"))).toEqual(["false", "true"]);

    fireEvent.click(banner.getByRole("button", { name: "上一张广告" }));
    expect(banner.getByRole("link").getAttribute("href")).toBe(surveyUrl);
    fireEvent.error(banner.getByRole("img"));
    expect(banner.getByRole("link").getAttribute("href")).toBe(announcementUrl);
    expect(banner.queryByRole("button")).toBeNull();
    expect(banner.queryByRole("group")).toBeNull();
    fireEvent.error(banner.getByRole("img"));
    expect(screen.queryByRole("complementary", { name: "广告" })).toBeNull();
  });

  it("resumes automatic rotation ten seconds after the most recent manual switch", async () => {
    adDelivery = {
      format: "carousel",
      items: ["survey", "announcement"].map((placementId) => ({
        placementId,
        targetUrl: null,
        content: { imageUrl: `https://example.com/${placementId}.png`, title: placementId },
      })),
    };

    vi.useFakeTimers();
    try {
      mount("/app/schedule/2026-10-27");
      const banner = within(await vi.waitFor(() => screen.getByRole("complementary", { name: "广告" })));
      const next = banner.getByRole("button", { name: "下一张广告" });
      fireEvent.click(next);
      act(() => vi.advanceTimersByTime(7_000));
      expect(banner.getByRole("img", { name: "announcement" })).toBeTruthy();

      fireEvent.click(next);
      act(() => vi.advanceTimersByTime(9_999));
      expect(banner.getByRole("img", { name: "survey" })).toBeTruthy();

      act(() => vi.advanceTimersByTime(1));
      expect(banner.getByRole("img", { name: "announcement" })).toBeTruthy();
      act(() => vi.advanceTimersByTime(6_000));
      expect(banner.getByRole("img", { name: "survey" })).toBeTruthy();
    } finally {
      cleanup();
      vi.useRealTimers();
    }
  });

  it("keeps showing a single banner and defaults to displaying its ad label", async () => {
    adDelivery = {
      format: "banner",
      items: [{
        placementId: "survey",
        targetUrl: null,
        content: { imageUrl: "https://example.com/survey.png", title: "满意度调查" },
      }],
    };

    mount("/app/schedule/2026-10-27");
    const banner = within(await screen.findByRole("complementary", { name: "广告" }));
    expect(banner.getByRole("img", { name: "满意度调查" })).toBeTruthy();
    expect(banner.getByText("广告")).toBeTruthy();
    expect(banner.queryByRole("button")).toBeNull();
  });

  it("loads authorization after session restoration and reuses it across app routes", async () => {
    const view = mount("/app/account", "loading");
    expect(callsTo("/authorization")).toBe(0);
    act(() => view.setSession({ phase: "ready", profile: { id: "user-1" }, error: null }));
    await screen.findByText("已完成授权");
    const authorizedIdentity = within(screen.getByLabelText("已授权的北航身份"));
    expect(authorizedIdentity.getByText(identity.studentName)).toBeTruthy();
    expect(authorizedIdentity.getByText(identity.studentId)).toBeTruthy();
    expect(authorizedIdentity.getByText(identity.academyName)).toBeTruthy();
    const checks = callsTo("/authorization");
    expect(checks).toBe(1);
    fireEvent.click(screen.getByRole("link", { name: "课表" }));
    await screen.findAllByText("矩阵理论与应用");
    expect(callsTo("/authorization")).toBe(checks);
  });

  it("hides the academy row when the authorized identity has no academy", async () => {
    const original = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation((input, init) => {
      if (!String(input).endsWith("/authorization")) return original(input, init);
      return Promise.resolve(Response.json({
        code: 1,
        data: {
          authorized: true,
          authorizedAt: "2026-10-27T00:00:00Z",
          identity: { ...identity, academyName: null },
        },
      }));
    });
    mount("/app/account");
    const details = within(await screen.findByLabelText("已授权的北航身份"));
    expect(details.getByText(identity.studentName)).toBeTruthy();
    expect(details.getByText(identity.studentId)).toBeTruthy();
    expect(details.queryByText("学院")).toBeNull();
    expect(details.queryByText("未提供")).toBeNull();
  });

  it("loads a separate authorization result after switching accounts", async () => {
    authorized = false;
    const view = mount("/app/account");
    await screen.findByText("请在 App 内完成授权");
    expect(screen.queryByLabelText("已授权的北航身份")).toBeNull();
    const checks = callsTo("/authorization");
    authorized = true;
    act(() => view.setSession({ phase: "ready", profile: { id: "user-2" }, error: null }));
    await screen.findByText("已完成授权");
    expect(callsTo("/authorization")).toBe(checks + 1);
    fireEvent.click(screen.getByRole("link", { name: "课表" }));
    await screen.findAllByText("矩阵理论与应用");
    expect(callsTo("/authorization")).toBe(checks + 1);
  });

  it("reuses authorization across dates and course details", async () => {
    mount("/app/schedule/2026-10-27");
    await screen.findAllByText("矩阵理论与应用");
    const checks = callsTo("/authorization");
    expect(checks).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: /2026-10-28 星期三/ }));
    await screen.findAllByText("矩阵理论与应用");
    expect(callsTo("course-schedules?date=2026-10-28")).toBeGreaterThan(0);
    await openCourse();
    await waitFor(() => expect(screen.getByRole("button", { name: "立即签到" }).hasAttribute("disabled")).toBe(false));
    expect(callsTo("/authorization")).toBe(checks);
  });

  it("keeps an unauthorized result while changing dates, focusing and reconnecting until manual refresh", async () => {
    authorized = false;
    mount("/app/schedule/2026-10-27");
    const refresh = await screen.findByRole("button", { name: "刷新状态" });
    await waitFor(() => expect(refresh.hasAttribute("disabled")).toBe(false));
    const checks = callsTo("/authorization");
    fireEvent.click(screen.getByRole("button", { name: /2026-10-28 星期三/ }));
    fireEvent.click(screen.getByRole("button", { name: "下一周" }));
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    onlineManager.setOnline(false);
    onlineManager.setOnline(true);
    await waitFor(() => expect(screen.getByRole("button", { name: "刷新状态" }).hasAttribute("disabled")).toBe(false));
    expect(callsTo("/authorization")).toBe(checks);
    expect(callsTo("course-schedules")).toBe(0);
    authorized = true;
    fireEvent.click(screen.getByRole("button", { name: "刷新状态" }));
    await screen.findAllByText("矩阵理论与应用");
    expect(callsTo("/authorization")).toBe(checks + 1);
    expect(callsTo("course-schedules?date=2026-11-04")).toBeGreaterThan(0);
  });

  it("shares the unauthorized result across account, announcements and schedule until manual refresh", async () => {
    authorized = false;
    mount("/app/schedule/2026-10-27");
    await screen.findByText("请在 App 内完成授权");
    const checks = callsTo("/authorization");
    fireEvent.click(screen.getByRole("link", { name: "我的" }));
    await screen.findByText("请在 App 内完成授权");
    expect(callsTo("/authorization")).toBe(checks);
    fireEvent.click(screen.getByRole("link", { name: "公告" }));
    await screen.findByText("暂时无法加载");
    authorized = true;
    fireEvent.click(screen.getByRole("link", { name: "课表" }));
    await screen.findByText("请在 App 内完成授权");
    expect(callsTo("/authorization")).toBe(checks);
    expect(callsTo("course-schedules")).toBe(0);
    fireEvent.click(screen.getByRole("button", { name: "刷新状态" }));
    await screen.findAllByText("矩阵理论与应用");
    expect(callsTo("/authorization")).toBe(checks + 1);
    fireEvent.click(screen.getByRole("link", { name: "我的" }));
    await screen.findByText("已完成授权");
    expect(callsTo("/authorization")).toBe(checks + 1);
  });

  it("loads authorization on direct announcement entry and shares the result with account and schedule", async () => {
    mount("/app/announcements");
    await screen.findByText("暂时无法加载");
    const checks = callsTo("/authorization");
    expect(checks).toBeGreaterThan(0);
    expect(callsTo("course-schedules")).toBe(0);
    fireEvent.click(screen.getByRole("link", { name: "我的" }));
    await screen.findByText("已完成授权");
    fireEvent.click(screen.getByRole("link", { name: "课表" }));
    await screen.findAllByText("矩阵理论与应用");
    expect(callsTo("/authorization")).toBe(checks);
  });

  it("checks authorization again after leaving and reentering app, before loading courses", async () => {
    mount("/app/schedule/2026-10-27");
    await screen.findAllByText("矩阵理论与应用");
    fireEvent.click(screen.getByRole("link", { name: "离开应用" }));
    await screen.findByRole("heading", { name: "课程安排，随时掌握。" });
    const schedules = callsTo("course-schedules");
    const checks = callsTo("/authorization");
    authorized = false;
    const original = vi.mocked(fetch).getMockImplementation()!;
    let finish: (() => void) | undefined;
    vi.mocked(fetch).mockImplementation((input, init) => {
      if (!String(input).endsWith("/authorization")) return original(input, init);
      return new Promise<Response>((resolve) => {
        finish = () => resolve(Response.json({ code: 1, data: { authorized: false, authorizedAt: null, identity: null } }));
      });
    });
    fireEvent.click(screen.getByRole("link", { name: "重新进入应用" }));
    await waitFor(() => expect(finish).toBeTypeOf("function"));
    expect(callsTo("course-schedules")).toBe(schedules);
    finish!();
    await screen.findByText("请在 App 内完成授权");
    expect(callsTo("/authorization")).toBeGreaterThan(checks);
    expect(callsTo("course-schedules")).toBe(schedules);
  });

  it("keeps an authorization failure across app routes until manually retried", async () => {
    const original = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation((input, init) => {
      if (String(input).endsWith("/authorization"))
        return Promise.resolve(Response.json({ code: 0, msg: "授权查询失败", data: null }, { status: 503 }));
      return original(input, init);
    });
    mount("/app/account");
    await screen.findByText("授权查询失败");
    const checks = callsTo("/authorization");
    fireEvent.click(screen.getByRole("link", { name: "课表" }));
    await screen.findByText("授权查询失败");
    expect(callsTo("/authorization")).toBe(checks);
    expect(callsTo("course-schedules")).toBe(0);
    vi.mocked(fetch).mockImplementation(original);
    fireEvent.click(screen.getByRole("button", { name: "重试" }));
    await screen.findAllByText("矩阵理论与应用");
    expect(callsTo("/authorization")).toBe(checks + 1);
    fireEvent.click(screen.getByRole("link", { name: "我的" }));
    await screen.findByText("已完成授权");
    expect(callsTo("/authorization")).toBe(checks + 1);
  });

  it("does not reload courses when a manual authorization check confirms revocation", async () => {
    mount("/app/schedule/2026-10-27");
    await screen.findAllByText("矩阵理论与应用");
    const original = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation((input, init) => {
      if (String(input).includes("course-schedules"))
        return Promise.resolve(Response.json({
          code: 0,
          msg: "请在 App 内完成授权",
          data: { reason: "ICLASS_AUTHORIZATION_REQUIRED" },
        }, { status: 403 }));
      return original(input, init);
    });
    fireEvent.click(screen.getByRole("button", { name: "刷新课表" }));
    const refresh = await screen.findByRole("button", { name: "刷新状态" });
    const schedules = callsTo("course-schedules");
    const checks = callsTo("/authorization");
    authorized = false;
    fireEvent.click(refresh);
    await waitFor(() => expect(callsTo("/authorization")).toBe(checks + 1));
    await waitFor(() => expect(screen.getByRole("button", { name: "刷新状态" }).hasAttribute("disabled")).toBe(false));
    expect(callsTo("course-schedules")).toBe(schedules);
  });

  describe.each([
    [false, false, "未签到", "circle", "unsigned"],
    [false, true, "已预约", "calendar-check", "reserved"],
    [true, false, "已签到", "check", "signed"],
    [true, true, "已签到", "check", "signed"],
  ] as const)("signed=%s reserved=%s", (isSigned, isReserved, label, icon, state) => {
    it.each(["list", "detail"] as const)("renders the %s status and decorative icon", async (variant) => {
      signed = isSigned;
      reserved = isReserved;
      mount("/app/schedule/2026-10-27");
      if (variant === "detail") await openCourse();
      await screen.findAllByText("矩阵理论与应用");
      const status = document.querySelector(variant === "list" ? ".course-status" : ".detail-status");
      expect(status?.textContent).toBe(label);
      expect(status?.classList.contains(state)).toBe(true);
      const svg = status?.querySelector("svg");
      expect(svg?.classList.contains(`lucide-${icon}`)).toBe(true);
      expect(svg?.getAttribute("width")).toBe("16");
      expect(svg?.getAttribute("height")).toBe("16");
      expect(svg?.getAttribute("aria-hidden")).toBe("true");
      if (variant === "detail" && !isSigned)
        await waitFor(() => expect(screen.getByRole("button", { name: "立即签到" }).hasAttribute("disabled")).toBe(false));
      if (variant === "detail" && isSigned)
        expect(within(screen.getByRole("dialog")).queryByRole("button", { name: /签到/ })).toBeNull();
    });
  });

  it("refreshes a reserved course after manual sign-in and when returning to the schedule", async () => {
    vi.spyOn(Date, "now").mockReturnValue(outsideSignWindow);
    reserved = true;
    mount("/app/schedule/2026-10-27");
    const status = await screen.findByText("已预约");
    fireEvent.click(status.closest("button")!);
    const sign = await screen.findByRole("button", { name: "立即签到" });
    await waitFor(() => expect(sign.hasAttribute("disabled")).toBe(false));
    fireEvent.click(sign);
    fireEvent.click(await screen.findByRole("button", { name: "仍要签到" }));
    expect(await screen.findByRole("heading", { name: "签到成功" })).toBeTruthy();
    expect(screen.queryByText("已预约")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "关闭课程详情" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await screen.findAllByText("矩阵理论与应用");
    expect(document.querySelector(".course-status")?.textContent).toBe("已签到");
    expect(screen.queryByText("已预约")).toBeNull();
    expect(posts).toEqual([{ date: "2026-10-27", courseScheduleId: "one" }]);
  });

  it("opens details over the mounted schedule without resetting scroll and restores focus on close", async () => {
    sessionStorage.setItem("schedule-scroll:2026-10-27", "120");
    mount("/app/schedule/2026-10-27");
    const row = (await screen.findAllByRole("button", { name: /未签到 矩阵理论与应用/ }))[0];
    const list = document.querySelector(".course-list");
    await waitFor(() => expect(window.scrollTo).toHaveBeenCalledWith(0, 120));
    vi.mocked(window.scrollTo).mockClear();
    fireEvent.click(row);
    const sheet = await screen.findByRole("dialog", { name: "矩阵理论与应用" });
    expect(screen.getByTestId("location").textContent).toBe("/app/schedule/2026-10-27");
    expect(within(sheet).getByText("课程编号")).toBeTruthy();
    expect(within(sheet).getByText("时间").nextElementSibling?.textContent).toBe("2026-10-27 09:50–10:35");
    expect(within(sheet).queryByText("日期")).toBeNull();
    expect(within(sheet).queryByRole("button", { name: "刷新状态" })).toBeNull();
    expect(document.querySelector(".course-list")).toBe(list);
    expect(list?.isConnected).toBe(true);
    expect(window.scrollTo).not.toHaveBeenCalled();
    fireEvent.click(within(sheet).getByRole("button", { name: "关闭课程详情" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(row));
    expect(screen.getByTestId("location").textContent).toBe("/app/schedule/2026-10-27");
    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it("closes a course sheet with Escape and stays on the same schedule URL", async () => {
    mount("/app/schedule/2026-10-27");
    await openCourse();
    fireEvent.keyDown(document, { key: "Escape", code: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByRole("region", { name: "当日课程" })).toBeTruthy();
    expect(document.querySelector(".detail-navigation")).toBeNull();
    expect(screen.getByTestId("location").textContent).toBe("/app/schedule/2026-10-27");
  });

  it("cancels the outside-window confirmation without closing the course sheet or sending a sign-in", async () => {
    vi.spyOn(Date, "now").mockReturnValue(outsideSignWindow);
    mount("/app/schedule/2026-10-27");
    await openCourse();
    const sign = await screen.findByRole("button", { name: "立即签到" });
    await waitFor(() => expect(sign.hasAttribute("disabled")).toBe(false));
    fireEvent.click(sign);
    const confirm = await screen.findByRole("alertdialog");
    expect(posts).toHaveLength(0);
    expect(requestSignIn.mock.calls).toEqual([["before"]]);
    expect(finishSignInAnalytics).not.toHaveBeenCalled();
    fireEvent.click(within(confirm).getByRole("button", { name: "取消" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(screen.getByRole("dialog", { name: "矩阵理论与应用" })).toBeTruthy();
    expect(posts).toHaveLength(0);
    expect(finishSignInAnalytics.mock.calls).toEqual([[{
      outcome: "cancelled", confirmation: "declined", cancel_reason: "user_declined", duration_ms: 0,
    }]]);
  });

  it("refreshes the schedule when a pending sign-in finishes after the sheet closes", async () => {
    vi.spyOn(Date, "now").mockReturnValue(insideSignWindow);
    const original = vi.mocked(fetch).getMockImplementation()!;
    let finish: (() => void) | undefined;
    vi.mocked(fetch).mockImplementation((input, init) => {
      if (!String(input).includes("sign-ins")) return original(input, init);
      return new Promise<Response>((resolve) => {
        finish = () => {
          signed = true;
          resolve(Response.json({ code: 1, data: { alreadySigned: false } }));
        };
      });
    });
    mount("/app/schedule/2026-10-27");
    await openCourse();
    const sign = await screen.findByRole("button", { name: "立即签到" });
    await waitFor(() => expect(sign.hasAttribute("disabled")).toBe(false));
    fireEvent.click(sign);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await waitFor(() => expect(finish).toBeTypeOf("function"));
    fireEvent.click(screen.getByRole("button", { name: "关闭课程详情" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    finish!();
    await waitFor(() => expect(document.querySelector(".course-status")?.textContent).toBe("已签到"));
    expect(requestSignIn).toHaveBeenCalledTimes(1);
    expect(finishSignInAnalytics).toHaveBeenCalledWith({
      outcome: "success", confirmation: "not_required", duration_ms: expect.any(Number),
    });
  });

  it("shows the campus rejection with close and retry actions", async () => {
    vi.spyOn(Date, "now").mockReturnValue(outsideSignWindow);
    const original = vi.mocked(fetch).getMockImplementation()!;
    const postSignIn = vi.fn(() => Promise.resolve(Response.json({
      code: 0,
      msg: "签到时间有误！",
      data: { reason: "SIGN_REJECTED" },
    }, { status: 409 })));
    vi.mocked(fetch).mockImplementation((input, init) => {
      if (!String(input).includes("sign-ins")) return original(input, init);
      return postSignIn();
    });
    mount("/app/schedule/2026-10-27");
    const sheet = await openCourse();
    const sign = await within(sheet).findByRole("button", { name: "立即签到" });
    await waitFor(() => expect(sign.hasAttribute("disabled")).toBe(false));
    fireEvent.click(sign);
    fireEvent.click(await screen.findByRole("button", { name: "仍要签到" }));
    expect(await within(sheet).findByRole("heading", { name: "签到失败" })).toBeTruthy();
    expect(await within(sheet).findByText("签到时间有误！")).toBeTruthy();
    expect(finishSignInAnalytics).toHaveBeenCalledWith({
      outcome: "failure", confirmation: "accepted", duration_ms: expect.any(Number),
    });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    const retry = within(sheet).getByRole("button", { name: "重试" });
    expect(retry.classList.contains("border")).toBe(true);
    expect(within(sheet).getByRole("button", { name: "关闭" }).classList.contains("bg-primary")).toBe(true);
    fireEvent.click(retry);
    fireEvent.click(await screen.findByRole("button", { name: "取消" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(postSignIn).toHaveBeenCalledTimes(1);
    fireEvent.click(retry);
    fireEvent.click(await screen.findByRole("button", { name: "仍要签到" }));
    await waitFor(() => expect(postSignIn).toHaveBeenCalledTimes(2));
    fireEvent.click(await within(sheet).findByRole("button", { name: "关闭" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it.each([
    { outcome: "already_signed", title: "该课程已签到", status: 200, data: { alreadySigned: true } },
    { outcome: "unknown", title: "签到结果未确认", status: 502, data: { reason: "SIGN_RESULT_UNKNOWN" } },
  ])("records the $outcome sign-in result", async ({ outcome, title, status, data }) => {
    vi.spyOn(Date, "now").mockReturnValue(insideSignWindow);
    const original = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      if (!String(input).includes("sign-ins")) return original(input, init);
      return Response.json({ code: status === 200 ? 1 : 0, data }, { status });
    });
    mount("/app/schedule/2026-10-27");
    const sheet = await openCourse();
    const sign = await within(sheet).findByRole("button", { name: "立即签到" });
    await waitFor(() => expect(sign.hasAttribute("disabled")).toBe(false));
    fireEvent.click(sign);
    expect(await within(sheet).findByRole("heading", { name: title })).toBeTruthy();
    expect(requestSignIn).toHaveBeenCalledTimes(1);
    expect(finishSignInAnalytics.mock.calls).toEqual([[{
      outcome, confirmation: "not_required", duration_ms: expect.any(Number),
    }]]);
  });

  it("uses SSO logout from the account page", () => {
    mount("/app/account");
    fireEvent.click(screen.getByRole("button", { name: "退出登录" }));
    expect(logout).toHaveBeenCalledTimes(1);
  });
  it("reserves the root for the public page without the application navigation", () => {
    render(
      <MemoryRouter initialEntries={["/"]}>
        <App />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { level: 1, name: "课程安排，随时掌握。" })).toBeTruthy();
    for (const link of screen.getAllByRole("link", { name: "进入网页版" })) {
      expect(link.getAttribute("href")).toBe("/app");
    }
    const footerLinks = within(screen.getByRole("navigation", { name: "关于项目" })).getAllByRole("link");
    expect(footerLinks.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["用户协议与隐私政策", "/privacy-and-terms"],
      ["开源情况", "/open-source"],
    ]);
    expect(screen.queryByRole("navigation", { name: "主导航" })).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });
  it("opens privacy terms without a session provider, API requests or application navigation", () => {
    render(
      <MemoryRouter initialEntries={["/privacy-and-terms"]}>
        <App />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { level: 1, name: "用户协议与隐私" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "aidan.06233@gmail.com" }).getAttribute("href"))
      .toBe("mailto:aidan.06233@gmail.com");
    expect(screen.queryByRole("navigation", { name: "主导航" })).toBeNull();
    expect(document.title).toBe("用户协议与隐私 | BUAA ClassHopper");
    expect(fetch).not.toHaveBeenCalled();
  });
  it.each(["/open-source", "/open-source/"])("shows repository availability at %s without a session", (path) => {
    render(
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { level: 1, name: "开源情况" })).toBeTruthy();
    expect(screen.getAllByRole("term").map((term) => term.textContent))
      .toEqual(["安卓端仓库", "后端仓库", "网页端仓库"]);
    expect(screen.getByText(/面向北航学生的 Android 客户端/)).toBeTruthy();
    expect(screen.getByText(/网页端授权、公告和版本管理/)).toBeTruthy();
    expect(screen.getByText(/完成授权后可查询课表和签到/)).toBeTruthy();
    expect(screen.getByText("暂未公开，敬请期待")).toBeTruthy();
    expect(screen.getAllByRole("link")).toHaveLength(2);
    expect(screen.getByRole("link", { name: "GitHub · api-platform" }).getAttribute("href"))
      .toBe("https://github.com/AidanRao/api-platform");
    expect(screen.getByRole("link", { name: "GitHub · BUAA-ClassHopper-Web" }).getAttribute("href"))
      .toBe("https://github.com/AidanRao/BUAA-ClassHopper-Web");
    expect(document.title).toBe("开源情况 | BUAA ClassHopper");
    expect(fetch).not.toHaveBeenCalled();
  });
  it("opens the application at /app and keeps all navigation under that prefix", () => {
    mount("/app", "guest");
    expect(screen.getByRole("link", { name: "课表" }).getAttribute("href"))
      .toBe("/app/schedule");
    expect(screen.getByRole("link", { name: "公告" }).getAttribute("href"))
      .toBe("/app/announcements");
    expect(screen.getByRole("link", { name: "我的" }).getAttribute("href"))
      .toBe("/app/account");
    expect(screen.getByRole("link", { name: "去登录" }).getAttribute("href"))
      .toMatch(/^\/app\/login\?returnTo=%2Fapp%2Fschedule%2F/);
  });
  it("keeps announcement details and the back link under /app", async () => {
    const announcement = { id: "notice", title: "测试公告", content: "公告正文" };
    vi.mocked(fetch).mockImplementation(async (input) => Response.json({
      code: 1,
      data: String(input).includes("/announcement/notice")
        ? announcement
        : { items: [announcement], page: 1, pageSize: 10, total: 1 },
    }));
    mount("/app/announcements", "guest");
    const link = await screen.findByRole("link", { name: "测试公告" });
    expect(link.getAttribute("href")).toBe("/app/announcements/notice");
    fireEvent.click(link);
    expect(await screen.findByText("公告正文")).toBeTruthy();
    expect(screen.getByRole("link", { name: "返回" }).getAttribute("href"))
      .toBe("/app/announcements");
  });
  it("starts SSO once after clicking account login and preserves the return path", async () => {
    mount("/app/account", "guest");
    fireEvent.click(screen.getByRole("link", { name: "去登录" }));
    await waitFor(() =>
      expect(beginLogin).toHaveBeenCalledExactlyOnceWith("/app/account"),
    );
    const status = screen.getByText("正在前往统一身份认证…");
    expect(status.closest("section")?.querySelector(".lucide-loader-circle")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "去登录" })).toBeNull();
  });
  it("starts SSO automatically for direct login links under Strict Mode", async () => {
    mount("/app/login?returnTo=%2Fapp%2Fschedule%2F2026-10-27%2Fone", "guest");
    await waitFor(() =>
      expect(beginLogin).toHaveBeenCalledExactlyOnceWith(
        "/app/schedule/2026-10-27/one",
      ),
    );
  });
  it("waits for session restoration instead of starting a second login", () => {
    mount("/app/login?returnTo=%2Fapp%2Faccount", "loading");
    expect(screen.getByText("正在恢复登录…")).toBeTruthy();
    expect(beginLogin).not.toHaveBeenCalled();
    cleanup();
    mount("/app/login?returnTo=%2Fapp%2Faccount", "ready");
    expect(screen.getByText("退出登录")).toBeTruthy();
    expect(beginLogin).not.toHaveBeenCalled();
  });
  it("offers a retry only when automatic SSO navigation fails", async () => {
    beginLogin.mockRejectedValueOnce(new Error("无法打开登录页面"));
    mount("/app/login?returnTo=%2Fapp%2Faccount", "guest");
    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      "无法打开登录页面",
    );
    expect(beginLogin).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "重试" }));
    await waitFor(() => expect(beginLogin).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("button", { name: "重试" })).toBeNull();
  });
  it("shows the login spinner on the OAuth callback until an error arrives", async () => {
    const currentUrl = window.location.href;
    completeLogin.mockRejectedValueOnce(new Error("登录请求已过期"));
    try {
      mount("/oauth/callback", "loading");
      const status = screen.getByText("正在完成登录…");
      expect(status.closest("section")?.querySelector(".lucide-loader-circle")).toBeTruthy();
      const error = await screen.findByText("登录请求已过期");
      expect(error.closest("section")?.querySelector(".lucide-loader-circle")).toBeNull();
      expect(screen.getByRole("link", { name: "重新登录" })).toBeTruthy();
      expect(completeLogin).toHaveBeenCalledTimes(1);
    } finally {
      history.replaceState(history.state, "", currentUrl);
    }
  });
  it("uses the SSO avatar_url field and falls back when an image cannot load", () => {
    mount("/app/account", "ready", {
      id: "user-1",
      username: "同学",
      avatar_url: "https://images.example.com/avatar.jpg",
    });
    const avatar = screen.getByRole("img", { name: "用户头像" });
    expect(avatar.getAttribute("src")).toBe(
      "https://images.example.com/avatar.jpg",
    );
    fireEvent.error(avatar);
    expect(screen.queryByRole("img", { name: "用户头像" })).toBeNull();
    expect(document.querySelector(".profile-avatar svg")).toBeTruthy();
    cleanup();
    mount("/app/account", "ready", { id: "user-2", avatar_url: null });
    expect(screen.queryByRole("img", { name: "用户头像" })).toBeNull();
    expect(document.querySelector(".profile-avatar svg")).toBeTruthy();
  });
  it("renders upstream rows independently with sign states instead of period numbers", async () => {
    mount("/app/schedule/2026-10-27");
    await waitFor(() =>
      expect(screen.getAllByText("矩阵理论与应用")).toHaveLength(2),
    );
    expect(screen.getAllByText("未签到")).toHaveLength(2);
    expect(screen.getAllByText(/王福祥、另一位教师/)).toHaveLength(2);
    expect(
      screen
        .getByRole("button", { name: /2026-10-27 星期二/ })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "下一周" }));
    expect(
      screen
        .getByRole("button", { name: /2026-11-03 星期二/ })
        .getAttribute("aria-pressed"),
    ).toBe("true");
  });
  it("restores the saved schedule scroll position under Strict Mode", async () => {
    sessionStorage.setItem("schedule-scroll:2026-10-27", "120");
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) =>
      window.setTimeout(() => callback(performance.now()), 0),
    );
    vi.stubGlobal("cancelAnimationFrame", (id: number) =>
      window.clearTimeout(id),
    );
    mount("/app/schedule/2026-10-27");
    await waitFor(() => expect(window.scrollTo).toHaveBeenCalledWith(0, 120));
  });
  it("switches the same sheet from pending to success while the schedule refresh is pending", async () => {
    vi.spyOn(Date, "now").mockReturnValue(outsideSignWindow);
    const original = vi.mocked(fetch).getMockImplementation()!;
    let finishSignIn: (() => void) | undefined;
    let finishRefresh: (() => void) | undefined;
    vi.mocked(fetch).mockImplementation((input, init) => {
      if (String(input).includes("sign-ins"))
        return new Promise<Response>((resolve) => {
          finishSignIn = () => resolve(original(input, init));
        });
      if (String(input).includes("course-schedules") && posts.length)
        return new Promise<Response>((resolve) => {
          finishRefresh = () => resolve(Response.json({ code: 0, msg: "暂时无法获取课表", data: null }, { status: 502 }));
        });
      return original(input, init);
    });
    mount("/app/schedule/2026-10-27");
    const sheet = await openCourse();
    const sign = await screen.findByRole("button", { name: "立即签到" });
    await waitFor(() => expect(sign.hasAttribute("disabled")).toBe(false));
    fireEvent.click(sign);
    const confirm = await screen.findByRole("button", { name: "仍要签到" });
    expect(finishSignIn).toBeUndefined();
    fireEvent.click(confirm);
    expect(await within(sheet).findByRole("heading", { name: "正在签到…" })).toBeTruthy();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(within(sheet).queryByRole("button", { name: "立即签到" })).toBeNull();
    await waitFor(() => expect(finishSignIn).toBeTypeOf("function"));
    act(() => finishSignIn!());
    expect(await within(sheet).findByRole("heading", { name: "签到成功" })).toBeTruthy();
    expect(posts).toEqual([{ date: "2026-10-27", courseScheduleId: "one" }]);
    await waitFor(() => expect(finishRefresh).toBeTypeOf("function"));
    act(() => finishRefresh!());
    fireEvent.click(within(sheet).getByRole("button", { name: "关闭" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await screen.findByText("暂时无法获取课表")).toBeTruthy();
  });
  it("shows login and App authorization prompts without a loginName input", async () => {
    mount("/app/schedule/2026-10-27", "guest");
    expect(
      screen.getByRole("link", { name: "去登录" }).getAttribute("href"),
    ).toContain("returnTo=");
    cleanup();
    authorized = false;
    mount("/app/schedule/2026-10-27");
    expect(await screen.findByText("请在 App 内完成授权")).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
  });
  it("handles invalid dates and no longer exposes a course detail route", async () => {
    mount("/app/schedule/2026-02-30");
    expect(screen.getByText("日期无效")).toBeTruthy();
    cleanup();
    mount("/app/schedule/2026-10-27/missing");
    expect(await screen.findByText("页面不存在")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
