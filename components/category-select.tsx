import type { CategoryView } from "@/lib/server/queries";

const GROUPS = [
  ["expense", "Spending"],
  ["income", "Income"],
  ["transfer", "Not counted"],
] as const;

/** "Uncategorized" is a state rather than an answer, so it isn't offered. */
export function CategorySelect({
  categories,
  value,
  onChange,
  label,
  id,
}: {
  categories: CategoryView[];
  value: string;
  onChange: (id: string) => void;
  label?: string;
  id?: string;
}) {
  const usable = categories.filter((c) => c.id !== "uncategorized");
  return (
    <select
      id={id}
      className="field"
      aria-label={label}
      value={usable.some((c) => c.id === value) ? value : ""}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="" disabled>
        Choose a category
      </option>
      {GROUPS.map(([kind, title]) => (
        <optgroup key={kind} label={title}>
          {usable
            .filter((c) => c.kind === kind)
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
        </optgroup>
      ))}
    </select>
  );
}
