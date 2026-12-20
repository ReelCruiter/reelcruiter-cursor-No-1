import { Link, useLocation, useSearchParams } from "react-router-dom";
import { Rss, Bell, PlusSquare, MessageSquare, Briefcase, Users } from "lucide-react";
import { useUnreadMessageCount } from "@/lib/messaging";
import { useUnreadNotificationCount } from "@/lib/notificationsCount";
import { formatBadgeCount } from "@/lib/notificationCopy";
import { useUserMode } from "@/lib/userMode";
import { bottomTabs, isFeedTabActive, isPrimaryTabActive } from "@/lib/navTabs";

const Navbar = () => {
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { mode } = useUserMode();
  const isHiring = mode === "hiring";
  const { count: unreadMessages } = useUnreadMessageCount(mode);
  const { count: unreadNotifications } = useUnreadNotificationCount();

  const segmentParam = searchParams.get("segment");

  // Step 4.2: five bottom tabs, Feed / Jobs or Candidates / Upload
  // / Messages / Alerts. The Profile tab is gone: the profile
  // lives behind the top bar avatar, so the bottom bar stays
  // focused on finding jobs and candidates. On /profile no tab is
  // highlighted, which is fine. Badges keep reading the shared
  // stores from Step 3.3b, unchanged.
  const tabIcons = {
    feed: Rss,
    primary: isHiring ? Users : Briefcase,
    upload: PlusSquare,
    messages: MessageSquare,
    notifications: Bell,
  } as const;
  const navLinks = bottomTabs(isHiring).map((tab) => ({
    ...tab,
    icon: tabIcons[tab.key],
    highlight: tab.key === "upload",
    active:
      tab.key === "feed"
        ? isFeedTabActive(location.pathname, segmentParam, isHiring)
        : tab.key === "primary"
        ? isPrimaryTabActive(location.pathname, segmentParam, isHiring)
        : location.pathname === tab.to,
  }));

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-50 bg-card border-t border-border shadow-[0_-2px_10px_hsl(var(--foreground)/0.06)]">
      <div className="flex items-center justify-around h-16 max-w-lg mx-auto px-2">
        {navLinks.map((link) => {
          const isActive = link.active;
          const Icon = link.icon;
          const badge =
            link.key === "messages" && unreadMessages > 0
              ? unreadMessages
              : link.key === "notifications" && unreadNotifications > 0
              ? unreadNotifications
              : 0;
          return (
            <Link
              key={link.key}
              to={link.to}
              replace
              className={`flex flex-col items-center justify-center gap-0.5 flex-1 min-w-0 py-1 rounded-lg transition-colors ${
                link.highlight && !isActive
                  ? "text-primary"
                  : isActive
                  ? "text-primary"
                  : "text-muted-foreground"
              }`}
              aria-current={isActive ? "page" : undefined}
            >
              <div
                className={`relative flex items-center justify-center w-10 h-10 rounded-full transition-colors ${
                  link.highlight
                    ? isActive
                      ? "bg-primary text-primary-foreground"
                      : "bg-primary/10 text-primary"
                    : isActive
                    ? "bg-primary/10"
                    : ""
                }`}
              >
                <Icon className={`${link.highlight ? "w-6 h-6" : "w-5 h-5"}`} />
                {badge > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-destructive text-destructive-foreground text-[10px] font-bold flex items-center justify-center border-2 border-card">
                    {formatBadgeCount(badge)}
                  </span>
                )}
              </div>
              <span className="text-[10px] font-medium leading-none truncate max-w-full">{link.label}</span>
            </Link>
          );
        })}
      </div>
      <div className="h-[env(safe-area-inset-bottom)]" />
    </nav>
  );
};

export default Navbar;
