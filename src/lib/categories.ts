// Structured job categories for Reelcruiter covering major industries.
// Step 3.4: this one shared list backs BOTH the job category picker and
// the company industry picker, so the two never drift apart.
export const jobCategories: string[] = [
  "Hospitality",
  "Construction",
  "IT / Technology",
  "Software Engineering",
  "Data & Analytics",
  "Design & Creative",
  "Product Management",
  "Marketing",
  "Sales",
  "Customer Service",
  "Healthcare",
  "Logistics & Supply Chain",
  "Finance & Accounting",
  "Education & Training",
  "Engineering",
  "Manufacturing",
  "Retail",
  "Administration & Office",
  "Human Resources",
  "Legal",
  "Real Estate",
  "Media & Communications",
  "Transportation & Driving",
  "Agriculture",
  "Security",
  "Cleaning & Facilities",
  "Beauty & Wellness",
  "Sports & Fitness",
  "Arts & Entertainment",
  "Government & Public Sector",
  "Non-profit & NGO",
  "Other",
];

/** Company industries use the same shared list as job categories. */
export const industries: string[] = jobCategories;

/**
 * Type-to-filter for the category/industry pickers: case-insensitive
 * substring match, exact-prefix matches first. Empty query returns
 * the full list. A current value missing from the list (legacy data)
 * is kept selectable by prepending it.
 */
export function filterCategories(
  query: string,
  currentValue?: string | null,
  list: string[] = jobCategories,
): string[] {
  const base =
    currentValue && !list.includes(currentValue) ? [currentValue, ...list] : list;
  const q = query.trim().toLowerCase();
  if (!q) return base;
  const prefix = base.filter((c) => c.toLowerCase().startsWith(q));
  const contains = base.filter(
    (c) => !c.toLowerCase().startsWith(q) && c.toLowerCase().includes(q),
  );
  return [...prefix, ...contains];
}
