import { z } from "zod";

// Prevents filter-string injection into the YouTube Analytics API's `filters`
// parameter (e.g. a crafted "id;country==XX" value smuggling in extra clauses).
export const videoIdSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{11}$/, "video_id must be an 11-character YouTube video ID");
