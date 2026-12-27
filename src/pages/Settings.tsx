import { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import FormSection from "@/components/FormSection";
import Layout from "@/components/Layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  ArrowLeft,
  ChevronRight,
  Lock,
  Mail,
  Pencil,
  Trash2,
  LifeBuoy,
  Download,
  Bookmark,
  UserPlus,
  Bell,
} from "lucide-react";
import { Switch } from "@/components/ui/switch";
import {
  loadNotificationsEnabled,
  setNotificationsEnabled,
} from "@/lib/notificationPreferences";
import { supabase } from "@/integrations/supabase/client";
import { clearAuthStorage } from "@/lib/authCache";
import { formatAuthError } from "@/lib/authErrors";
import { submitSupportMessage } from "@/lib/support";
import { uploadSupportAttachments } from "@/lib/supportAttachments";
import SupportAttachmentField from "@/components/SupportAttachmentField";
import { toast } from "sonner";
import InviteDialog from "@/components/InviteDialog";
import ModeSwitcher from "@/components/ModeSwitcher";
import { promptInstall, usePwaInstallStore } from "@/lib/pwaInstallStore";
import { checkIsAdmin, isAdminEmail } from "@/lib/admin";
import {
  detectInstallPlatform,
  isStandaloneMode,
  manualInstallSteps,
  shouldShowSettingsInstallEntry,
} from "@/lib/pwaInstall";

const Settings = () => {
  const navigate = useNavigate();

  // Change password
  const [pwOpen, setPwOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwLoading, setPwLoading] = useState(false);

  // Support
  const [supportOpen, setSupportOpen] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  // Admin entry in BOTH modes: server is_admin() check, with the
  // known owner emails as a fallback if the RPC is unreachable.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [{ isAdmin: rpcAdmin }, { data }] = await Promise.all([
        checkIsAdmin(supabase as never),
        supabase.auth.getUser(),
      ]);
      if (!cancelled) setIsAdmin(rpcAdmin || isAdminEmail(data.user?.email));
    })();
    return () => { cancelled = true; };
  }, []);
    const [message, setMessage] = useState("");
  const [supportFiles, setSupportFiles] = useState<File[]>([]);
  const [supportLoading, setSupportLoading] = useState(false);

  const resetSupportForm = () => {
        setMessage("");
    setSupportFiles([]);
  };

  // Invite
  const [inviteOpen, setInviteOpen] = useState(false);

  // Delete
  const [deleting, setDeleting] = useState(false);
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");

  // Notifications (email + push together, on by default — see Terms & Privacy)
  const [notificationsEnabled, setNotificationsEnabledState] = useState(true);
  const [notifPrefsLoading, setNotifPrefsLoading] = useState(true);
  const [notifBusy, setNotifBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void loadNotificationsEnabled().then((enabled) => {
      if (!cancelled) {
        setNotificationsEnabledState(enabled);
        setNotifPrefsLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // PWA install entry: always available until the app is
  // installed. With a captured native prompt it installs in
  // one tap; without one (many in-app browsers never fire
  // beforeinstallprompt) it shows manual steps instead, so
  // every user has a working install path.
  const deferredPrompt = usePwaInstallStore((s) => s.deferredPrompt);
  const appInstalled = usePwaInstallStore((s) => s.installed);
  const installPlatform = detectInstallPlatform(
    navigator.userAgent,
    navigator.maxTouchPoints ?? 0,
  );
  const runningStandalone = isStandaloneMode({
    displayModeStandalone: window.matchMedia("(display-mode: standalone)")
      .matches,
    navigatorStandalone: (navigator as Navigator & { standalone?: boolean })
      .standalone,
  });
  const showInstallSection = shouldShowSettingsInstallEntry({
    standalone: runningStandalone,
    installed: appInstalled,
  });
  const [showInstallSteps, setShowInstallSteps] = useState(false);

  const handleInstallApp = async () => {
    if (!deferredPrompt) {
      setShowInstallSteps((open) => !open);
      return;
    }
    const outcome = await promptInstall();
    if (outcome === "accepted") {
      toast.success("Reelcruiter added to your home screen");
    } else if (outcome === "unavailable") {
      setShowInstallSteps(true);
    }
  };

  const saveNotificationsPref = async (enabled: boolean) => {
    setNotificationsEnabledState(enabled);
    setNotifBusy(true);
    try {
      const { error } = await setNotificationsEnabled(enabled);
      if (error) {
        setNotificationsEnabledState(!enabled);
        toast.error(error);
        return;
      }
      toast.success(enabled ? "Notifications enabled" : "Notifications turned off");
    } catch {
      setNotificationsEnabledState(!enabled);
      toast.error("Notifications could not be changed. Please try again.");
    } finally {
      // Never leave the switch stuck disabled (2026-12-27 audit).
      setNotifBusy(false);
      setNotifPrefsLoading(false);
    }
  };

  const handleLogout = async () => {
    try {
      await supabase.auth.signOut();
    } catch {
      /* ignore sign-out errors */
    }
    await clearAuthStorage();
    toast.success("Signed out");
    // Hard reload so all in-memory caches (posts, profiles, mode) reset.
    window.location.replace("/signin");
  };

  const handleChangePassword = async () => {
    // Step 3.4: prove the current password before setting a new one,
    // so a borrowed signed-in session can't lock the owner out.
    if (!currentPassword) {
      toast.error("Enter your current password");
      return;
    }
    if (newPassword.length < 6) {
      toast.error("Password must be at least 6 characters");
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error("Passwords do not match");
      return;
    }
    if (newPassword === currentPassword) {
      toast.error("New password must be different from your current password");
      return;
    }
    setPwLoading(true);
    const { data: userData } = await supabase.auth.getUser();
    const email = userData?.user?.email;
    if (!email) {
      setPwLoading(false);
      toast.error("Could not verify your account. Please sign in again.");
      return;
    }
    const { error: reauthError } = await supabase.auth.signInWithPassword({
      email,
      password: currentPassword,
    });
    if (reauthError) {
      setPwLoading(false);
      toast.error("Current password is incorrect");
      return;
    }
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    setPwLoading(false);
    if (error) {
      toast.error(formatAuthError(error));
      return;
    }
    toast.success("Password updated");
    setPwOpen(false);
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
  };

  const handleSupport = async () => {
        if (!message.trim() && supportFiles.length === 0) {
      toast.error("Please add a message or attach a file");
      return;
    }
    setSupportLoading(true);
    const { getCurrentUser } = await import("@/lib/authCache");
    const u = getCurrentUser();
    if (!u) {
      toast.error("You must be signed in");
      setSupportLoading(false);
      return;
    }

    let attachments: Awaited<ReturnType<typeof uploadSupportAttachments>>["attachments"] = [];
    if (supportFiles.length > 0) {
      const upload = await uploadSupportAttachments(u.id, supportFiles);
      if (upload.error) {
        toast.error(upload.error);
        setSupportLoading(false);
        return;
      }
      attachments = upload.attachments;
    }

    const { error, reference } = await submitSupportMessage({
      subject: "Help",
      message: message.trim(),
      attachments,
    });
    setSupportLoading(false);
    if (error) {
      toast.error(error);
      return;
    }
    toast.success(`Message received${reference ? ` (${reference})` : ""}. We will reply to your email within 48 hours. Check your inbox for our confirmation email.`);
    setSupportOpen(false);
    resetSupportForm();
  };

  const [exporting, setExporting] = useState<"readable" | "json" | null>(null);
  const handleDownloadData = async (format: "readable" | "json") => {
    setExporting(format);
    try {
      const { downloadMyData } = await import("@/lib/dataExport");
      await downloadMyData(format);
      toast.success("Your data download has started");
    } catch (e: any) {
      toast.error(e.message || "We couldn't prepare your download. Please try again.");
    } finally {
      setExporting(null);
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      const { error } = await supabase.functions.invoke("delete-account");
      if (error) throw error;
      await supabase.auth.signOut();
      await clearAuthStorage();
      toast.success("Your account has been deleted");
      window.location.replace("/signin");
    } catch (e: any) {
      toast.error(e.message || "Failed to delete account");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Layout>
      <div className="container max-w-2xl py-6">
        {/* Header */}
        <div className="flex items-center gap-3 mb-6">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => navigate(-1)}
            aria-label="Back"
          >
            <ArrowLeft className="w-5 h-5" />
          </Button>
          <h1 className="text-xl font-heading font-bold">Settings</h1>
        </div>

        {/* Account section */}
        <Section title="Account">
          <Row
            icon={<Pencil className="w-4 h-4" />}
            label="Edit Profile"
            description="Update your name, photo, bio and more"
            onClick={() => navigate("/profile?edit=1")}
          />
          <Row
            icon={<Lock className="w-4 h-4" />}
            label="Change Password"
            description="Update your account password"
            onClick={() => setPwOpen(true)}
          />
        </Section>

        {/* Activity */}
        <Section title="Activity">
          <Row
            icon={<Bookmark className="w-4 h-4" />}
            label="Saved Jobs"
            description="Jobs you bookmarked for later"
            onClick={() => navigate("/saved")}
          />
          <Row
            icon={<UserPlus className="w-4 h-4" />}
            label="Invite Friends"
            description="Share Reelcruiter with your network"
            onClick={() => setInviteOpen(true)}
          />
        </Section>

        {/* Notifications */}
        <Section title="Notifications">
          <div className="p-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-muted text-foreground flex items-center justify-center flex-shrink-0">
                <Bell className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="font-medium text-card-foreground">Notifications</p>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Phone alerts for messages, new followers, applications, likes and comments. Email only for job invites, new applications and unread messages. Turn this off to stop both.{" "}
                  <Link to="/privacy" className="text-primary hover:underline">
                    Privacy Policy
                  </Link>
                </p>
              </div>
            </div>
            <Switch
              checked={notificationsEnabled}
              disabled={notifPrefsLoading || notifBusy}
              onCheckedChange={saveNotificationsPref}
              aria-label="Notifications"
            />
          </div>
        </Section>

        {/* Install app */}
        {showInstallSection && (
          <Section title="App">
            <div className="p-4 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-muted text-foreground flex items-center justify-center flex-shrink-0">
                  <Download className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="font-medium text-card-foreground">Install app</p>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Open Reelcruiter with one tap.
                  </p>
                </div>
              </div>
              <Button size="sm" onClick={handleInstallApp} className="flex-shrink-0">
                {deferredPrompt ? "Install" : "How to install"}
              </Button>
            </div>
            {!deferredPrompt && showInstallSteps && (
              <div className="px-4 pb-4">
                <p className="text-sm font-medium text-card-foreground">
                  Add Reelcruiter to your home screen
                </p>
                <ol className="mt-2 list-decimal space-y-1 pl-5 text-xs leading-relaxed text-muted-foreground">
                  {manualInstallSteps(installPlatform).map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
                <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                  
                </p>
              </div>
            )}
          </Section>
        )}

        {isAdmin && (
          <Section title="Owner">
            <Row icon={<LifeBuoy className="w-4 h-4" />} label="Admin"
              description="Users, jobs, reports and support"
              onClick={() => navigate("/admin")} />
          </Section>
        )}

        {/* Support */}
        <Section title="Support">
          <Row
            icon={<LifeBuoy className="w-4 h-4" />}
            label="Contact Support"
            description="Get help from the Reelcruiter team"
            onClick={() => setSupportOpen(true)}
          />
          <Row
            icon={<Download className="w-4 h-4" />}
            label={exporting === "readable" ? "Preparing your download…" : "Download my data"}
            description="Your profile, jobs, applications and messages in one file."
            onClick={exporting ? undefined : () => handleDownloadData("readable")}
          />
          <Row
            icon={<Download className="w-4 h-4" />}
            label={exporting === "json" ? "Preparing your download…" : "Download as JSON (for technical use)"}
            description="The same information in a format computers can read"
            onClick={exporting ? undefined : () => handleDownloadData("json")}
          />
          <Row
            icon={<Trash2 className="w-4 h-4" />}
            label="Delete account"
            description="Delete your account and all your data. You cannot get them back."
            onClick={() => setDeleteOpen(true)}
          />
        </Section>

        {/* Session */}
        <Section title="Session">
          <div className="p-4">
            <p className="text-sm font-medium text-card-foreground mb-1">How you're using Reelcruiter</p>
            <p className="text-xs text-muted-foreground mb-4">
              Choose the experience that fits what you're here to do. You can switch anytime.
            </p>
            <ModeSwitcher />
          </div>
        </Section>

        <button
          type="button"
          onClick={() => setLogoutOpen(true)}
          className="w-full py-4 text-center text-base font-semibold text-destructive hover:text-destructive/90 transition-colors"
        >
          Sign out
        </button>
      </div>

      {/* Change password dialog */}
      <Dialog open={pwOpen} onOpenChange={setPwOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Change Password</DialogTitle>
            <DialogDescription>
              Confirm your current password, then choose a new one.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="current-pw">Current password</Label>
              <Input
                id="current-pw"
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-pw">New password</Label>
              <Input
                id="new-pw"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="At least 6 characters"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="confirm-pw">Write the new password again</Label>
              <Input
                id="confirm-pw"
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setPwOpen(false)} disabled={pwLoading}>
              Cancel
            </Button>
            <Button onClick={handleChangePassword} disabled={pwLoading}>
              {pwLoading ? "Updating..." : "Update Password"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Support dialog */}
      <Dialog
        open={supportOpen}
        onOpenChange={(open) => {
          setSupportOpen(open);
          if (!open) resetSupportForm();
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Contact Support</DialogTitle>
            <DialogDescription>
              What happened?
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="message">Message</Label>
              <Textarea
                id="message"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="What happened?"
                rows={5}
                maxLength={2000}
              />
            </div>
            <SupportAttachmentField
              files={supportFiles}
              onChange={setSupportFiles}
              disabled={supportLoading}
            />
          </div>
          <DialogFooter>
            <Button
              variant="ghost"
              onClick={() => setSupportOpen(false)}
              disabled={supportLoading}
            >
              Cancel
            </Button>
            <Button onClick={handleSupport} disabled={supportLoading}>
              <Mail className="w-4 h-4 mr-1.5" />
              {supportLoading ? "Sending..." : "Send"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Invite dialog */}
      <InviteDialog open={inviteOpen} onOpenChange={setInviteOpen} />

      <AlertDialog open={logoutOpen} onOpenChange={setLogoutOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Sign out?</AlertDialogTitle>
            <AlertDialogDescription>
              Your account stays saved. You can sign back in anytime.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <Button type="button" variant="destructive" onClick={handleLogout}>
              Sign out
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={deleteOpen}
        onOpenChange={(open) => {
          setDeleteOpen(open);
          if (!open) setDeleteConfirmText("");
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete your account?</AlertDialogTitle>
            <AlertDialogDescription>
              Delete your account, profile, videos, jobs, applications and messages. You cannot get them back. If you want a copy, download your data first. Type{" "}
              <strong>DELETE</strong> to confirm.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Input
            value={deleteConfirmText}
            onChange={(e) => setDeleteConfirmText(e.target.value)}
            placeholder="Type DELETE to confirm"
            autoComplete="off"
            aria-label="Type DELETE to confirm account deletion"
          />
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <Button
              type="button"
              variant="destructive"
              disabled={deleting || deleteConfirmText !== "DELETE"}
              onClick={handleDelete}
            >
              {deleting ? "Deleting..." : "Delete account"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Layout>
  );
};

const Section = ({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) => (
  <FormSection
    title={title}
    titleClassName="text-xs uppercase tracking-wider text-muted-foreground"
    className="mb-4 overflow-hidden"
    contentClassName="-mx-4 -mb-4 mt-2 space-y-0 divide-y divide-border"
  >
    {children}
  </FormSection>
);

const Row = ({
  icon,
  label,
  description,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  description?: string;
  onClick: () => void;
}) => (
  <button
    onClick={onClick}
    className="w-full flex items-center justify-between gap-3 p-4 hover:bg-muted/50 transition-colors text-left"
    type="button"
  >
    <div className="flex items-center gap-3 min-w-0">
      <div className="w-9 h-9 rounded-lg bg-muted text-foreground flex items-center justify-center flex-shrink-0">
        {icon}
      </div>
      <div className="min-w-0">
        <p className="font-medium text-card-foreground">{label}</p>
        {description && (
          <p className="text-xs text-muted-foreground truncate">{description}</p>
        )}
      </div>
    </div>
    <ChevronRight className="w-4 h-4 text-muted-foreground flex-shrink-0" />
  </button>
);

export default Settings;
