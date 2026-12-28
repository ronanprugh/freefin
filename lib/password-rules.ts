export const MIN_PASSWORD = 12;

/** What's wrong with a new password, or null. */
export function passwordProblem(next: string, again: string): string | null {
  if (next.length < MIN_PASSWORD)
    return `Use at least ${MIN_PASSWORD} characters.`;
  if (next.length > 500) return "Use 500 characters or fewer.";
  if (next !== again) return "The new passwords don't match.";
  return null;
}
