import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useProfileStore } from "@/lib/profileStore";

/**
 * Step 1.1: after a CV upload, if the current About was written by the user,
 * ask before replacing it. Accept uses the new suggestion, Edit lets the user
 * adjust it first, Discard keeps their own words untouched.
 */
export default function BioReviewDialog() {
  const pendingBioReview = useProfileStore((s) => s.pendingBioReview);
  const currentBio = useProfileStore((s) => s.profile.bio);
  const acceptBioReview = useProfileStore((s) => s.acceptBioReview);
  const saveEditedBioReview = useProfileStore((s) => s.saveEditedBioReview);
  const discardBioReview = useProfileStore((s) => s.discardBioReview);

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (pendingBioReview) {
      setEditing(false);
      setDraft(pendingBioReview.suggestedBio);
    }
  }, [pendingBioReview]);

  if (!pendingBioReview) return null;

  const handleAccept = async () => {
    setSaving(true);
    const { error } = await acceptBioReview();
    setSaving(false);
    if (error) toast.error(error);
    else toast.success("Your About was updated from your CV");
  };

  const handleSaveEdit = async () => {
    setSaving(true);
    const { error } = await saveEditedBioReview(draft.trim());
    setSaving(false);
    if (error) toast.error(error);
    else toast.success("Your About was saved");
  };

  const handleDiscard = () => {
    discardBioReview();
    toast.success("Kept your About as it was");
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) handleDiscard(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Update your About?</DialogTitle>
          <DialogDescription>
            Your CV suggests a new About, but you wrote your current one
            yourself. We won't change it unless you say so.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Your current About
            </p>
            <p className="mt-1 rounded-md bg-muted p-3 text-sm whitespace-pre-wrap">{currentBio}</p>
          </div>

          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Suggested from your CV
            </p>
            {editing ? (
              <Textarea
                className="mt-1"
                rows={5}
                maxLength={1200}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
              />
            ) : (
              <p className="mt-1 rounded-md border p-3 text-sm whitespace-pre-wrap">
                {pendingBioReview.suggestedBio}
              </p>
            )}
          </div>
        </div>

        <DialogFooter className="flex-col gap-2 sm:flex-row">
          <Button variant="outline" onClick={handleDiscard} disabled={saving}>
            Discard
          </Button>
          {editing ? (
            <>
              <Button variant="secondary" onClick={() => setEditing(false)} disabled={saving}>
                Back
              </Button>
              <Button onClick={handleSaveEdit} disabled={saving || !draft.trim()}>
                Save my version
              </Button>
            </>
          ) : (
            <>
              <Button variant="secondary" onClick={() => setEditing(true)} disabled={saving}>
                Edit
              </Button>
              <Button onClick={handleAccept} disabled={saving}>
                Accept
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
