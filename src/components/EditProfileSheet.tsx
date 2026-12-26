import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Plus, X, Trash2, Save, Camera, Video, Upload as UploadIcon, Loader2, Globe, Phone } from "lucide-react";
import {
  IconLinkedin,
  IconTwitter,
  IconInstagram,
  IconFacebook,
  IconTiktok,
  IconYoutube,
  IconWhatsapp,
} from "@/components/SocialIcons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription, SheetFooter } from "@/components/ui/sheet";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useProfileStore, profileLocationForMode } from "@/lib/profileStore";
import { countries } from "@/lib/locations";
import { useCitiesForCountry } from "@/lib/useCitiesForCountry";
import SearchableCombobox from "@/components/SearchableCombobox";
import { filterCategories } from "@/lib/categories";
import { toast } from "sonner";
import { useUserMode } from "@/lib/userMode";
import { Building2 } from "lucide-react";
import VideoRecorderDialog from "@/components/VideoRecorderDialog";
import { useModalHistory } from "@/lib/useModalHistory";
import SecureVideo from "@/components/SecureVideo";
import JobSeekerResumeSection from "@/components/JobSeekerResumeSection";
import FormSection from "@/components/FormSection";
import { asVideoFile, checkVideoDuration, isVideoFile, prepareVideoForUpload } from "@/lib/videoUpload";
import { formatVideoSize, SAVED_VIDEO_SUCCESS, type UploadProgressReporter } from "@/lib/videoUploadProgress";
import { useVideoUpload } from "@/lib/useVideoUpload";
import VideoUploadProgress from "@/components/VideoUploadProgress";
import { PROFILE_INTRO_VIDEO_GUIDANCE } from "@/lib/uploadVideoGuidance";
import {
  AVAILABILITY_PICKER_OPTIONS,
  availabilityDisplayLabel,
  availabilitySelectionPatch,
} from "@/lib/searchFilters";
import LanguagePicker from "@/components/LanguagePicker";
import {
  CAMERA_DID_NOT_OPEN_MESSAGE,
  CAMERA_UNSUPPORTED_MESSAGE,
  isRecorderSupported,
  pickRecordRoute,
} from "@/lib/videoCapture";
import { resolveAvatarUrl, resizeImageFileToDataUrl } from "@/lib/avatarImage";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const fileToDataUrl = (f: File) =>
  new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result as string);
    r.onerror = rej;
    r.readAsDataURL(f);
  });

const EditProfileSheet = ({ open, onOpenChange }: Props) => {
  const upload = useVideoUpload<void>();
  // Back closes the sheet and stays on Profile instead of
  // leaving the page (audit test 13).
  const closeSheet = useModalHistory(open, () => onOpenChange(false), "edit-profile");
  const handleOpenChange = (next: boolean) => {
    if (next) {
      onOpenChange(true);
      return;
    }
    // Closing mid-upload asks first; the upload keeps running.
    if (upload.guardClose(closeSheet)) return;
    closeSheet();
  };
  const profile = useProfileStore((s) => s.profile);
  const updateProfile = useProfileStore((s) => s.updateProfile);
  const saveProfileToDb = useProfileStore((s) => s.saveProfileToDb);
  const setPendingIntroVideoFile = useProfileStore((s) => s.setPendingIntroVideoFile);
  const { mode } = useUserMode();
  const isHiring = mode === "hiring";
  const locationFields = profileLocationForMode(profile, isHiring ? "hiring" : "job_seeker");
  const availableCities = useCitiesForCountry(locationFields.country);

  const updateLocation = (patch: { city?: string; country?: string }) => {
    if (isHiring) {
      updateProfile({
        companyCountry: patch.country ?? profile.companyCountry,
        companyCity: patch.city ?? profile.companyCity,
      });
    } else {
      updateProfile({
        country: patch.country ?? profile.country,
        city: patch.city ?? profile.city,
      });
    }
  };
  const navigate = useNavigate();
  const saving = upload.isRunning;
  const [progressPhase, setProgressPhase] = useState<"pick" | "save">("pick");
  const [introVideoDirty, setIntroVideoDirty] = useState(false);
  const introFileRef = useRef<File | null>(null);
  const introPickTokenRef = useRef(0);
  const [socialsOpen, setSocialsOpen] = useState(false);
  const [introRecorderOpen, setIntroRecorderOpen] = useState(false);
  const introRecordRef = useRef<HTMLInputElement>(null);
  const introGalleryRef = useRef<HTMLInputElement>(null);

  const isMobile =
    typeof window !== "undefined" &&
    (window.matchMedia?.("(pointer: coarse)")?.matches ||
      /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || ""));

  const onAvatarChange = async (f: File | null) => {
    if (!f) return;
    if (!f.type.startsWith("image/")) return toast.error("Please choose an image file");
    // Resize to avatar size right away; Save uploads it to the
    // avatars bucket and stores the path instead of base64.
    const url = (await resizeImageFileToDataUrl(f)) ?? (await fileToDataUrl(f));
    updateProfile({ avatarUrl: url });
    toast.success("Profile photo updated");
  };

  const onCompanyLogoChange = async (f: File | null) => {
    if (!f) return;
    if (!f.type.startsWith("image/")) return toast.error("Please choose an image file");
    const url = (await resizeImageFileToDataUrl(f)) ?? (await fileToDataUrl(f));
    updateProfile({ companyLogoUrl: url });
    toast.success("Company logo updated");
  };

  const onIntroVideo = async (f: File | null) => {
    if (!f) return;
    // Accept by extension too: some pickers report an empty type.
    if (!isVideoFile(f)) return toast.error("Please choose a video file");
    const file = asVideoFile(f);
    // Duration is probed up front so an over-long clip is refused now.
    const check = await checkVideoDuration(file);
    if (check.ok === false) return toast.error(check.error);
    introFileRef.current = file;
    // A newer pick supersedes any preparation still running: its
    // result must never overwrite the newer video's preview or
    // pending upload file.
    const pickToken = ++introPickTokenRef.current;
    setProgressPhase("pick");
    // Compress/convert at pick time. The prepared File itself is
    // kept in the store for Save to upload directly; the data URL
    // below is only the preview. Save must never re-run preparation
    // on the prepared output (a second probe can misjudge a
    // MediaRecorder container as unplayable and fail the save).
    let preparedSizeLabel = "";
    await upload.run(
      async (reporter: UploadProgressReporter) => {
        const file = introFileRef.current;
        if (!file) return { ok: false as const, error: "Please choose a video file" };
        const prepared = await prepareVideoForUpload(file, reporter);
        if (prepared.ok === false) return { ok: false as const, error: prepared.error };
        // Superseded by a newer pick while preparing: discard this
        // result so Save can never upload the older video.
        if (introPickTokenRef.current !== pickToken) {
          return { ok: true as const, value: undefined };
        }
        reporter.setStage("finishing");
        try {
          const url = await fileToDataUrl(prepared.file);
          setPendingIntroVideoFile(prepared.file);
          preparedSizeLabel = formatVideoSize(prepared.file.size);
          updateProfile({ introVideoUrl: url });
          setIntroVideoDirty(true);
        } catch {
          return {
            ok: false as const,
            error: "Could not process video. Try a shorter clip or different format.",
          };
        }
        reporter.completeStage();
        return { ok: true as const, value: undefined };
      },
      {
        onSuccess: () =>
          toast.success(
            preparedSizeLabel
              ? `Intro video ready (${preparedSizeLabel}). Press Save to upload.`
              : "Intro video added. Press Save to upload",
          ),
      },
    );
  };

  // Step 2.2: same honest routing as the upload page — the recorder first
  // (it explains camera errors), native capture only as a fallback with a
  // message if it never opens, never a silent no-op.
  const handleIntroRecord = () => {
    try {
      const route = pickRecordRoute({
        recorderSupported: isRecorderSupported(),
        isMobile,
      });
      if (route === "recorder") {
        setIntroRecorderOpen(true);
        return;
      }
      if (route === "unsupported") {
        toast.error(CAMERA_UNSUPPORTED_MESSAGE);
        return;
      }
      const input = introRecordRef.current;
      if (!input) {
        toast.error(CAMERA_DID_NOT_OPEN_MESSAGE);
        return;
      }
      input.addEventListener(
        "cancel",
        () => toast.error(CAMERA_DID_NOT_OPEN_MESSAGE),
        { once: true }
      );
      input.click();
    } catch (err) {
      console.error("[EditProfileSheet] record click failed", err);
      toast.error("Could not open the camera. Use Upload instead.");
    }
  };

  const handleIntroUpload = () => {
    console.info("[EditProfileSheet] upload intro click");
    try {
      const input = introGalleryRef.current;
      if (!input) {
        toast.error("File picker not ready. Please try again.");
        return;
      }
      input.click();
    } catch (err) {
      console.error("[EditProfileSheet] upload click failed", err);
      toast.error("Could not open the file picker.");
    }
  };

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      {/* From sm up the drawer is a fixed column: header and
          Save footer stay put and only the form scrolls, so
          Save and Close never scroll away on tablet/desktop
          (2026-12-20 audit). Mobile keeps the single scroll. */}
      <SheetContent side="right" className="w-full sm:max-w-xl overflow-y-auto sm:overflow-hidden sm:flex sm:flex-col">
        <SheetHeader className="sm:shrink-0 sm:pb-4 sm:border-b sm:border-border/60">
          <SheetTitle>Edit Profile</SheetTitle>
          <SheetDescription>Change your profile. Press Save changes when you finish.</SheetDescription>
        </SheetHeader>

        <div className="space-y-4 py-6 sm:flex-1 sm:min-h-0 sm:overflow-y-auto sm:pr-1">
          {/* Avatar — personal photo is shown in Job Seeker mode only.
              In Hiring mode, the company logo (below) is the main avatar. */}
          {!isHiring && (
            <FormSection title="Profile photo">
              <div className="flex items-center gap-4">
                {profile.avatarUrl ? (
                  <img src={resolveAvatarUrl(profile.avatarUrl)} alt="" loading="lazy" className="w-20 h-20 rounded-xl object-cover border-2 border-border" />
                ) : (
                  <div className="w-20 h-20 rounded-xl border-2 border-border bg-gradient-to-br from-primary/80 to-primary text-primary-foreground flex items-center justify-center font-heading font-bold text-xl">
                    {(profile.name?.trim()?.[0] || "?").toUpperCase()}
                  </div>
                )}
                <label className="cursor-pointer">
                  <input type="file" accept="image/*" className="hidden" onChange={(e) => onAvatarChange(e.target.files?.[0] || null)} />
                  <span className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-muted hover:bg-muted/70 text-sm font-medium">
                    <Camera className="w-4 h-4" /> Change photo
                  </span>
                </label>
              </div>
            </FormSection>
          )}

          {/* Company logo — Hiring mode only. Used as the main avatar across
              feed posts, job cards, messages, and the profile header. */}
          {isHiring && (
            <FormSection
              title="Company logo"
              description="Shown as your profile image throughout the app while you're in Hiring mode."
            >
              <div className="flex items-center gap-4">
                {profile.companyLogoUrl ? (
                  <img src={resolveAvatarUrl(profile.companyLogoUrl)} alt="" loading="lazy" className="w-20 h-20 rounded-xl object-cover border-2 border-border bg-muted" />
                ) : (
                  <div className="w-20 h-20 rounded-xl border-2 border-dashed border-border bg-muted flex items-center justify-center text-muted-foreground">
                    <Building2 className="w-7 h-7" />
                  </div>
                )}
                <div className="flex flex-col gap-2">
                  <label className="cursor-pointer">
                    <input type="file" accept="image/*" className="hidden" onChange={(e) => onCompanyLogoChange(e.target.files?.[0] || null)} />
                    <span className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-muted hover:bg-muted/70 text-sm font-medium">
                      <UploadIcon className="w-4 h-4" /> {profile.companyLogoUrl ? "Replace logo" : "Upload logo"}
                    </span>
                  </label>
                  {profile.companyLogoUrl && (
                    <button
                      type="button"
                      onClick={() => { updateProfile({ companyLogoUrl: "" }); toast.success("Company logo removed"); }}
                      className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="w-3 h-3" /> Remove
                    </button>
                  )}
                </div>
              </div>
            </FormSection>
          )}

          {/* Personal details — in Hiring mode these are clearly framed as
              the recruiter's own info to avoid confusion with the company
              details card below. */}
          {isHiring ? (
            <FormSection
              title="About you (the recruiter)"
              icon={<Camera className="w-4 h-4 text-hiring" />}
              description="Candidates see this name when you message them. Tell them about your company below."
            >
              <div className="space-y-2">
                <Label htmlFor="name" className="text-xs text-muted-foreground">Your full name</Label>
                <Input
                  id="name"
                  placeholder="Your full name"
                  value={profile.name}
                  onChange={(e) => updateProfile({ name: e.target.value })}
                />
              </div>
            </FormSection>
          ) : (
            <>
              <FormSection title={<Label htmlFor="name">Name</Label>}>
                <Input id="name" value={profile.name} onChange={(e) => updateProfile({ name: e.target.value })} />
              </FormSection>
              <JobSeekerResumeSection variant="edit" />
              <FormSection
                title={<Label htmlFor="bio">Bio</Label>}
                description={
                  profile.resumeUrl
                    ? "AI wrote this from your CV. You can change it."
                    : "Upload a CV in Resume above and AI will write your bio. You can edit anytime."
                }
              >
                <Textarea id="bio" rows={4} value={profile.bio} onChange={(e) => updateProfile({ bio: e.target.value })} />
              </FormSection>
            </>
          )}

          {/* Company (Hiring mode only) */}
          {isHiring && (
            <FormSection
              title="Company details"
              icon={<Building2 className="w-4 h-4 text-hiring" />}
            >
              <div className="space-y-2">
                <Label htmlFor="company_name" className="text-xs text-muted-foreground">Company name</Label>
                <Input
                  id="company_name"
                  placeholder="e.g. Cafe Amsterdam"
                  value={profile.companyName}
                  onChange={(e) => updateProfile({ companyName: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="company_description" className="text-xs text-muted-foreground">About the company</Label>
                <Textarea
                  id="company_description"
                  rows={3}
                  placeholder="What you do, your mission, your culture…"
                  value={profile.companyDescription}
                  onChange={(e) => updateProfile({ companyDescription: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="company_website" className="text-xs text-muted-foreground">Company website</Label>
                <Input
                  id="company_website"
                  type="url"
                  placeholder="https://yourcafe.nl"
                  value={profile.companyWebsite}
                  onChange={(e) => updateProfile({ companyWebsite: e.target.value })}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label className="text-xs text-muted-foreground">Industry</Label>
                  {/* Step 3.4: one shared searchable list with job categories. */}
                  <SearchableCombobox
                    value={profile.companyIndustry}
                    onChange={(v) => updateProfile({ companyIndustry: v })}
                    options={filterCategories("", profile.companyIndustry)}
                    placeholder="Select industry"
                    searchPlaceholder="Search industries…"
                    emptyText="No industry found."
                  />
                </div>
                <div className="space-y-2">
                  <Label className="text-xs text-muted-foreground">Company size</Label>
                  <Select
                    value={profile.companySize || undefined}
                    onValueChange={(v) => updateProfile({ companySize: v })}
                  >
                    <SelectTrigger><SelectValue placeholder="Select size" /></SelectTrigger>
                    <SelectContent>
                      {[
                        { value: "1-10", label: "1 to 10" },
                        { value: "11-50", label: "11 to 50" },
                        { value: "51-200", label: "51 to 200" },
                        { value: "201-500", label: "201 to 500" },
                        { value: "500+", label: "500+" },
                      ].map(({ value, label }) => (
                        <SelectItem key={value} value={value}>{label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

            </FormSection>
          )}

          {/* Location — separate for job seeker vs company (hiring) */}
          <FormSection
            title={isHiring ? "Company location" : "Your location"}
            description={
              isHiring
                ? "Your company city. This is not your personal location."
                : undefined
            }
          >
            <div className="grid grid-cols-2 gap-3">
              <SearchableCombobox
                value={locationFields.country}
                onChange={(v) => updateLocation({ country: v, city: "" })}
                options={countries}
                placeholder="Country"
                searchPlaceholder="Search countries…"
                emptyText="No country found."
              />
              {availableCities.length > 0 ? (
                <SearchableCombobox
                  value={locationFields.city}
                  onChange={(v) => updateLocation({ city: v })}
                  options={availableCities}
                  placeholder={locationFields.country ? "City" : "Pick country first"}
                  searchPlaceholder="Search cities…"
                  emptyText="Not listed? Type below"
                  disabled={!locationFields.country}
                />
              ) : (
                <Input
                  placeholder={locationFields.country ? "Enter your city" : "Pick country first"}
                  value={locationFields.city}
                  onChange={(e) => updateLocation({ city: e.target.value })}
                  disabled={!locationFields.country}
                />
              )}
            </div>
            {locationFields.country && availableCities.length > 0 && (
              <Input
                placeholder="Can't find your city? Type it here"
                value={!availableCities.includes(locationFields.city) ? locationFields.city : ""}
                onChange={(e) => updateLocation({ city: e.target.value })}
              />
            )}
          </FormSection>

          {/* Add your social media channels (Hiring mode only) */}
          {isHiring && (() => {
            const links = [
              { key: "linkedin", url: profile.companyLinkedin, Icon: IconLinkedin },
              { key: "instagram", url: profile.companyInstagram, Icon: IconInstagram },
              { key: "facebook", url: profile.companyFacebook, Icon: IconFacebook },
              { key: "tiktok", url: profile.companyTiktok, Icon: IconTiktok },
              { key: "youtube", url: profile.companyYoutube, Icon: IconYoutube },
              { key: "twitter", url: profile.companyTwitter, Icon: IconTwitter },
              { key: "whatsapp", url: profile.companyWhatsapp, Icon: IconWhatsapp },
            ].filter((l) => l.url && l.url.trim().length > 0);
            return (
              <FormSection title="Add your Social Media channels" optional>
                <button
                  type="button"
                  onClick={() => setSocialsOpen(true)}
                  className="w-full flex items-center gap-3 rounded-xl border-2 border-dashed border-primary/40 bg-primary/5 hover:bg-primary/10 transition-colors p-4 text-left"
                >
                  <span className="w-9 h-9 rounded-full bg-primary text-primary-foreground flex items-center justify-center flex-shrink-0">
                    <Plus className="w-5 h-5" />
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-semibold text-primary">
                      {links.length > 0 ? "Edit your social media channels" : "Add your social media channels"}
                    </span>
                    {links.length > 0 ? (
                      <span className="mt-1 flex items-center gap-2 text-muted-foreground flex-wrap">
                        {links.map(({ key, Icon }) => (
                          <Icon key={key} className="w-4 h-4" />
                        ))}
                      </span>
                    ) : (
                      <span className="block text-[11px] text-muted-foreground mt-0.5">
                        Let candidates explore your company across platforms
                      </span>
                    )}
                  </span>
                </button>
              </FormSection>
            );
          })()}

          {/* Step 4.2: languages and availability feed the search filters */}
          <FormSection
            title="Languages"
            optional
            description={
              isHiring
                ? "Languages your team works in. Candidates can filter jobs by language."
                : "Languages you speak. Employers can filter candidates by language."
            }
          >
            <LanguagePicker
              value={profile.languages}
              onChange={(languages) => updateProfile({ languages })}
            />
          </FormSection>

          {!isHiring && (
            <FormSection title="When can you start?" optional>
              <Select
                value={profile.availability || "not_set"}
                onValueChange={(v) =>
                  updateProfile(
                    availabilitySelectionPatch(
                      v === "not_set" ? "" : v,
                      profile.availabilityDate
                    )
                  )
                }
              >
                <SelectTrigger>
                  <SelectValue placeholder="Not set" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="not_set">Not set</SelectItem>
                  {AVAILABILITY_PICKER_OPTIONS.map((o) => (
                    <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {profile.availability === "from_date" && (
                <div className="space-y-1.5">
                  <Input
                    type="date"
                    aria-label="Start date"
                    min={new Date().toISOString().slice(0, 10)}
                    value={profile.availabilityDate}
                    onChange={(e) => updateProfile({ availabilityDate: e.target.value })}
                  />
                  <p className="text-xs text-muted-foreground">
                    {profile.availabilityDate
                      ? `Employers will see: ${availabilityDisplayLabel("from_date", profile.availabilityDate)}`
                      : "Pick the first day you can start."}
                  </p>
                </div>
              )}
            </FormSection>
          )}

          {/* Intro video (Job Seeker only) */}
          {!isHiring && (
          <FormSection
            title={PROFILE_INTRO_VIDEO_GUIDANCE.sectionTitle}
            description={PROFILE_INTRO_VIDEO_GUIDANCE.description}
          >
            {profile.introVideoUrl && (
              <SecureVideo src={profile.introVideoUrl} streamDirectly controls playsInline preload="metadata" className="w-full rounded-lg bg-muted aspect-video" />
            )}
            <div className="grid grid-cols-2 gap-2">
              <Button type="button" disabled={saving} onClick={handleIntroRecord} className="w-full">
                <Camera className="w-4 h-4 mr-2" />
                {profile.introVideoUrl ? "Record again" : "Record"}
              </Button>
              <Button type="button" variant="secondary" disabled={saving} onClick={handleIntroUpload} className="w-full">
                <UploadIcon className="w-4 h-4 mr-2" />
                {profile.introVideoUrl ? "Replace" : "Upload"}
              </Button>
            </div>
            {profile.introVideoUrl && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={saving}
                onClick={() => { updateProfile({ introVideoUrl: "" }); setIntroVideoDirty(false); toast.success("Intro video removed"); }}
                className="text-destructive hover:text-destructive"
              >
                <Trash2 className="w-4 h-4 mr-2" /> Remove video
              </Button>
            )}
            {progressPhase === "pick" && (
              <VideoUploadProgress
                progress={upload.progress}
                successMessage="Intro video ready. Press Save to upload."
                onRetry={upload.retry}
                leavePromptOpen={upload.leavePromptOpen}
                onConfirmLeave={upload.confirmLeave}
                onCancelLeave={upload.cancelLeave}
              />
            )}
            <div className="rounded-lg bg-muted/40 border border-border/50 px-3 py-2.5 space-y-2">
              <p className="text-xs font-semibold text-foreground">What to say</p>
              <ul className="space-y-1">
                {PROFILE_INTRO_VIDEO_GUIDANCE.tips.map((tip) => (
                  <li key={tip} className="text-xs text-muted-foreground leading-relaxed flex gap-2">
                    <span className="text-primary shrink-0">•</span>
                    <span>{tip}</span>
                  </li>
                ))}
              </ul>
            </div>
            <p className="text-xs text-muted-foreground">
              {PROFILE_INTRO_VIDEO_GUIDANCE.fileHint()}
            </p>

            {/* Hidden inputs that drive Record / Upload */}
            <input
              ref={introRecordRef}
              type="file"
              accept="video/*"
              capture="user"
              className="hidden"
              onChange={(e) => { onIntroVideo(e.target.files?.[0] || null); e.target.value = ""; }}
            />
            <input
              ref={introGalleryRef}
              type="file"
              accept="video/mp4,video/quicktime,video/webm,video/*"
              className="hidden"
              onChange={(e) => { onIntroVideo(e.target.files?.[0] || null); e.target.value = ""; }}
            />
          </FormSection>
          )}

        </div>

        {progressPhase === "save" && (
          <div className="pb-2">
            <VideoUploadProgress
              progress={upload.progress}
              successMessage={SAVED_VIDEO_SUCCESS}
              onRetry={upload.retry}
              leavePromptOpen={upload.leavePromptOpen}
              onConfirmLeave={upload.confirmLeave}
              onCancelLeave={upload.cancelLeave}
            />
          </div>
        )}

        <SheetFooter className="sm:shrink-0 sm:pt-4 sm:border-t sm:border-border/60 sm:bg-background">
          <Button
            disabled={saving}
            onClick={async () => {
              setProgressPhase("save");
              const hadVideo = introVideoDirty;
              const result = await upload.run(
                async (reporter: UploadProgressReporter) => {
                  const { error } = await saveProfileToDb(reporter);
                  if (error) return { ok: false as const, error };
                  return { ok: true as const, value: undefined };
                },
                {
                  onSuccess: () => {
                    try { sessionStorage.removeItem("hr_pending_profile"); } catch { /* best effort: ignore failure */ }
                    toast.success(hadVideo ? SAVED_VIDEO_SUCCESS : "Profile saved");
                    setIntroVideoDirty(false);
                    closeSheet();
                  },
                },
              );
              if (result.ok === false && /signed in/i.test(result.error)) {
                // Not signed in: preserve draft and redirect to sign-in
                upload.reset();
                try {
                  sessionStorage.setItem("hr_pending_profile", JSON.stringify(profile));
                } catch { /* best effort: ignore failure */ }
                toast.message("Please sign in to save your profile", {
                  description: "We'll restore your edits after you sign in.",
                });
                closeSheet(() => navigate("/signin", { state: { from: "/profile" } }));
              }
            }}
            className="w-full"
          >
            {saving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Save className="w-4 h-4 mr-2" />}
            {saving ? "Saving…" : "Save changes"}
          </Button>
        </SheetFooter>
      </SheetContent>

      <VideoRecorderDialog
        open={introRecorderOpen}
        onOpenChange={setIntroRecorderOpen}
        maxSeconds={60}
        onRecorded={(f) => onIntroVideo(f)}
        onUploadInstead={handleIntroUpload}
      />

      {/* Social media channels sub-sheet */}
      <Dialog open={socialsOpen} onOpenChange={setSocialsOpen}>
        <DialogContent className="max-w-md max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-2xl font-heading">Your social media channels</DialogTitle>
            <DialogDescription>
              Optional. Let candidates explore your company through your social media channels.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label className="flex items-center gap-2 text-sm font-semibold">
                <IconLinkedin className="w-4 h-4 text-[#0A66C2]" /> LinkedIn
                <span className="text-xs font-normal text-muted-foreground">Optional</span>
              </Label>
              <Input
                type="url"
                placeholder="linkedin.com/company/yourcompany"
                value={profile.companyLinkedin}
                onChange={(e) => updateProfile({ companyLinkedin: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label className="flex items-center gap-2 text-sm font-semibold">
                <IconInstagram className="w-4 h-4 text-[#E4405F]" /> Instagram
                <span className="text-xs font-normal text-muted-foreground">Optional</span>
              </Label>
              <Input
                type="url"
                placeholder="instagram.com/yourcompany"
                value={profile.companyInstagram}
                onChange={(e) => updateProfile({ companyInstagram: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label className="flex items-center gap-2 text-sm font-semibold">
                <IconFacebook className="w-4 h-4 text-[#1877F2]" /> Facebook
                <span className="text-xs font-normal text-muted-foreground">Optional</span>
              </Label>
              <Input
                type="url"
                placeholder="facebook.com/yourcompany"
                value={profile.companyFacebook}
                onChange={(e) => updateProfile({ companyFacebook: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label className="flex items-center gap-2 text-sm font-semibold">
                <IconTiktok className="w-4 h-4" /> TikTok
                <span className="text-xs font-normal text-muted-foreground">Optional</span>
              </Label>
              <Input
                type="url"
                placeholder="tiktok.com/@yourcompany"
                value={profile.companyTiktok}
                onChange={(e) => updateProfile({ companyTiktok: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label className="flex items-center gap-2 text-sm font-semibold">
                <IconYoutube className="w-4 h-4 text-[#FF0000]" /> YouTube
                <span className="text-xs font-normal text-muted-foreground">Optional</span>
              </Label>
              <Input
                type="url"
                placeholder="youtube.com/@yourcompany"
                value={profile.companyYoutube}
                onChange={(e) => updateProfile({ companyYoutube: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label className="flex items-center gap-2 text-sm font-semibold">
                <IconTwitter className="w-4 h-4" /> X (Twitter)
                <span className="text-xs font-normal text-muted-foreground">Optional</span>
              </Label>
              <Input
                type="url"
                placeholder="x.com/yourcompany"
                value={profile.companyTwitter}
                onChange={(e) => updateProfile({ companyTwitter: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label className="flex items-center gap-2 text-sm font-semibold">
                <IconWhatsapp className="w-4 h-4 text-[#25D366]" /> WhatsApp Business
                <span className="text-xs font-normal text-muted-foreground">Optional</span>
              </Label>
              <Input
                type="tel"
                placeholder="+31 6 1234 5678"
                value={profile.companyWhatsapp}
                onChange={(e) => updateProfile({ companyWhatsapp: e.target.value })}
              />
            </div>
          </div>

          <DialogFooter>
            <Button className="w-full" onClick={() => setSocialsOpen(false)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Sheet>
  );
};

export default EditProfileSheet;
