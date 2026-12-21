import type { VideoPost } from "./models";

export interface OpenToWorkFields {
  caption: string;
  hashtags: string;
  desiredRole: string;
  country: string;
  city: string;
  jobTypes: VideoPost["jobType"][];
  immediate: boolean;
  salaryCurrency: string;
  salaryMin: string;
  salaryMax: string;
  salaryPeriod: "year" | "month" | "hour";
}

export const OPEN_TO_WORK_INITIAL: OpenToWorkFields = {
  caption: "", hashtags: "", desiredRole: "", country: "", city: "",
  jobTypes: [], immediate: false,
  salaryCurrency: "€", salaryMin: "", salaryMax: "", salaryPeriod: "year",
};

export const SALARY_CURRENCIES = ["€", "$", "£", "₹", "¥", "A$", "C$"];
