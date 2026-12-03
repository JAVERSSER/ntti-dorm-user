"use client";

import { Check, ChevronDown, Search, X } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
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

/** Unlock waiting for the next frame (see the sheet's cleanup); run at once if a sheet opens first. */
let pendingUnlock: (() => void) | null = null;

/**
 * Lock the page behind the sheet. `overflow: hidden` on <html> alone is ignored for touch
 * scrolling by iOS Safari and some Android browsers, so the body is pinned in place
 * (position: fixed) and the scroll position is put back on close.
 */
function lockScroll() {
  if (pendingUnlock) pendingUnlock();
  const { body, documentElement: html } = document;
  const y = window.scrollY || html.scrollTop || 0;
  const before = {
    htmlOverflow: html.style.overflow,
    position: body.style.position,
    top: body.style.top,
    left: body.style.left,
    right: body.style.right,
    width: body.style.width,
  };
  html.style.overflow = "hidden";
  body.style.position = "fixed";
  body.style.top = `-${y}px`;
  body.style.left = "0";
  body.style.right = "0";
  body.style.width = "100%";
  return () => {
    html.style.overflow = before.htmlOverflow;
    body.style.position = before.position;
    body.style.top = before.top;
    body.style.left = before.left;
    body.style.right = before.right;
    body.style.width = before.width;
    window.scrollTo(0, y);
  };
}

/**
 * Our select: a field that opens a bottom sheet (a centred box on wider screens)
 * with big rows and, for long lists, a search box, so it is quick to use on a phone.
 * The value is sent with the form through a hidden input named `name` (none if `name` is left out).
 *
 * The sheet is a plain fixed overlay rendered into <body> (not a native <dialog>), and its
 * layout lives in globals.css (.sheet-overlay / .sheet-panel / .sheet-list) with fallbacks,
 * so it behaves the same in Safari (old and new), Chrome, Samsung Internet, Vivo / Oppo /
 * Xiaomi browsers and in-app browsers (Telegram, Facebook).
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
  const trigger = useRef<HTMLButtonElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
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

  // useLayoutEffect, not useEffect: locking the page, sizing the overlay and scrolling the list
  // all change the layout. Done before the first paint, the browser lays the page out once and
  // then only slides the sheet up. Done after (useEffect / requestAnimationFrame), old phones had
  // to re-lay out the whole page in the middle of the slide-up, and the animation stuttered.
  useLayoutEffect(() => {
    if (!open) return;
    const opener = trigger.current;
    const unlock = lockScroll();

    // Fit the overlay to the part of the screen the keyboard leaves free. iPhones put the
    // keyboard over the page instead of shrinking it, which would hide the sheet's rows.
    const vv = window.visualViewport;
    function fit() {
      const el = overlay.current;
      if (!vv || !el) return;
      el.style.top = `${vv.offsetTop}px`;
      el.style.height = `${vv.height}px`;
      el.style.bottom = "auto";
    }
    fit();
    vv?.addEventListener("resize", fit);
    vv?.addEventListener("scroll", fit);

    // Scroll only the list (scrollIntoView can also scroll the page in some browsers) so the
    // chosen option is in the middle, then focus it (not the search box), so the phone keyboard
    // does not pop up and cover half the list; people who want to search tap the box.
    const l = list.current;
    const chosen = l?.querySelector<HTMLButtonElement>('[aria-selected="true"]');
    const target = chosen ?? l?.querySelector<HTMLButtonElement>("button");
    if (l && chosen) l.scrollTop = chosen.offsetTop - l.clientHeight / 2 + chosen.offsetHeight / 2;
    if (target) {
      try {
        target.focus({ preventScroll: true });
      } catch {
        target.focus();
      }
    }

    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" || e.key === "Esc") {
        e.preventDefault();
        setOpen(false);
        return;
      }
      // Keep Tab inside the sheet while it is open.
      if (e.key === "Tab" && panel.current) {
        const items = Array.from(panel.current.querySelectorAll<HTMLElement>("button, input")).filter((el) => !el.hasAttribute("disabled"));
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    }
    document.addEventListener("keydown", onKey);

    return () => {
      document.removeEventListener("keydown", onKey);
      vv?.removeEventListener("resize", fit);
      vv?.removeEventListener("scroll", fit);
      setQuery("");
      // Let the sheet disappear first, then put the page back a frame later: on old phones,
      // doing both in one frame made closing feel slow. (Two requestAnimationFrames: one asked
      // for during the tap still runs before the sheet's removal is drawn.)
      const restore = () => {
        if (pendingUnlock !== restore) return;
        pendingUnlock = null;
        unlock();
        try {
          opener?.focus({ preventScroll: true });
        } catch {
          opener?.focus();
        }
      };
      pendingUnlock = restore;
      requestAnimationFrame(() => requestAnimationFrame(restore));
    };
  }, [open]);

  function close() {
    setOpen(false);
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
              ? "bg-brand-50 font-semibold text-brand-700 dark:text-blue-400"
              : cn(o.pinned ? "text-brand-700 dark:text-blue-400" : "text-slate-900", "hover:bg-slate-50 active:bg-slate-100"),
          )}
        >
          <span className="min-w-0 break-words">{o.label}</span>
          {selected && <Check aria-hidden className="size-5 shrink-0 text-brand-600 dark:text-blue-400" />}
        </button>
      </li>
    );
  }

  const sheet = (
    <div
      ref={overlay}
      className="sheet-overlay"
      // A tap on the dimmed area outside the sheet closes it.
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-sheet-title`}
        // A list with search keeps its full height while typing, instead of shrinking to the few matches.
        className={cn("sheet-panel bg-surface text-slate-900 shadow-2xl", searchable && "sheet-panel-tall")}
      >
        {/* Drag-handle look, so it reads as a sheet on phones. */}
        <div aria-hidden className="sheet-handle mx-auto mt-2.5 h-1.5 w-10 shrink-0 rounded-full bg-slate-300" />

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
              {/*
                No suggestion pop-up from the browser, keyboard or password managers under
                the box: type="text" (browsers keep a "recent searches" list for type="search"),
                no name, autocomplete off, and the opt-out attributes the managers read.
              */}
              <input
                type="text"
                inputMode="search"
                role="searchbox"
                autoCapitalize="off"
                data-1p-ignore
                data-lpignore="true"
                data-bwignore
                data-form-type="other"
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

        <ul ref={list} role="listbox" aria-label={label} className="sheet-list border-t border-slate-100 px-3 pt-2">
          {shown.map(row)}
          {shown.length === 0 && (
            <li className="px-4 py-10 text-center text-sm text-slate-500">{t("Nothing matches “{query}”.", { query: query.trim() })}</li>
          )}
          {pinned.length > 0 && <li aria-hidden className="mx-4 my-2 border-t border-slate-200" />}
          {pinned.map(row)}
        </ul>
      </div>
    </div>
  );

  return (
    <>
      {name && <input type="hidden" name={name} value={value} />}
      <button
        ref={trigger}
        type="button"
        id={id}
        onClick={() => setOpen(true)}
        disabled={all.length === 0}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-describedby={error ? `${id}-error` : undefined}
        className={cn(
          "group relative flex min-h-11 w-full items-center rounded-xl border bg-surface py-2.5 pl-3 pr-10 text-left sm:min-h-12 sm:py-3 sm:pl-4 sm:pr-12 text-base leading-6 outline-none transition focus-visible:ring-4 [-webkit-tap-highlight-color:transparent] active:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60",
          error ? "border-red-400 focus-visible:ring-red-100" : "border-slate-300 focus-visible:border-brand-500 focus-visible:ring-brand-100",
        )}
      >
        <span className={cn("truncate", current ? "font-medium text-slate-900" : "text-slate-400")}>{current?.label ?? placeholder}</span>
        <ChevronDown
          aria-hidden
          className="pointer-events-none absolute right-3 top-1/2 size-5 sm:right-4 -translate-y-1/2 text-slate-500 transition group-focus-visible:text-brand-600"
        />
      </button>

      {open && createPortal(sheet, document.body)}
    </>
  );
}
