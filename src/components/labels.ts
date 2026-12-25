import type { Tone } from "./ui";

export const SWAP_STATUS: Record<string, { label: string; tone: Tone }> = {
  PENDING_PEER: { label: "Waiting for coworker", tone: "amber" },
  PENDING_ADMIN: { label: "Waiting for admin", tone: "indigo" },
  APPROVED: { label: "Approved", tone: "green" },
  REJECTED: { label: "Rejected", tone: "red" },
  DECLINED: { label: "Declined", tone: "red" },
  CANCELLED: { label: "Cancelled", tone: "slate" },
};

export const REQUEST_STATUS: Record<string, { label: string; tone: Tone }> = {
  PENDING: { label: "Pending", tone: "amber" },
  APPROVED: { label: "Approved", tone: "green" },
  REJECTED: { label: "Rejected", tone: "red" },
  CANCELLED: { label: "Cancelled", tone: "slate" },
};

export const LEAVE_TYPES = [
  { value: "CASUAL", label: "Casual" },
  { value: "SICK", label: "Sick" },
  { value: "EARNED", label: "Earned / annual" },
  { value: "UNPAID", label: "Unpaid" },
] as const;
