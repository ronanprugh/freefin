"use client";

import { useRef } from "react";
import {
  setPaletteAction,
  setThemeAction,
  uploadThemeAction,
} from "@/app/actions";
import {
  PRESET_IDS,
  PRESETS,
  type Colors,
  type CustomTheme,
  type PaletteId,
  type ThemeColors,
} from "@/lib/themes";
import { THEMES, type Theme } from "@/lib/types";
import { useSave } from "./toast";

const MODE_NAMES: Record<Theme, string> = {
  system: "Match my device",
  light: "Light",
  dark: "Dark",
};

export function ThemePicker({
  mode,
  palette,
  custom,
}: {
  mode: Theme;
  palette: PaletteId;
  custom: CustomTheme | null;
}) {
  const [busy, save] = useSave();
  const file = useRef<HTMLInputElement>(null);
  const choices: [PaletteId, ThemeColors][] = PRESET_IDS.map((id) => [
    id,
    PRESETS[id],
  ]);
  if (custom) choices.push(["custom", custom]);

  return (
    <>
      <fieldset className="mt-2" disabled={busy}>
        <legend className="sr-only">Light or dark</legend>
        <div className="flex flex-wrap gap-x-6">
          {THEMES.map((t) => (
            <label key={t} className="flex min-h-11 items-center gap-2">
              <input
                type="radio"
                name="mode"
                checked={t === mode}
                onChange={() => save(() => setThemeAction(t))}
              />
              {MODE_NAMES[t]}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="mt-3" disabled={busy}>
        <legend className="label">Theme</legend>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {choices.map(([id, t]) => (
            <label
              key={id}
              className="overflow-hidden rounded-xl border border-line has-checked:outline-3 has-checked:outline-bar has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-bar"
            >
              <span aria-hidden className="flex">
                <Sample colors={t.light} />
                <Sample colors={t.dark} />
              </span>
              <span className="flex min-h-11 items-center gap-2 px-3 text-sm font-semibold">
                <input
                  type="radio"
                  name="palette"
                  checked={id === palette}
                  onChange={() => save(() => setPaletteAction(id))}
                />
                <span className="min-w-0 truncate">{t.name}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <h3 className="mt-6 font-semibold">Make your own</h3>
      <p className="mt-1 mb-3 max-w-prose text-soft">
        Download the theme you&apos;re using, change its hex colors in any text
        editor, then upload it. It replaces the last one you uploaded.
      </p>
      <div className="flex flex-wrap gap-3">
        <a className="button-quiet" href="/theme" download>
          Download theme
        </a>
        <button
          className="button-quiet"
          disabled={busy}
          onClick={() => file.current?.click()}
        >
          Upload theme
        </button>
        <input
          ref={file}
          type="file"
          accept=".json,application/json"
          aria-label="Theme file"
          className="hidden"
          onChange={(e) => {
            const picked = e.target.files?.[0];
            // So the same file can be picked again after another edit.
            e.target.value = "";
            if (picked)
              save(async () =>
                picked.size > 100_000
                  ? {
                      ok: false,
                      message: "That file is too big to be a theme.",
                    }
                  : uploadThemeAction(await picked.text()),
              );
          }}
        />
      </div>
    </>
  );
}

/** A tiny page: a card with stripes, a line of text and a button. */
function Sample({ colors: c }: { colors: Colors }) {
  return (
    <span className="block flex-1 p-2" style={{ background: c.background }}>
      <span
        className="block overflow-hidden rounded border"
        style={{
          background: c.card,
          borderColor: c.lines,
          boxShadow: c.glow && `0 0 0.5rem ${c.glow}`,
        }}
      >
        <span
          className="block px-1.5 pt-1 pb-1.5 text-sm leading-none font-bold"
          style={{ color: c.cardText }}
        >
          $25
        </span>
        {[c.stripe1, c.stripe2, c.stripe3, c.stripe4, c.stripe5].map((s, i) => (
          <span key={i} className="block h-0.75" style={{ background: s }} />
        ))}
      </span>
      <span className="mt-2 flex items-center gap-1.5">
        <span className="h-1 flex-1 rounded" style={{ background: c.accent }} />
        <span className="h-3 w-5 rounded-sm" style={{ background: c.button }} />
      </span>
    </span>
  );
}
