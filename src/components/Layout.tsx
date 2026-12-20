import { useEffect } from "react";
import { useLocation, useNavigate, useNavigationType } from "react-router-dom";
import AppSidebar from "./AppSidebar";
import Navbar from "./Navbar";
import TopBar from "./TopBar";
import InstallPromptBanner from "./InstallPromptBanner";
import {
  handleTabLocation,
  handleTabPopState,
  registerTabNavigator,
} from "@/lib/tabNavigation";
import { useModeDeepLink } from "@/lib/useModeDeepLink";

/**
 * Native-style back for the tab shell (see lib/tabBack.ts):
 * tab switches replace and collapse history entries, back
 * from a detail page returns to its tab root, back from a
 * non-Feed tab root goes to Feed, and back from Feed is left
 * to the browser so the app can be exited naturally.
 */
function useTabRootBackGuard() {
  const location = useLocation();
  const navigate = useNavigate();
  const navKind = useNavigationType();

  useEffect(() => {
    registerTabNavigator(navigate);
  }, [navigate]);

  useEffect(() => {
    window.addEventListener("popstate", handleTabPopState);
    return () => window.removeEventListener("popstate", handleTabPopState);
  }, []);

  useEffect(() => {
    handleTabLocation(location.pathname, location.search, window.history.state, navKind);
  }, [location, navKind]);
}

const Layout = ({ children }: { children: React.ReactNode }) => {
  useTabRootBackGuard();
  useModeDeepLink();
  return (
    <div className="min-h-screen bg-background flex">
      <AppSidebar />
      <div className="flex-1 flex flex-col min-w-0 pb-20 lg:pb-0">
        <TopBar />
        <main className="flex-1 lg:px-2">{children}</main>
        <div className="lg:hidden">
          <Navbar />
        </div>
        <InstallPromptBanner />
      </div>
    </div>
  );
};

export default Layout;
