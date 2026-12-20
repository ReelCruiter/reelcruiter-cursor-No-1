import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import AppSidebar from "./AppSidebar";
import Navbar from "./Navbar";
import TopBar from "./TopBar";
import { isBackToFeedTabRoot, isTabRootSentinel, shouldGoFeedOnPop } from "@/lib/tabBack";

/**
 * Native-style back for the tab shell (see lib/tabBack.ts): tab
 * switches replace history entries, back from a detail page
 * returns to its tab root, back from a non-Feed tab root goes
 * to Feed, and back from Feed is left to the browser.
 */
function useTabRootBackGuard() {
  const location = useLocation();
  const navigate = useNavigate();
  const armedForRef = useRef<string | null>(null);

  // Arm the sentinel when a non-Feed tab root becomes current.
  useEffect(() => {
    const { pathname, search } = location;
    if (!isBackToFeedTabRoot(pathname)) {
      armedForRef.current = null;
      return;
    }
    if (armedForRef.current === pathname) return;
    if (isTabRootSentinel(window.history.state)) {
      armedForRef.current = pathname;
      return;
    }
    window.history.pushState({ rcTabRoot: pathname }, "", `${pathname}${search}`);
    armedForRef.current = pathname;
  }, [location]);

  useEffect(() => {
    const onPopState = (event: PopStateEvent) => {
      const pathname = window.location.pathname;
      if (shouldGoFeedOnPop(event.state, pathname)) {
        armedForRef.current = null;
        navigate("/feed", { replace: true });
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [navigate]);
}

const Layout = ({ children }: { children: React.ReactNode }) => {
  useTabRootBackGuard();
  return (
    <div className="min-h-screen bg-background flex">
      <AppSidebar />
      <div className="flex-1 flex flex-col min-w-0 pb-20 lg:pb-0">
        <TopBar />
        <main className="flex-1 lg:px-2">{children}</main>
        <div className="lg:hidden">
          <Navbar />
        </div>
      </div>
    </div>
  );
};

export default Layout;
