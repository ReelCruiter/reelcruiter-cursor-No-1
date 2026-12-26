import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

/**
 * Step 1.4: account deletion must remove the profile, CV and videos — not
 * just the auth user. Order: storage files first (while we still know the
 * user id), then app rows, then the auth user itself. Every cleanup step is
 * best-effort: a failure in one table/bucket is logged and deletion
 * continues, so a half-cleaned account can never block the final auth
 * deletion. If any cleanup step fails, deletion stops before the
 * sign-in is removed and the user is told to try again, so success is
 * never reported for a half-deleted account. Runs entirely server-side with the service role; no keys ever
 * reach the browser.
 */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    // Verify the calling user
    const userClient = createClient(supabaseUrl, Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userError } = await userClient.auth.getUser();
    if (userError || !userData.user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const userId = userData.user.id;
    const admin = createClient(supabaseUrl, serviceRoleKey);
    const problems: string[] = [];

    // --- Storage: remove every file under the user's folder in each bucket.
    const deleteStorageFolder = async (bucket: string, prefix: string, depth = 0): Promise<void> => {
      if (depth > 4) return;
      const { data: entries, error } = await admin.storage.from(bucket).list(prefix, { limit: 1000 });
      if (error || !entries) {
        if (error) problems.push(`storage list ${bucket}/${prefix}: ${error.message}`);
        return;
      }
      const files: string[] = [];
      for (const entry of entries) {
        const path = prefix ? `${prefix}/${entry.name}` : entry.name;
        if (entry.id === null) {
          await deleteStorageFolder(bucket, path, depth + 1); // subfolder
        } else {
          files.push(path);
        }
      }
      if (files.length) {
        const { error: removeError } = await admin.storage.from(bucket).remove(files);
        if (removeError) problems.push(`storage remove ${bucket}: ${removeError.message}`);
      }
    };
    // Every bucket that can hold this user's files, under <userId>/…:
    // CVs, intro/post/experience videos, profile photos, chat files and
    // support attachments.
    for (const bucket of [
      "resumes",
      "post-videos",
      "post-media",
      "avatars",
      "chat-attachments",
      "support-attachments",
    ]) {
      await deleteStorageFolder(bucket, userId);
    }

    // --- App data. Posts first so applications to them cascade away.
    const tryDelete = async (label: string, run: () => PromiseLike<{ error: { message: string } | null }>) => {
      try {
        const { error } = await run();
        if (error) problems.push(`${label}: ${error.message}`);
      } catch (e) {
        problems.push(`${label}: ${(e as Error).message}`);
      }
    };

    await tryDelete("comment_likes", () => admin.from("comment_likes").delete().eq("user_id", userId));
    await tryDelete("post_comments", () => admin.from("post_comments").delete().eq("user_id", userId));
    await tryDelete("post_likes", () => admin.from("post_likes").delete().eq("user_id", userId));
    await tryDelete("saved_jobs", () => admin.from("saved_jobs").delete().eq("user_id", userId));
    await tryDelete("posts", () => admin.from("posts").delete().eq("user_id", userId));
    await tryDelete("job_applications", () => admin.from("job_applications").delete().eq("applicant_id", userId));
    await tryDelete("experiences", () => admin.from("experiences").delete().eq("user_id", userId));
    await tryDelete("user_skills", () => admin.from("user_skills").delete().eq("user_id", userId));
    await tryDelete("user_education", () => admin.from("user_education").delete().eq("user_id", userId));
    await tryDelete("messages", () => admin.from("messages").delete().or(`sender_id.eq.${userId},recipient_id.eq.${userId}`));
    await tryDelete("conversations", () => admin.from("conversations").delete().or(`user1_id.eq.${userId},user2_id.eq.${userId}`));
    await tryDelete("profiles", () => admin.from("profiles").delete().eq("user_id", userId));
    await tryDelete("user_follows", () => admin.from("user_follows").delete().or(`follower_id.eq.${userId},following_id.eq.${userId}`));
    await tryDelete("notifications", () => admin.from("notifications").delete().or(`recipient_id.eq.${userId},actor_id.eq.${userId}`));
    await tryDelete("user_blocks", () => admin.from("user_blocks").delete().or(`blocker_user_id.eq.${userId},blocked_user_id.eq.${userId}`));
    await tryDelete("user_reports", () => admin.from("user_reports").delete().eq("reporter_user_id", userId));
    await tryDelete("support_messages", () => admin.from("support_messages").delete().eq("user_id", userId));
    await tryDelete("user_certificates", () => admin.from("user_certificates").delete().eq("user_id", userId));
    await tryDelete("push_subscriptions", () => admin.from("push_subscriptions").delete().eq("user_id", userId));
    await tryDelete("conversation_deletes", () => admin.from("conversation_deletes").delete().eq("user_id", userId));
    await tryDelete("job_invites", () =>
      admin.from("job_invites").delete().or(`candidate_id.eq.${userId},employer_id.eq.${userId}`)
    );
    await tryDelete("employer_usage", () => admin.from("employer_usage").delete().eq("employer_id", userId));
    if (userData.user.email) {
      await tryDelete("contact_inquiries", () =>
        admin.from("contact_inquiries").delete().eq("email", userData.user.email!)
      );
    }

    if (problems.length) {
      // Do not claim success and do not delete the sign-in yet: the user
      // can try again and the cleanup above is safe to repeat.
      console.error("[delete-account] partial cleanup problems", { userId, problems });
      return new Response(
        JSON.stringify({ error: "Some of your data could not be deleted. Please try again." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Finally delete the auth user
    const { error: deleteError } = await admin.auth.admin.deleteUser(userId);
    if (deleteError) {
      return new Response(JSON.stringify({ error: deleteError.message }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ success: true }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: (e as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
