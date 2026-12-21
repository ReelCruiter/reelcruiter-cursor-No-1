import { CURRENCY_CODES, DEFAULT_CURRENCY } from "./currencies";
import type { VideoPost } from "./models";

export interface OpenToWorkFields {
  caption: string;
  hashtags: string;
  desiredRole: string;
  country: string;
  city: string;
  jobTypes: VideoPost["jobType"][];
  immediate: boolean;
  /** ISO currency code (shared list in currencies.ts). Legacy drafts
   * may hold a bare symbol; readers normalize with
   * normalizeCurrencyCode. */
  salaryCurrency: string;
  salaryMin: string;
  salaryMax: string;
  salaryPeriod: "year" | "month" | "hour";
}

export const OPEN_TO_WORK_INITIAL: OpenToWorkFields = {
  caption: "", hashtags: "", desiredRole: "", country: "", city: "",
  jobTypes: [], immediate: false,
  salaryCurrency: DEFAULT_CURRENCY, salaryMin: "", salaryMax: "", salaryPeriod: "year",
};

/** The shared currency list, EUR first: same options as job pay. */
export const SALARY_CURRENCIES: string[] = CURRENCY_CODES;
