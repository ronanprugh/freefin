export interface NamedAccount {
  /** The bank's name for it, or the one in the uploaded file. Never changes. */
  name: string;
  nickname: string | null;
  /** Filled through Plaid, so uploads can't add to it. */
  synced: boolean;
}

export const shownName = (a: Pick<NamedAccount, "name" | "nickname">) =>
  a.nickname ?? a.name;

/** The account that a file means: its own name first, then a nickname. */
export function findAccount<T extends NamedAccount>(
  list: T[],
  text: string,
): T | undefined {
  const wanted = text.trim().toLowerCase();
  return (
    list.find((a) => a.name === text) ??
    list.find((a) =>
      [a.name, a.nickname].some((n) => n?.toLowerCase() === wanted),
    )
  );
}
