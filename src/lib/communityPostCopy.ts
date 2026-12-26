type CommunityPostAudience = "hiring" | "job_seeker";



export const communityPostVisibilityCopy = (audience: CommunityPostAudience): string => {
  return audience === "hiring"
    ? "Everyone can see Community posts. Job seekers see your job posts."
    : "Everyone can see Community posts. Employers see your Open to Work videos.";
};

export const communityPostPublicProfileCopy =
  "Everyone can see Community posts.";
