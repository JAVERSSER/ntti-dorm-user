"use client";

import { Check, ChevronDown, Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/components/ui";
import { useT } from "@/i18n/client";

/** Show the search box only when the list is long enough to need it. */
const SEARCH_FROM = 8;

export type SheetOption = {
  value: string;
  label: string;
  /** Shown under a divider at the end and never hidden by the search (e.g. "My name is not in the list"). */
  pinned?: boolean;
};

/** "A-101", "a 101" and "A101" all match each other. */
function normalize(s: string) {
  return s.toLowerCase().replace(/[\s\-_./]+/g, "");
}

/**
 * Our select: a field that opens a bottom sheet (a centred box on wider screens)
 * with big rows and, for long lists, a search box, so it is quick to use on a phone.
 * The value is sent with the form through a hidden input named `name` (none if `name` is left out).
 */
export function SheetSelect({
  id,
  name,
  label,
  placeholder,
  options,
  value,
  onChange,
  error,
}: {
  id: string;
  name?: string;
  label: string;
  placeholder: string;
  options: (string | SheetOption)[];
  value: string;
  onChange: (value: string) => void;
  /** Already translated; makes the field red and is read out by screen readers. */
  error?: string | null;
}) {
  const t = useT();
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const all: SheetOption[] = options.map((o) => (typeof o === "string" ? { value: o, label: o } : o));
  const regular = all.filter((o) => !o.pinned);
  const pinned = all.filter((o) => o.pinned);
  const q = normalize(query);
  const shown = q ? regular.filter((o) => normalize(o.label).includes(q)) : regular;
  const searchable = regular.length >= SEARCH_FROM;
  const current = all.find((o) => o.value === value);

  // Keep the page behind the sheet from scrolling while it is open.
  useEffect(() => {
    if (!open) return;
    const html = document.documentElement;
    const before = html.style.overflow;
    html.style.overflow = "hidden";
    return () => {
      html.style.overflow = before;
    };
  }, [open]);

  function show() {
    const d = dialog.current;
    if (!d || d.open) return;
    d.showModal();
    setOpen(true);
    // Focus the chosen option (not the search box), so the phone keyboard does not
    // pop up and cover half the list; people who want to search tap the box.
    requestAnimationFrame(() => {
      const chosen = list.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]');
      const target = chosen ?? list.current?.querySelector<HTMLButtonElement>("button");
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "center" });
    });
  }

  function close() {
    dialog.current?.close();
  }

  function pick(next: string) {
    onChange(next);
    close();
  }

  function row(o: SheetOption) {
    const selected = o.value === value;
    return (
      <li key={o.value}>
        <button
          type="button"
          role="option"
          aria-selected={selected}
          onClick={() => pick(o.value)}
          className={cn(
            "flex min-h-13 w-full items-center justify-between gap-3 rounded-xl px-4 py-3 text-left text-base outline-none transition [-webkit-tap-highlight-color:transparent] focus-visible:ring-4 focus-visible:ring-brand-100",
            selected
              ? "bg-brand-50 font-semibold text-brand-700"
              : cn(o.pinned ? "text-brand-700" : "text-slate-900", "hover:bg-slate-50 active:bg-slate-100"),
          )}
        >
          <span className="min-w-0 break-words">{o.label}</span>
          {selected && <Check aria-hidden className="size-5 shrink-0 text-brand-600" />}
        </button>
      </li>
    );
  }

  return (
    <>
      {name && <input type="hidden" name={name} value={value} />}
      <button
        type="button"
        id={id}
        onClick={show}
        disabled={all.length === 0}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-describedby={error ? `${id}-error` : undefined}
        className={cn(
          "group relative flex min-h-12 w-full items-center rounded-xl border bg-surface py-3 pl-4 pr-12 text-left text-base leading-6 outline-none transition focus-visible:ring-4 [-webkit-tap-highlight-color:transparent] active:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60",
          error ? "border-red-400 focus-visible:ring-red-100" : "border-slate-300 focus-visible:border-brand-500 focus-visible:ring-brand-100",
        )}
      >
        <span className={cn("truncate", current ? "font-medium text-slate-900" : "text-slate-400")}>{current?.label ?? placeholder}</span>
        <ChevronDown
          aria-hidden
          className="pointer-events-none absolute right-4 top-1/2 size-5 -translate-y-1/2 text-slate-500 transition group-focus-visible:text-brand-600"
        />
      </button>

      <dialog
        ref={dialog}
        aria-labelledby={`${id}-sheet-title`}
        onClose={() => {
          setOpen(false);
          setQuery("");
        }}
        // A tap on the dimmed area outside the sheet closes it.
        onClick={(e) => {
          if (e.target === e.currentTarget) close();
        }}
        className={cn(
          "sheet-select m-0 flex-col overflow-hidden bg-surface p-0 text-slate-900 shadow-2xl open:flex backdrop:bg-slate-950/50",
          // Phone: a sheet along the bottom edge. Wider screens: a centred box.
          "inset-x-0 bottom-0 top-auto max-h-[85dvh] w-full max-w-none rounded-t-3xl",
          "sm:inset-0 sm:m-auto sm:max-h-[70vh] sm:max-w-md sm:rounded-2xl",
        )}
      >
        {/* Drag-handle look, so it reads as a sheet on phones. */}
        <div aria-hidden className="mx-auto mt-2.5 h-1.5 w-10 shrink-0 rounded-full bg-slate-300 sm:hidden" />

        <div className="flex shrink-0 items-center justify-between gap-3 px-5 pb-2 pt-3 sm:pt-5">
          <h2 id={`${id}-sheet-title`} className="text-lg font-bold">
            {label}
          </h2>
          <button
            type="button"
            onClick={close}
            aria-label={t("Close")}
            className="-mr-2 flex size-11 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100 active:bg-slate-200"
          >
            <X className="size-5" />
          </button>
        </div>

        {searchable && (
          <div className="shrink-0 px-5 pb-3">
            <div className="relative">
              <Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  // Enter picks the option when the search leaves exactly one.
                  if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    if (shown.length === 1) pick(shown[0].value);
                  }
                }}
                placeholder={t("Search")}
                aria-label={t("Search")}
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="done"
                className="block min-h-12 w-full rounded-xl border border-slate-300 bg-slate-50 pl-11 pr-4 text-base outline-none transition placeholder:text-slate-400 focus:border-brand-500 focus:bg-surface focus:ring-4 focus:ring-brand-100"
              />
            </div>
          </div>
        )}

        <ul
          ref={list}
          role="listbox"
          aria-label={label}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain border-t border-slate-100 px-3 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2"
        >
          {shown.map(row)}
          {shown.length === 0 && (
            <li className="px-4 py-10 text-center text-sm text-slate-500">{t("Nothing matches “{query}”.", { query: query.trim() })}</li>
          )}
          {pinned.length > 0 && <li aria-hidden className="mx-4 my-2 border-t border-slate-200" />}
          {pinned.map(row)}
        </ul>
      </dialog>
    </>
  );
}
