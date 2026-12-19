/**
 * Step 3.4: "Roles we hire for" on the company profile.
 *
 * Derived automatically from the employer's active job posts — no new
 * input burden. Categories come first (they describe the hiring area),
 * then specific job titles not already covered.
 */

export interface RoleSourcePost {
  category?: string | null;
  jobTitle?: string | null;
  isActive: boolean;
}

export function rolesWeHireFor(posts: RoleSourcePost[], limit = 8): string[] {
  const seen = new Set<string>();
  const roles: string[] = [];
  const add = (raw?: string | null) => {
    const value = (raw ?? "").trim();
    if (!value) return;
    const key = value.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    roles.push(value);
  };

  const active = posts.filter((p) => p.isActive);
  for (const post of active) add(post.category);
  for (const post of active) add(post.jobTitle);
  return roles.slice(0, limit);
}
