import { supabase } from "@/integrations/supabase/client";
import { resolveFreshUserId } from "@/lib/authCache";
import type { Experience } from "@/lib/models";
import { reportUploadStage, videoStorageMeta } from "@/lib/videoUpload";
import {
  resolvePreparedVideo,
  type VideoPreparationHandle,
} from "@/lib/videoPreparation";
import type { UploadProgressReporter } from "@/lib/videoUploadProgress";

export interface DbExperienceRow {
  id: string;
  user_id: string;
  title: string;
  company: string;
  start_date: string;
  end_date: string | null;
  is_current: boolean;
  video_url: string | null;
  category: string;
  created_at: string;
  updated_at: string;
}

export const dbRowToExperience = (row: DbExperienceRow): Experience => ({
  id: row.id,
  title: row.title,
  company: row.company,
  startDate: row.start_date,
  endDate: row.end_date,
  isCurrent: row.is_current,
  videoUrl: row.video_url || "",
  category: row.category,
});

export async function uploadExperienceVideo(
  file: File,
  userId: string,
  reporter?: UploadProgressReporter,
  preparation?: VideoPreparationHandle | null
): Promise<{ url: string | null; error: string | null }> {
  // Probe, enforce the 60s cap, and compress/convert so the upload
  // succeeds and the result plays in every browser. A background
  // preparation started at pick time is awaited, not repeated.
  const prepared = await resolvePreparedVideo(file, reporter, preparation);
  if (prepared.ok === false) return { url: null, error: prepared.error };

  reportUploadStage(reporter, prepared.file.size);
  const ownerId = await resolveFreshUserId();
  if (!ownerId) return { url: null, error: "You must be signed in to upload a video." };
  void userId;
  const { ext, contentType } = videoStorageMeta(prepared.file);
  const path = `${ownerId}/experiences/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await supabase.storage
    .from("post-videos")
    .upload(path, prepared.file, { contentType, upsert: false });
  if (error) return { url: null, error: error.message };
  // Step 1.2: store the storage path; playback signs it on demand.
  return { url: path, error: null };
}

export async function fetchUserExperiences(userId: string): Promise<Experience[]> {
  const { data, error } = await supabase
    .from("experiences")
    .select("*")
    .eq("user_id", userId)
    .order("is_current", { ascending: false })
    .order("end_date", { ascending: false, nullsFirst: true })
    .order("start_date", { ascending: false });
  if (error || !data) return [];
  return (data as DbExperienceRow[]).map(dbRowToExperience);
}

export interface ExperienceInput {
  title: string;
  company: string;
  startDate: string;
  endDate: string | null;
  isCurrent: boolean;
  videoUrl: string;
  category: string;
}

export async function createExperience(
  input: ExperienceInput
): Promise<{ id: string | null; error: string | null }> {
  const { awaitCurrentUserId } = await import("@/lib/authCache");
  const userId = await awaitCurrentUserId();
  if (!userId) return { id: null, error: "You must be signed in." };
  const { data, error } = await supabase
    .from("experiences")
    .insert({
      user_id: userId,
      title: input.title,
      company: input.company,
      start_date: input.startDate,
      end_date: input.isCurrent ? null : input.endDate,
      is_current: input.isCurrent,
      video_url: input.videoUrl || null,
      category: input.category,
    })
    .select("id")
    .single();
  if (error) return { id: null, error: error.message };
  return { id: data.id, error: null };
}

export async function updateExperienceDb(
  id: string,
  input: ExperienceInput
): Promise<{ error: string | null }> {
  const { error } = await supabase
    .from("experiences")
    .update({
      title: input.title,
      company: input.company,
      start_date: input.startDate,
      end_date: input.isCurrent ? null : input.endDate,
      is_current: input.isCurrent,
      video_url: input.videoUrl || null,
      category: input.category,
    })
    .eq("id", id);
  return { error: error?.message || null };
}

export async function deleteExperienceDb(id: string): Promise<{ error: string | null }> {
  const { error } = await supabase.from("experiences").delete().eq("id", id);
  return { error: error?.message || null };
}
