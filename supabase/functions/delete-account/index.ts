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
 * deletion. Runs entirely server-side with the service role; no keys ever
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
    // CVs live in resumes/<userId>/…, intro + post + experience videos in
    // post-videos/<userId>/… (intro videos under an intro/ subfolder).
    await deleteStorageFolder("resumes", userId);
    await deleteStorageFolder("post-videos", userId);

    // --- App data. Posts first so applications to them cascade away.
    const tryDelete = async (label: string, run: () => PromiseLike<{ error: { message: string } | null }>) => {
      try {
        const { error } = await run();
        if (error) problems.push(`${label}: ${error.message}`);
      } catch (e) {
        problems.push(`${label}: ${(e as Error).message}`);
      }
    };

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

    if (problems.length) {
      console.error("[delete-account] partial cleanup problems", { userId, problems });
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
