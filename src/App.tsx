import { Suspense } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { resolveRouteAlias, ROUTE_ALIAS_PATHS } from "@/lib/routeAliases";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "@/components/ThemeProvider";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { lazyWithRetry } from "@/lib/lazyWithRetry";
import PageLoader from "@/components/PageLoader";
import RequireAuth from "./components/RequireAuth.tsx";
import LastActivePing from "./components/LastActivePing.tsx";
import NotificationListener from "./components/NotificationListener.tsx";
import AgeGate from "./components/AgeGate.tsx";

const Landing = lazyWithRetry(() => import("./pages/Landing.tsx"));
const Feed = lazyWithRetry(() => import("./pages/Feed.tsx"));
const Profile = lazyWithRetry(() => import("./pages/Profile.tsx"));
const Upload = lazyWithRetry(() => import("./pages/Upload.tsx"));
const Messages = lazyWithRetry(() => import("./pages/Messages.tsx"));
const Notifications = lazyWithRetry(() => import("./pages/Notifications.tsx"));
const PostDetail = lazyWithRetry(() => import("./pages/PostDetail.tsx"));
const UserProfile = lazyWithRetry(() => import("./pages/UserProfile.tsx"));
const SignIn = lazyWithRetry(() => import("./pages/SignIn.tsx"));
const SignUp = lazyWithRetry(() => import("./pages/SignUp.tsx"));
const ForgotPassword = lazyWithRetry(() => import("./pages/ForgotPassword.tsx"));
const ResetPassword = lazyWithRetry(() => import("./pages/ResetPassword.tsx"));
const VerifyEmail = lazyWithRetry(() => import("./pages/VerifyEmail.tsx"));
const Onboarding = lazyWithRetry(() => import("./pages/Onboarding.tsx"));
const Settings = lazyWithRetry(() => import("./pages/Settings.tsx"));
const SavedJobs = lazyWithRetry(() => import("./pages/SavedJobs.tsx"));
const Admin = lazyWithRetry(() => import("./pages/Admin.tsx"));
const Applications = lazyWithRetry(() => import("./pages/Applications.tsx"));
const MyJobs = lazyWithRetry(() => import("./pages/MyJobs.tsx"));
const JobApplications = lazyWithRetry(() => import("./pages/JobApplications.tsx"));
const NotFound = lazyWithRetry(() => import("./pages/NotFound.tsx"));
const Terms = lazyWithRetry(() => import("./pages/legal/Terms.tsx"));
const Privacy = lazyWithRetry(() => import("./pages/legal/Privacy.tsx"));
const Cookies = lazyWithRetry(() => import("./pages/legal/Cookies.tsx"));
const About = lazyWithRetry(() => import("./pages/legal/About.tsx"));
const Contact = lazyWithRetry(() => import("./pages/legal/Contact.tsx"));

const queryClient = new QueryClient();

/**
 * Route-level error boundary: a crash on one page shows a
 * retry card for that page only and resets on navigation,
 * instead of leaving a blank screen until a manual reload.
 */
const RouteErrorBoundary = ({ children }: { children: React.ReactNode }) => {
  const location = useLocation();
  return <ErrorBoundary key={location.pathname}>{children}</ErrorBoundary>;
};

/**
 * Legacy/guessed addresses (/candidates, /jobs, /alerts,
 * /profile/:id, ...) redirect to the real page instead of the
 * 404 screen, keeping ?mode= and the hash (lib/routeAliases).
 */
const AliasRedirect = () => {
  const location = useLocation();
  const target = resolveRouteAlias(location.pathname, location.search, location.hash);
  return <Navigate to={target ?? "/"} replace />;
};

const App = () => (
  <ErrorBoundary>
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <Sonner richColors closeButton />
          <BrowserRouter>
            <LastActivePing />
            <NotificationListener />
            <AgeGate />
            <RouteErrorBoundary>
            <Suspense fallback={<PageLoader />}>
              <Routes>
                <Route path="/" element={<Landing />} />
                <Route path="/feed" element={<RequireAuth><Feed /></RequireAuth>} />
                <Route path="/profile" element={<RequireAuth><Profile /></RequireAuth>} />
                <Route path="/upload" element={<RequireAuth><Upload /></RequireAuth>} />
                <Route path="/messages" element={<RequireAuth><Messages /></RequireAuth>} />
                <Route path="/notifications" element={<RequireAuth><Notifications /></RequireAuth>} />
                <Route path="/onboarding" element={<RequireAuth><Onboarding /></RequireAuth>} />
                <Route path="/post/:id" element={<PostDetail />} />
                <Route path="/user/:userId" element={<UserProfile />} />
                <Route path="/signin" element={<SignIn />} />
                <Route path="/signup" element={<SignUp />} />
                <Route path="/forgot-password" element={<ForgotPassword />} />
                <Route path="/reset-password" element={<ResetPassword />} />
                <Route path="/verify-email" element={<VerifyEmail />} />
                <Route path="/settings" element={<RequireAuth><Settings /></RequireAuth>} />
                <Route path="/saved" element={<RequireAuth><SavedJobs /></RequireAuth>} />
                <Route path="/admin" element={<RequireAuth><Admin /></RequireAuth>} />
                <Route path="/applications" element={<RequireAuth><Applications /></RequireAuth>} />
                <Route path="/my-jobs" element={<RequireAuth><MyJobs /></RequireAuth>} />
                <Route path="/my-jobs/:postId/applications" element={<RequireAuth><JobApplications /></RequireAuth>} />
                <Route path="/terms" element={<Terms />} />
                <Route path="/privacy" element={<Privacy />} />
                <Route path="/cookies" element={<Cookies />} />
                <Route path="/about" element={<About />} />
                <Route path="/contact" element={<Contact />} />
                {ROUTE_ALIAS_PATHS.map((path) => (
                  <Route key={path} path={path} element={<AliasRedirect />} />
                ))}
                <Route path="/profile/:userId" element={<AliasRedirect />} />
                <Route path="/users/:userId" element={<AliasRedirect />} />
                <Route path="/job/:id" element={<AliasRedirect />} />
                <Route path="/jobs/:id" element={<AliasRedirect />} />
                <Route path="/posts/:id" element={<AliasRedirect />} />
                <Route path="/my-jobs/:postId" element={<AliasRedirect />} />
                <Route path="*" element={<NotFound />} />
              </Routes>
            </Suspense>
            </RouteErrorBoundary>
          </BrowserRouter>
        </TooltipProvider>
      </QueryClientProvider>
    </ThemeProvider>
  </ErrorBoundary>
);

export default App;
