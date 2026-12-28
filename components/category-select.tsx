"use client";

import { Check, ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { CategoryView } from "@/lib/server/queries";
import { CategoryIcon } from "./category-icon";

const GROUPS = [
  ["expense", "Spending"],
  ["income", "Income"],
  ["transfer", "Not counted"],
] as const;
const GAP = 4;
const EDGE = 8;

/**
 * A select with icons, which the browser's own can't show everywhere. Focus
 * stays on the button, and the list is a popover so a dialog can't clip it.
 */
export function CategorySelect({
  categories,
  value,
  onChange,
  label,
  id,
  any,
}: {
  categories: CategoryView[];
  value: string;
  onChange: (id: string) => void;
  label?: string;
  id?: string;
  /** For filtering: names the empty choice, and offers "Uncategorized" too. */
  any?: string;
}) {
  const listId = useId();
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: "", at: 0 });
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  // "Uncategorized" is a state rather than an answer.
  const usable = categories.filter((c) => any || c.id !== "uncategorized");
  const groups = GROUPS.map(([kind, title]) => ({
    title,
    items: usable.filter((c) => c.kind === kind),
  })).filter((g) => g.items.length);
  const options = [
    ...(any ? [{ id: "", name: any }] : []),
    ...groups.flatMap((g) => g.items),
  ];
  const chosen = options.find((o) => o.id === value);
  const optionId = (i: number) => `${listId}-${i}`;

  const close = () => list.current?.hidePopover();
  const move = (i: number) => {
    const to = Math.max(0, Math.min(options.length - 1, i));
    setActive(to);
    document.getElementById(optionId(to))?.scrollIntoView({ block: "nearest" });
  };
  const choose = (i: number) => {
    close();
    const next = options[i];
    if (next && next.id !== value) onChange(next.id);
  };

  /** Below the button, or above it where there is more room. */
  const place = () => {
    const at = button.current!.getBoundingClientRect();
    const style = list.current!.style;
    const [width, height] = [
      document.documentElement.clientWidth,
      window.innerHeight,
    ];
    const below = height - at.bottom - GAP - EDGE;
    const above = at.top - GAP - EDGE;
    const up = below < 280 && above > below;
    const wide = Math.min(Math.max(at.width, 260), width - 2 * EDGE);
    style.width = `${wide}px`;
    style.left = `${Math.max(EDGE, Math.min(at.left, width - wide - EDGE))}px`;
    style.top = up ? "auto" : `${at.bottom + GAP}px`;
    style.bottom = up ? `${height - at.top + GAP}px` : "auto";
    style.maxHeight = `${Math.min(400, up ? above : below)}px`;
  };

  // The list doesn't follow the button, so it closes when the page moves.
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (e.target !== list.current) list.current?.hidePopover();
    };
    window.addEventListener("scroll", away, true);
    window.addEventListener("resize", away);
    return () => {
      window.removeEventListener("scroll", away, true);
      window.removeEventListener("resize", away);
    };
  }, [open]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const now = e.timeStamp;
    const typing = now - typed.current.at < 700 && typed.current.text !== "";
    const letter = e.key.length === 1 && (e.key !== " " || typing);
    if (!open) {
      if (!letter && !["Enter", " ", "ArrowDown", "ArrowUp"].includes(e.key))
        return;
      e.preventDefault();
      list.current?.showPopover();
      if (!letter) return;
    }
    if (letter) {
      e.preventDefault();
      const text = (typing ? typed.current.text : "") + e.key.toLowerCase();
      typed.current = { text, at: now };
      const found = options.findIndex((o) =>
        o.name.toLowerCase().startsWith(text),
      );
      // Waits for the list to be on screen when this key opened it.
      if (found >= 0) requestAnimationFrame(() => move(found));
      return;
    }
    if (e.key === "Tab") return close();
    const to = {
      ArrowDown: active + 1,
      ArrowUp: active - 1,
      Home: 0,
      End: options.length - 1,
    }[e.key];
    if (to !== undefined) {
      e.preventDefault();
      move(to);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      choose(active);
    }
  };

  const option = (o: { id: string; name: string }) => {
    const i = options.indexOf(o as (typeof options)[number]);
    return (
      <div
        key={o.id}
        id={optionId(i)}
        role="option"
        aria-selected={o.id === value}
        className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 ${i === active ? "bg-raised" : ""}`}
        onPointerMove={() => i !== active && setActive(i)}
        onClick={() => choose(i)}
      >
        {o.id ? <CategoryIcon id={o.id} /> : <span className="size-5" />}
        <span className="min-w-0 flex-1 break-words">{o.name}</span>
        {o.id === value && <Check aria-hidden className="size-5 shrink-0" />}
      </div>
    );
  };

  return (
    <>
      <button
        ref={button}
        id={id}
        type="button"
        role="combobox"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open ? optionId(active) : undefined}
        popoverTarget={listId}
        className="field flex min-w-0 items-center gap-2.5 text-left"
        onKeyDown={onKeyDown}
        // Space would otherwise also click the button when released.
        onKeyUp={(e) => e.key === " " && e.preventDefault()}
        onBlur={close}
      >
        {chosen?.id && <CategoryIcon id={chosen.id} />}
        <span className="min-w-0 flex-1 truncate">
          {chosen?.name ?? "Choose a category"}
        </span>
        <ChevronDown aria-hidden className="size-4 shrink-0" />
      </button>
      <div
        ref={list}
        id={listId}
        popover="auto"
        role="listbox"
        aria-label={label ?? "Category"}
        className="fixed m-0 overflow-y-auto overscroll-contain rounded-xl border border-line bg-ground p-1.5 text-base font-normal text-ink shadow-lg"
        // Keeps focus on the button, so the keyboard still works after a click.
        onMouseDown={(e) => e.preventDefault()}
        onBeforeToggle={(e) => {
          if (e.newState !== "open") return;
          place();
          setActive(
            Math.max(
              0,
              options.findIndex((o) => o.id === value),
            ),
          );
        }}
        onToggle={(e) => {
          const shown = e.newState === "open";
          setOpen(shown);
          if (!shown) return;
          // Safari doesn't focus a button when it is clicked.
          button.current?.focus({ preventScroll: true });
          list.current
            ?.querySelector("[aria-selected=true]")
            ?.scrollIntoView({ block: "nearest" });
        }}
      >
        {any && option(options[0])}
        {groups.map((g) => (
          <div key={g.title} role="group" aria-label={g.title}>
            <div aria-hidden className="px-3 pt-3 pb-1 text-sm text-soft">
              {g.title}
            </div>
            {g.items.map(option)}
          </div>
        ))}
      </div>
    </>
  );
}

/** The same list inside a plain form. */
export function CategoryFilter({
  categories,
  value: initial,
  id,
}: {
  categories: CategoryView[];
  value: string;
  id: string;
}) {
  const [value, setValue] = useState(initial);
  return (
    <>
      {value && <input type="hidden" name="category" value={value} />}
      <CategorySelect
        id={id}
        any="All categories"
        categories={categories}
        value={value}
        onChange={setValue}
      />
    </>
  );
}
