import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { AGE_GATE_COPY, MAX_DOB_ATTEMPTS, checkDateOfBirth } from "@/lib/ageGate";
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
  const [underageAttempts, setUnderageAttempts] = useState(0);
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
    if (result.ok === false) {
      if (result.reason === "underage") {
        setUnderageAttempts((count) => count + 1);
        setUnderage(true);
      } else {
        toast.error(AGE_GATE_COPY.missingDob);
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
    toast.success("Thanks, age confirmed.");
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

  // A mistyped year should not trap a real adult: return to the
  // cleared form. Retries are capped per dialog session so the
  // gate does not become an instant guessing loop.
  const retryDate = () => {
    setDateOfBirth("");
    setUnderage(false);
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
          <AlertDialogDescription>{AGE_GATE_COPY.confirmHelper}</AlertDialogDescription>
        </AlertDialogHeader>
        {underage ? (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">{AGE_GATE_COPY.underageBlocked}</p>
            {underageAttempts < MAX_DOB_ATTEMPTS ? (
              <p className="text-sm text-muted-foreground">{AGE_GATE_COPY.wrongDateHint}</p>
            ) : (
              <p className="text-sm text-muted-foreground">{AGE_GATE_COPY.retriesExhausted}</p>
            )}
          </div>
        ) : (
          <div className="space-y-1.5">
            <Label htmlFor="ageGateDob">{AGE_GATE_COPY.dobLabel}</Label>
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
              {underageAttempts < MAX_DOB_ATTEMPTS && (
                <Button variant="outline" onClick={retryDate} disabled={busy}>
                  {AGE_GATE_COPY.wrongDate}
                </Button>
              )}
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
