import { Navigate, useLocation } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/lib/authCache";

interface Props {
  children: React.ReactNode;
}

/**
 * Guards a route. Signed-out visitors are sent to /signin with
 * the full destination (including any ?mode= deep-link
 * parameter) kept in router state, so sign-in returns them to
 * the page the link pointed at.
 */
const RequireAuth = ({ children }: Props) => {
  const { ready, userId } = useAuth();
  const location = useLocation();

  if (!ready) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!userId) {
    return (
      <Navigate
        to="/signin"
        state={{ from: `${location.pathname}${location.search}` }}
        replace
      />
    );
  }

  return <>{children}</>;
};

export default RequireAuth;
