import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { checkDateOfBirth } from "@/lib/ageGate";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

/**
 * Step 1.4 soft gate for existing accounts: anyone whose profile has no
 * age confirmation yet is asked once to confirm they are 18+. The date of
 * birth is only checked in the browser and never stored — only the
 * age_verified flag is saved. Under-18 users are offered account deletion
 * or sign-out; nobody is silently locked out without a path.
 */
export default function AgeGate() {
  const [needsCheck, setNeedsCheck] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [underage, setUnderage] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      const { data } = await supabase.auth.getSession();
      const user = data.session?.user;
      if (!user || cancelled) return;
      const { data: profile } = await supabase
        .from("profiles")
        .select("age_verified")
        .eq("user_id", user.id)
        .maybeSingle();
      if (cancelled) return;
      // If the column is not deployed yet, profile is null — stay silent.
      if (profile && profile.age_verified === false) {
        setUserId(user.id);
        setNeedsCheck(true);
      }
    };
    void check();
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) void check();
      else setNeedsCheck(false);
    });
    return () => {
      cancelled = true;
      listener.subscription.unsubscribe();
    };
  }, []);

  const confirm = async () => {
    const result = checkDateOfBirth(dateOfBirth);
    if (!result.ok) {
      if (result.reason === "underage") {
        setUnderage(true);
      } else {
        toast.error("Please enter your date of birth so we can confirm you are 18 or older.");
      }
      return;
    }
    if (!userId) return;
    setBusy(true);
    const { error } = await supabase
      .from("profiles")
      .update({ age_verified: true })
      .eq("user_id", userId);
    setBusy(false);
    if (error) {
      toast.error("We couldn't save that. Please try again.");
      return;
    }
    setNeedsCheck(false);
    toast.success("Thanks — age confirmed.");
  };

  const deleteAccount = async () => {
    setBusy(true);
    const { error } = await supabase.functions.invoke("delete-account");
    setBusy(false);
    if (error) {
      toast.error("We couldn't delete the account. Please contact support.");
      return;
    }
    await supabase.auth.signOut();
    window.location.replace("/signin");
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    window.location.replace("/signin");
  };

  if (!needsCheck) return null;

  return (
    <AlertDialog open>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Please confirm your age</AlertDialogTitle>
          <AlertDialogDescription>
            Reelcruiter is for people aged 18 or older. Enter your date of birth to confirm —
            we only use it to check your age. Your date of birth is not stored and is never
            shown to employers.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {underage ? (
          <p className="text-sm text-muted-foreground">
            We're sorry — because you're under 18, you can't use Reelcruiter yet. You can delete
            this account now, or sign out and come back when you're 18.
          </p>
        ) : (
          <div className="space-y-1.5">
            <Label htmlFor="ageGateDob">Date of birth</Label>
            <Input
              id="ageGateDob"
              type="date"
              value={dateOfBirth}
              onChange={(e) => setDateOfBirth(e.target.value)}
              className="h-12"
            />
          </div>
        )}
        <AlertDialogFooter>
          {underage ? (
            <>
              <Button variant="outline" onClick={signOut} disabled={busy}>
                Sign out
              </Button>
              <Button variant="destructive" onClick={deleteAccount} disabled={busy}>
                {busy ? "Deleting…" : "Delete my account"}
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={signOut} disabled={busy}>
                Sign out
              </Button>
              <Button onClick={confirm} disabled={busy || !dateOfBirth}>
                {busy ? "Saving…" : "Confirm"}
              </Button>
            </>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
