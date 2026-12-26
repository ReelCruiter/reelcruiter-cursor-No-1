import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Loader2, Send, UserCheck, UserPlus } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { useModalHistory } from "@/lib/useModalHistory";
import { useFollow } from "@/lib/follows";
import {
  candidateFirstName,
  fetchInviteDialogJobs,
  sendJobInvites,
  type InviteDialogJob,
} from "@/lib/jobInvites";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  candidateId: string;
  candidateName: string | null;
  /** Called after invites were sent so the card can refresh. */
  onSent: () => void;
}

/**
 * Invite a candidate to apply to one or more of your active
 * jobs. Jobs they already applied to are disabled. When they
 * apply, their full profile and CV unlock for you.
 */
const InviteToApplyDialog = ({ open, onOpenChange, candidateId, candidateName, onSent }: Props) => {
  const closeDialog = useModalHistory(open, () => onOpenChange(false), "invite-to-apply");
  const handleOpenChange = (next: boolean) => {
    if (next) onOpenChange(true);
    else closeDialog();
  };
  const [jobs, setJobs] = useState<InviteDialogJob[]>([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [sending, setSending] = useState(false);
  const firstName = candidateFirstName(candidateName);
  const navigate = useNavigate();
  const {
    isFollowing,
    isSelf,
    currentUserId,
    loading: followLoading,
    follow,
    unfollow,
  } = useFollow(candidateId);
  const followReady = currentUserId !== null;

  const onFollowClick = async () => {
    const { error } = isFollowing ? await unfollow() : await follow();
    if (error) {
      toast.error(
        isFollowing
          ? `Could not unfollow ${firstName}. Please try again.`
          : `Could not follow ${firstName}. Please try again.`,
      );
    }
  };

  const goToProfile = () => {
    // Close first, navigate after the modal history entry
    // is consumed, so the pop cannot bounce us back here.
    closeDialog(() => navigate("/profile"));
  };

  useEffect(() => {
    if (!open) return;
    setSelected(new Set());
    setLoading(true);
    void fetchInviteDialogJobs(candidateId)
      .then(setJobs)
      .finally(() => setLoading(false));
  }, [open, candidateId]);

  const toggle = (jobId: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(jobId)) next.delete(jobId);
      else next.add(jobId);
      return next;
    });
  };

  const send = async () => {
    if (selected.size === 0 || sending) return;
    setSending(true);
    const result = await sendJobInvites(candidateId, Array.from(selected));
    setSending(false);
    if (!result.ok) {
      toast.error("Could not send the invite. Please try again.");
      return;
    }
    toast.success(`Invite sent to ${firstName}.`);
    onSent();
    closeDialog();
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Invite {firstName} to apply</DialogTitle>
          <DialogDescription>
            Pick one or more of your jobs. {firstName} gets a notification with a link to
            each job. When they apply, you can see their full CV including phone and email.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex justify-center py-10">
            <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
          </div>
        ) : jobs.length === 0 ? (
          <div className="py-6 text-center space-y-4">
            <p className="text-sm text-muted-foreground">
              You have no active jobs yet. Post a job from your profile, then come
              back here to invite {firstName}.
            </p>
            {!isSelf && (
              <>
                <Button
                  type="button"
                  variant={isFollowing ? "secondary" : "default"}
                  onClick={() => void onFollowClick()}
                  disabled={!followReady || followLoading}
                  className="w-full"
                >
                  {followLoading ? (
                    <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                  ) : isFollowing ? (
                    <UserCheck className="w-4 h-4 mr-1.5" />
                  ) : (
                    <UserPlus className="w-4 h-4 mr-1.5" />
                  )}
                  {isFollowing ? "Following" : `Save ${firstName} for later`}
                </Button>
                {!isFollowing && (
                  <p className="text-xs text-muted-foreground">
                    Follow to find {firstName} anytime in your Following list, even
                    after you post a job.
                  </p>
                )}
                {isFollowing && (
                  <p className="text-xs text-muted-foreground">
                    You can find {firstName} anytime in your Following list on your
                    profile.
                  </p>
                )}
              </>
            )}
            <Button type="button" variant="outline" onClick={goToProfile} className="w-full">
              Go to my profile
            </Button>
          </div>
        ) : (
          <>
            <ul className="max-h-72 overflow-y-auto space-y-1" aria-label="Your active jobs">
              {jobs.map((job) => {
                const disabled = job.alreadyApplied || sending;
                return (
                  <li key={job.id}>
                    <label
                      className={`flex items-center gap-3 rounded-lg px-3 py-2.5 ${
                        disabled ? "opacity-60" : "hover:bg-muted/60 cursor-pointer"
                      }`}
                    >
                      <Checkbox
                        checked={selected.has(job.id)}
                        disabled={disabled}
                        onCheckedChange={() => toggle(job.id)}
                        aria-label={`Invite to ${job.title}`}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium text-foreground truncate">
                          {job.title}
                        </span>
                        {job.alreadyApplied ? (
                          <span className="block text-xs text-muted-foreground">Already applied</span>
                        ) : job.alreadyInvited ? (
                          <span className="block text-xs text-muted-foreground">
                            Invite already sent. Sending again reminds them.
                          </span>
                        ) : null}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => closeDialog()} disabled={sending}>
                Cancel
              </Button>
              <Button type="button" onClick={() => void send()} disabled={selected.size === 0 || sending}>
                {sending ? (
                  <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                ) : (
                  <Send className="w-4 h-4 mr-1.5" />
                )}
                Send invite
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default InviteToApplyDialog;
