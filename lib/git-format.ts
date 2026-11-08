/** A commit date for the history list (short) or the commit header (long). */
export function formatGitDate(iso: string, style: "short" | "long"): string {
  const date = new Date(iso);
  if (!iso || Number.isNaN(date.getTime())) return iso;
  if (style === "long") {
    return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  }
  return date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}
