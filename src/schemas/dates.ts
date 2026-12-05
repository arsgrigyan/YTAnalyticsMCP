import { z } from "zod";

export const dateStringSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be in YYYY-MM-DD format");

export const presetSchema = z.enum(["last_7_days", "last_28_days", "last_90_days", "last_365_days"]);
