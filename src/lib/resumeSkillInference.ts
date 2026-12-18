import type { ParsedResume } from "@/lib/resumeParse";
import { sanitizeProfileSkills } from "@/lib/resumeSkillFilter";

const DEFAULT_SKILLS = [
  "Communication",
  "Teamwork",
  "Problem Solving",
  "Reliability",
  "Time Management",
];

const ROLE_SKILL_RULES: { pattern: RegExp; skills: string[] }[] = [
  {
    pattern: /\brestaurant|food service|hospitality|hotel|resort|chef|waiter|waitress|bartender|hostess|concierge|housekeep/i,
    skills: [
      "Customer Service",
      "Team Management",
      "Operations Management",
      "Communication",
      "Problem Solving",
    ],
  },
  {
    pattern: /\breception|front desk|guest service|guest relations/i,
    skills: ["Customer Service", "Communication", "Organization", "Multitasking"],
  },
  {
    pattern: /\bretail|store associate|shop assistant|cashier|merchandis/i,
    skills: ["Customer Service", "Sales", "Communication", "Attention to Detail"],
  },
  {
    pattern: /\bmanager|supervisor|team lead|head of|director/i,
    skills: ["Leadership", "Team Management", "Decision Making", "Operations Management"],
  },
  {
    pattern: /\bsales|business development|account executive/i,
    skills: ["Sales", "Negotiation", "Relationship Building", "Communication"],
  },
  {
    pattern: /\bsoftware|developer|engineer|programmer|full[\s-]?stack|backend|frontend/i,
    skills: ["Problem Solving", "Technical Analysis", "Collaboration", "Attention to Detail"],
  },
  {
    pattern: /\bnurse|healthcare|clinical|medical|care assistant|hospital/i,
    skills: ["Patient Care", "Communication", "Teamwork", "Attention to Detail"],
  },
  {
    pattern: /\bdriver|delivery|courier|logistics|warehouse|dispatch/i,
    skills: ["Time Management", "Reliability", "Organization", "Safety Awareness"],
  },
  {
    pattern: /\bteacher|tutor|instructor|education|training/i,
    skills: ["Communication", "Instruction", "Patience", "Organization"],
  },
  {
    pattern: /\baccountant|finance|bookkeep|payroll|audit/i,
    skills: ["Attention to Detail", "Numeracy", "Organization", "Analytical Thinking"],
  },
  {
    pattern: /\bmarketing|social media|content|brand/i,
    skills: ["Communication", "Creativity", "Marketing", "Content Creation"],
  },
  {
    pattern: /\bcleaning|janitor|facilities|maintenance/i,
    skills: ["Reliability", "Attention to Detail", "Time Management", "Safety Awareness"],
  },
];

export function inferSkillsFromResume(text: string, parsed: ParsedResume): string[] {
  const skills = new Set<string>();
  const blob = [
    text,
    parsed.experiences.map((e) => `${e.title} ${e.company} ${e.category}`).join(" "),
    parsed.skills.join(" "),
  ].join(" ");

  for (const rule of ROLE_SKILL_RULES) {
    if (rule.pattern.test(blob)) {
      for (const skill of rule.skills) skills.add(skill);
    }
  }

  const sanitized = sanitizeProfileSkills([...skills], 8, text);
  if (sanitized.length >= 3) return sanitized;

  for (const skill of DEFAULT_SKILLS) {
    if (sanitized.length >= 6) break;
    if (!sanitized.some((s) => s.toLowerCase() === skill.toLowerCase())) {
      sanitized.push(skill);
    }
  }

  return sanitizeProfileSkills(sanitized, 8, text);
}
