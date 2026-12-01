import { Suspense, lazy, useEffect } from "react";
import {
  Link,
  NavLink,
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
} from "react-router";
import { ArrowLeft, CalendarDays, Megaphone, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NotFound } from "@/components/not-found";
import { TextBanner } from "@/components/text-banner";
import { AuthorizationProvider } from "@/auth/authorization-provider";
import { SchedulePage } from "@/pages/schedule";
const AnnouncementsPage = lazy(() =>
  import("@/pages/announcements").then((module) => ({
    default: module.AnnouncementsPage,
  })),
);
const AnnouncementDetailPage = lazy(() =>
  import("@/pages/announcements").then((module) => ({
    default: module.AnnouncementDetailPage,
  })),
);
import { AccountPage } from "@/pages/account";
import { LoginPage, CallbackPage } from "@/pages/login";
import { HomePage } from "@/pages/home";
import { OpenSourcePage } from "@/pages/open-source";
import { PrivacyAndTermsPage } from "@/pages/privacy-and-terms";
function Layout() {
  const location = useLocation();
  const announcement = /^\/app\/announcements\/.+/.test(location.pathname);
  const title = announcement
    ? "公告详情"
    : location.pathname.startsWith("/app/account")
      ? "我的"
      : location.pathname.startsWith("/app/announcements")
        ? "公告"
        : location.pathname.startsWith("/app/login")
          ? "登录"
          : "课表";
  useEffect(() => {
    document.title = `${title} | BUAA ClassHopper`;
    window.scrollTo(0, 0);
  }, [location.pathname, title]);
  return (
    <div className="app-shell">
      <main id="main">
        <TextBanner />
        {announcement && (
          <div className="detail-navigation">
            <Button variant="ghost" size="icon" asChild>
              <Link to="/app/announcements" aria-label="返回" data-analytics-id="back-to-announcements">
                <ArrowLeft size={20} />
              </Link>
            </Button>
          </div>
        )}
        <Suspense
          fallback={
            <p className="p-6 text-sm text-muted-foreground" role="status">
              加载中…
            </p>
          }
        >
          <Outlet />
        </Suspense>
      </main>
      <nav className="bottom-nav" aria-label="主导航">
        {[
          { to: "/app/schedule", name: "课表", Icon: CalendarDays, analyticsId: "nav-schedule" },
          { to: "/app/announcements", name: "公告", Icon: Megaphone, analyticsId: "nav-announcements" },
          { to: "/app/account", name: "我的", Icon: UserRound, analyticsId: "nav-account" },
        ].map(({ to, name, Icon, analyticsId }) => (
          <NavLink key={to} to={to} data-analytics-id={analyticsId}>
            <Icon size={21} strokeWidth={1.6} />
            <span>{name}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
export function App() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/privacy-and-terms" element={<PrivacyAndTermsPage />} />
      <Route path="/open-source" element={<OpenSourcePage />} />
      <Route path="/oauth/callback" element={<CallbackPage />} />
      <Route
        path="/app"
        element={<AuthorizationProvider><Layout /></AuthorizationProvider>}
      >
        <Route index element={<Navigate replace to="/app/schedule" />} />
        <Route path="schedule" element={<SchedulePage />} />
        <Route path="schedule/:date" element={<SchedulePage />} />
        <Route path="announcements" element={<AnnouncementsPage />} />
        <Route path="announcements/:id" element={<AnnouncementDetailPage />} />
        <Route path="account" element={<AccountPage />} />
        <Route path="login" element={<LoginPage />} />
        <Route
          path="*"
          element={
            <NotFound to="/app/schedule" action="返回课表" />
          }
        />
      </Route>
      <Route
        path="*"
        element={
          <main><NotFound /></main>
        }
      />
    </Routes>
  );
}
