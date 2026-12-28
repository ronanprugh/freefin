export const MIN_PASSWORD = 12;

export const usernameProblem = (username: string): string | null =>
  /^[\w.@+-]{3,60}$/.test(username)
    ? null
    : "Use 3 to 60 letters, numbers or . _ - @ + for the username.";

/** What's wrong with a new password, or null. */
export function passwordProblem(next: string, again: string): string | null {
  if (next.length < MIN_PASSWORD)
    return `Use at least ${MIN_PASSWORD} characters.`;
  if (next.length > 500) return "Use 500 characters or fewer.";
  if (next !== again) return "The new passwords don't match.";
  return null;
}
