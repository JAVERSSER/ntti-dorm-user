"use client";

import { Check, CheckCircle2, Clock, Copy, Download, Info, Lock, QrCode, RotateCcw, Smartphone } from "lucide-react";
import Image from "next/image";
import { useActionState, useEffect, useRef, useState, useSyncExternalStore, useTransition, type FormEvent, type ReactNode } from "react";
import { Alert, buttonClass, Card, cn, Spinner } from "@/components/ui";
import { nextDownloadName, saveActivePayment, useActivePayment } from "@/lib/local-saves";
import type { PaidResult } from "@/lib/payments";
import { checkPayment, simulatePayment, startPayment, type StartState } from "./actions";
import { useT } from "@/i18n/client";
import { SheetSelect } from "./sheet-select";

type Resident = { room: string; name: string; grade: string; institution: string };
type Props = {
  rooms: string[];
  institutions: string[];
  grades: string[];
  residents: Resident[];
  monthlyFee: number | null;
  /** closes = last day residents can pay for that month (YYYY-MM-DD). */
  months: { value: string; label: string; closes: string; note: string | null }[];
  /** Who to contact when payments are closed or a month's time has ended. */
  closedMessage: string;
  /** This month and next month; only state "open" can be chosen. */
  choices: { value: string; label: string; when: "this" | "next"; opens: string; closes: string; note: string | null; state: "open" | "soon" | "closed" }[];
  /** When no month is open: the next scheduled opening (opens = YYYY-MM-DD), if any. */
  nextOpen: { label: string; opens: string; note: string | null } | null;
  /** PAYMENT_TEST_MODE: show the "Simulate payment" button (never in production). */
  testMode?: boolean;
};
type QrState = Extract<StartState, { status: "qr" }>;

/** Value of the "my name is not in the list" choice. */
const OTHER = "__other__";

/** How often the page asks the server whether the QR was paid. */
const POLL_MS = 5000;
/** A saved QR is brought back after a reload until this long after it expired. */
const RESTORE_QR_MS = 60 * 60_000;

/** "2026-12-25" → "25 Dec 2026". */
function day(ymd: string) {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${ymd}T00:00:00Z`));
}

/** "2026-12-31" → "31 Dec" (the year is on the card already). */
function dayShort(ymd: string) {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${ymd}T00:00:00Z`));
}

function usd(amount: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(amount);
}

/**
 * startPayment, but a lost or timed-out request (slow or no internet) shows a
 * message instead of the error page. Trying again is safe: the server gives
 * back the QR it may already have made for this student, never a second one.
 */
async function startPaymentSafely(prev: StartState, formData: FormData): Promise<StartState> {
  try {
    return await startPayment(prev, formData);
  } catch (error) {
    console.error("[start] request failed", error);
    return {
      status: "error",
      title: "Connection problem",
      message: "Your internet is slow or offline, so the QR could not load. Check your connection and tap the button again. You will get the same QR, not a new payment.",
    };
  }
}

export function PaymentForm(props: Props) {
  const [formKey, setFormKey] = useState(0);
  return (
    <div className="space-y-4 sm:space-y-6">
      <Inner
        key={formKey}
        {...props}
        onReset={() => {
          saveActivePayment(null); // the student tapped Done: forget the finished payment
          // Fresh, empty form for the next student, from the top of the page.
          setFormKey((k) => k + 1);
          window.scrollTo({ top: 0, behavior: "smooth" });
        }}
      />
    </div>
  );
}

function Inner({ rooms, institutions, grades, residents, monthlyFee, months, choices, closedMessage, nextOpen, testMode, onReset }: Props & { onReset: () => void }) {
  const t = useT();
  const [room, setRoom] = useState("");
  const [month, setMonth] = useState(months[0]?.value ?? "");
  const chosen = months.find((m) => m.value === month);
  const monthLabel = chosen?.label ?? "";
  const [pickedName, setPickedName] = useState("");
  const [grade, setGrade] = useState("");
  const [institution, setInstitution] = useState("");
  const [state, formAction, starting] = useActionState<StartState, FormData>(startPaymentSafely, { status: "idle" });
  // Set at once on tap (before React re-renders the button as disabled), so a double tap sends one request.
  const sending = useRef(false);
  useEffect(() => {
    if (!starting) sending.current = false;
  }, [starting, state]);
  const [, startTransition] = useTransition();
  const lastForm = useRef<FormData | null>(null);
  const [paidNow, setPaidNow] = useState<PaidResult | null>(null);
  // Grade and school filled from the resident list show as one line until "Change" is tapped.
  const [editDetails, setEditDetails] = useState(false);
  const errorBox = useRef<HTMLDivElement>(null);
  // Survives the tab being reloaded while the student is in their banking app.
  const active = useActivePayment<QrState, PaidResult>();

  useEffect(() => {
    if (state.status === "qr") saveActivePayment<QrState, PaidResult>({ kind: "qr", qr: state });
    // The pay button is at the bottom of the screen: bring the error at the top into view.
    if (state.status === "error") errorBox.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [state]);

  // A QR left from long ago (closed tab, another day) is not brought back.
  const staleQr = active?.kind === "qr" ? active.qr.expiresAt : null;
  useEffect(() => {
    if (staleQr && Date.parse(staleQr) < Date.now() - RESTORE_QR_MS) saveActivePayment(null);
  }, [staleQr]);

  function setPaid(result: PaidResult) {
    setPaidNow(result);
    saveActivePayment<QrState, PaidResult>({ kind: "paid", paid: result }); // stays until "Done"
  }

  const paid = paidNow ?? (active?.kind === "paid" ? active.paid : null);
  if (paid) return <PaidScreen paid={paid} onDone={onReset} />;

  const restoredQr = state.status === "idle" && active?.kind === "qr" ? active.qr : null;
  const qr = state.status === "qr" ? state : restoredQr;
  const errors = state.status === "error" ? (state.fields ?? {}) : {};

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current || starting) return;
    sending.current = true;
    const formData = new FormData(event.currentTarget);
    lastForm.current = formData;
    startTransition(() => formAction(formData));
  }

  /** Same details, fresh QR (after the old one expired). */
  function newQr() {
    if (sending.current || starting) return;
    if (lastForm.current) {
      sending.current = true;
      startTransition(() => formAction(lastForm.current!));
    }
    else saveActivePayment(null); // restored after a reload: back to the form to fill it again
  }

  const noRooms = rooms.length === 0;
  const noFee = monthlyFee === null;
  const notOpen = months.length === 0;
  const roomResidents = residents.filter((r) => r.room === room);
  // With a resident list, the name is picked after the room; without one, it is typed at any time.
  const waitingForRoom = !room && residents.length > 0;
  const typing = !waitingForRoom && (roomResidents.length === 0 || pickedName === OTHER);
  const picked = pickedName && pickedName !== OTHER ? roomResidents.find((r) => r.name === pickedName) : undefined;
  const detailsFilled = !!picked && !!grade && !!institution && grade === picked.grade && institution === picked.institution;
  const showDetailsLine = detailsFilled && !editDetails && !errors.grade && !errors.institution;

  function onRoom(next: string) {
    setRoom(next);
    setPickedName("");
  }

  function onName(next: string) {
    setPickedName(next);
    setEditDetails(false);
    const r = roomResidents.find((x) => x.name === next);
    if (r?.grade && grades.includes(r.grade)) setGrade(r.grade);
    if (r?.institution && institutions.includes(r.institution)) setInstitution(r.institution);
  }

  return (
    <>
      {qr && <PayStep key={qr.tranId} qr={qr} renewing={starting} onNewQr={newQr} onPaid={setPaid} testMode={testMode} />}

      {/* Kept mounted (hidden) while the QR shows, so "Create a new QR" can send the same answers again. */}
      <form onSubmit={onSubmit} noValidate className={cn("space-y-4 sm:space-y-6", qr && "hidden")}>
        {state.status === "error" && (
          <div ref={errorBox} className="scroll-mt-24">
            <Alert tone="error" title={state.title && t(state.title)}>
              {t(state.message)}
              {state.detail && <span className="mt-1 block break-all font-mono text-xs opacity-80">{state.detail}</span>}
            </Alert>
          </div>
        )}

        <Card className="space-y-2.5 sm:space-y-4">
          <StepTitle n={1}>{t("Your details")}</StepTitle>
          {noRooms && <Alert tone="warning">{t("No rooms are set up yet. Please contact the dormitory office.")}</Alert>}

          <input type="hidden" name="month" value={month} />
          {choices.length > 0 && <MonthPicker choices={choices} value={month} onChange={setMonth} fee={monthlyFee} closedMessage={closedMessage} />}
          {errors.month && <Alert tone="error">{t(errors.month)} {month && t("Please refresh the page.")}</Alert>}
          <div className={FIELD_ROW}>
            <label htmlFor="room" className={FIELD_LABEL}>{t("Room")}</label>
            <SheetSelect id="room" name="room" label={t("Room")} placeholder={t("Choose your room")} options={rooms} value={room} onChange={onRoom} error={errors.room && t(errors.room)} />
            <FieldError id="room" error={errors.room && t(errors.room)} />
          </div>
          <div className={FIELD_ROW}>
            <label htmlFor={roomResidents.length ? "student_pick" : "student_name"} className={FIELD_LABEL}>
              {t("Your name")}
            </label>
            {roomResidents.length > 0 && (
              <SheetSelect
                id="student_pick"
                name={pickedName === OTHER ? undefined : "student_name"}
                label={t("Your name")}
                placeholder={t("Choose your name")}
                options={[
                  ...roomResidents.map((r) => r.name),
                  { value: OTHER, label: t("My name is not in the list"), pinned: true },
                ]}
                value={pickedName}
                onChange={onName}
                error={errors.student_name && t(errors.student_name)}
              />
            )}
            {typing && (
              // A one-line box that wraps long names onto new lines and grows; Enter still submits.
              <textarea
                id="student_name"
                name="student_name"
                rows={1}
                required
                minLength={2}
                maxLength={120}
                autoComplete="name"
                placeholder={t("e.g. Sok Dara")}
                aria-invalid={Boolean(errors.student_name)}
                className={cn(inputClass(errors.student_name), "resize-none overflow-hidden py-2.5 leading-6 sm:py-3")}
                ref={(el) => {
                  if (el) fitHeight(el);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    e.currentTarget.form?.requestSubmit();
                  }
                }}
                onInput={(e) => {
                  const el = e.currentTarget;
                  if (/[\r\n]/.test(el.value)) el.value = el.value.replace(/\s*[\r\n]+\s*/g, " ");
                  fitHeight(el);
                }}
              />
            )}
            {waitingForRoom && (
              <p id="student_name" aria-disabled className={cn(inputClass(errors.student_name), "flex items-center bg-slate-50 text-slate-400")}>
                {t("Choose your room first to pick your name.")}
              </p>
            )}
            <FieldError id="student_name" error={errors.student_name && t(errors.student_name)} />
          </div>
          {showDetailsLine ? (
            // Filled from the resident list: one line, sent through hidden inputs.
            <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 px-4 py-3">
              <input type="hidden" name="grade" value={grade} />
              <input type="hidden" name="institution" value={institution} />
              <div className="min-w-0">
                <p className="text-xs font-medium text-slate-500">{t("Grade")} · {t("Student at")}</p>
                <p className="flex items-start gap-1.5 font-semibold text-slate-900">
                  <Check className="mt-1 size-4 shrink-0 text-emerald-600" aria-hidden />
                  <span className="break-words">{grade} · {institution}</span>
                </p>
              </div>
              <button type="button" onClick={() => setEditDetails(true)} className="shrink-0 rounded-lg px-2 py-1 text-sm font-semibold text-brand-700 dark:text-blue-400 hover:bg-brand-50">
                {t("Change")}
              </button>
            </div>
          ) : (
            <>
              <SelectField id="grade" label={t("Grade")} options={grades} placeholder={t("Choose your grade")} error={errors.grade && t(errors.grade)} value={grade} onChange={setGrade} />
              <SelectField
                id="institution"
                label={t("Student at")}
                options={institutions}
                placeholder={t("Choose your school")}
                error={errors.institution && t(errors.institution)}
                value={institution}
                onChange={setInstitution}
              />
            </>
          )}

          {/* Honeypot for bots — hidden from people and screen readers. */}
          <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden className="hidden" />
        </Card>

        {notOpen ? (
          <Alert tone="warning" title={t("Payments are closed right now")}>
            {nextOpen && (
              <span className="block">{t("Payments for {month} open on {date}.", { month: t.date(nextOpen.label), date: t.date(day(nextOpen.opens)) })}</span>
            )}
            {nextOpen?.note && <span className="mt-1 block">{nextOpen.note}</span>}
            <span className="mt-1 block font-semibold">{closedMessage}</span>
          </Alert>
        ) : noFee ? (
          <Alert tone="warning">{t("The dormitory fee is not set yet. Please contact the dormitory office.")}</Alert>
        ) : (
          // Fixed to the bottom of the screen, so the student never scrolls to find it.
          // (Hidden with the form while the QR shows.)
          // Solid background, no backdrop blur: blur is very slow on old phones' graphics chips
          // and made opening a select stutter there.
          <div className="pay-bar fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-surface pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_16px_rgb(0_0_0/0.06)]">
            {!qr && <PayBarSpace />}
            <div className="mx-auto flex max-w-2xl items-center gap-3 px-4 py-2 sm:py-3">
              <div className="min-w-0 flex-1">
                {/* Wraps instead of being cut off ("…") on narrow phones. */}
                <p className="text-xs leading-snug break-words text-slate-500">
                  {monthLabel ? t("Dormitory fee") : t("Choose the month above")}
                </p>
                <p className="text-xl font-bold leading-tight text-slate-900">{usd(monthlyFee)}</p>
              </div>
              <button
                type="submit"
                disabled={starting || noRooms}
                aria-busy={starting || undefined}
                // While creating the QR, stay solid (no see-through 60% opacity).
                className={buttonClass("primary", cn("shrink-0 px-4", starting && "disabled:cursor-wait disabled:opacity-100"))}
              >
                {/* Both labels share one grid cell, so the button keeps one size and never jumps. */}
                <span className="grid">
                  <span className={cn("col-start-1 row-start-1 inline-flex items-center justify-center gap-2", starting && "invisible")}>
                    <QrCode className="size-5" aria-hidden /> {t("Get payment QR")}
                  </span>
                  <span className={cn("col-start-1 row-start-1 inline-flex items-center justify-center gap-2", !starting && "invisible")} aria-hidden={!starting}>
                    <Spinner label={t("Creating QR")} /> {t("Creating QR…")}
                  </span>
                </span>
              </button>
            </div>
          </div>
        )}
      </form>
    </>
  );
}

type Choice = Props["choices"][number];

/**
 * This month / Next month as two selectable cards. An open month shows the fee and
 * its last day; one that is not open yet (or is over) is greyed out with the reason.
 * The teacher's message for the chosen month shows once, under the cards.
 */
function MonthPicker({
  choices,
  value,
  onChange,
  fee,
  closedMessage,
}: {
  choices: Choice[];
  value: string;
  onChange: (v: string) => void;
  fee: number | null;
  closedMessage: string;
}) {
  const t = useT();
  const chosen = choices.find((c) => c.value === value && c.state === "open");
  // A month whose payment time has ended: say so, with who to contact.
  const expired = choices.find((c) => c.state === "closed");
  return (
    <fieldset className="space-y-2">
      {/* Phones: read out only; "This month" / "Next month" on the cards say it already. */}
      <legend className="mb-2 block text-sm font-semibold text-slate-800 max-sm:sr-only">{t("Month you are paying for")}</legend>
      <div role="radiogroup" aria-label={t("Month you are paying for")} className="grid grid-cols-2 gap-3">
        {choices.map((m) => {
          const open = m.state === "open";
          const selected = open && value === m.value;
          return (
            <button
              key={m.value}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={!open}
              onClick={() => onChange(m.value)}
              className={cn(
                "flex flex-col rounded-2xl border-2 p-3 text-left transition sm:min-h-28 sm:p-4",
                "focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-600/25",
                selected && "border-brand-600 bg-brand-50 shadow-sm dark:bg-brand-600/15",
                open && !selected && "border-slate-200 bg-surface hover:border-brand-200 active:scale-[0.99]",
                !open && "cursor-not-allowed border-dashed border-slate-200 bg-slate-50",
              )}
            >
              <span className="flex items-center justify-between gap-2">
                <span className={cn("text-[11px] font-semibold uppercase tracking-wide", selected ? "text-brand-700 dark:text-blue-400" : "text-slate-500")}>
                  {t(m.when === "this" ? "This month" : "Next month")}
                </span>
                {/* Radio mark: filled check when chosen, empty ring when open, lock when not open. */}
                <span
                  aria-hidden
                  className={cn(
                    "flex size-5 shrink-0 items-center justify-center rounded-full",
                    selected ? "bg-brand-600 text-white" : open ? "border-2 border-slate-300" : "text-slate-400",
                  )}
                >
                  {selected ? <Check className="size-3.5" strokeWidth={3} /> : !open && <Lock className="size-4" />}
                </span>
              </span>
              {/* Phones: a smaller size so the month fits on one line; with big text in the phone's
                  settings it wraps onto two lines instead of running past the card's edge. */}
              <span className={cn("mt-0.5 wrap-break-word text-sm font-bold leading-tight min-[400px]:text-base sm:text-lg", open ? "text-slate-900" : "text-slate-400")}>{t.date(m.label)}</span>
              {/* Phones: no fee here, the pay bar at the bottom shows it (keeps the form on one screen). */}
              {open && fee !== null && <span className={cn("mt-1 hidden text-sm font-semibold sm:block", selected ? "text-brand-700 dark:text-blue-400" : "text-slate-600")}>{usd(fee)}</span>}

              <span className="mt-auto pt-2 sm:pt-3" />
              <span
                className={cn(
                  // max-w-full + rounded-xl: one line looks like a pill; with big text it wraps inside the card.
                  "inline-flex w-fit max-w-full items-center gap-1 rounded-xl px-2 py-0.5 text-[11px] font-medium leading-snug",
                  open ? "bg-emerald-50 text-emerald-700 dark:text-emerald-400" : m.state === "soon" ? "bg-amber-50 text-amber-800 dark:text-amber-300" : "bg-slate-100 text-slate-500",
                )}
              >
                <Clock className="hidden size-3 shrink-0 min-[360px]:block" aria-hidden />
                {open
                  ? t("Pay by {date}", { date: t.date(dayShort(m.closes)) })
                  : m.state === "soon"
                    ? t("Opens {date}", { date: t.date(dayShort(m.opens)) })
                    : t("Closed")}
              </span>
            </button>
          );
        })}
      </div>
      {expired && (
        <div className="flex gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900 dark:text-amber-200" role="status">
          <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            <span className="block">{t("Payment time for {month} has ended ({date}).", { month: t.date(expired.label), date: t.date(day(expired.closes)) })}</span>
            <span className="mt-0.5 block font-semibold">{closedMessage}</span>
          </span>
        </div>
      )}
      {chosen?.note && (
        <p className="flex gap-2 rounded-xl bg-slate-50 px-3 py-2.5 text-sm text-slate-700" aria-live="polite">
          <Info className="mt-0.5 size-4 shrink-0 text-brand-600 dark:text-blue-400" aria-hidden />
          <span className="whitespace-pre-line">{chosen.note}</span>
        </p>
      )}
    </fieldset>
  );
}

/** While mounted (the pay bar shows), the page gets room at the bottom so the bar never hides the footer or the last field. */
function PayBarSpace() {
  useEffect(() => {
    document.documentElement.classList.add("has-pay-bar");
    return () => document.documentElement.classList.remove("has-pay-bar");
  }, []);
  return null;
}

/**
 * While mounted (QR and receipt screens), the page title and intro are hidden and the
 * page starts at the top, so the whole card is on one phone screen (globals.css: compact-page).
 */
function CompactPage() {
  useEffect(() => {
    const html = document.documentElement;
    html.classList.add("compact-page");
    window.scrollTo(0, 0);
    return () => html.classList.remove("compact-page");
  }, []);
  return null;
}

/** Seconds left until `iso`, updated every second. */
function useSecondsLeft(iso: string) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return Math.max(0, Math.floor((Date.parse(iso) - now) / 1000));
}

type Watch = { state: "pending" } | { state: "expired" } | { state: "failed"; message: string; title?: string; vars?: Record<string, string> };

/**
 * The one-time QR for this payment. The page asks the server every few seconds
 * (and as soon as the student comes back from the banking app) whether PayWay
 * has the payment; once it does, the receipt shows.
 */
function PayStep({ qr, renewing, onNewQr, onPaid, testMode }: { qr: QrState; renewing: boolean; onNewQr: () => void; onPaid: (paid: PaidResult) => void; testMode?: boolean }) {
  const t = useT();
  const [watch, setWatch] = useState<Watch>({ state: "pending" });
  const secondsLeft = useSecondsLeft(qr.expiresAt);
  const onPaidRef = useRef(onPaid);
  useEffect(() => {
    onPaidRef.current = onPaid;
  });

  const done = watch.state !== "pending";

  useEffect(() => {
    if (done) return;
    let stopped = false;
    let busy = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function poll() {
      if (stopped || busy) return;
      busy = true;
      clearTimeout(timer);
      try {
        const res = await checkPayment(qr.tranId);
        if (stopped) return;
        if (res.state === "paid") {
          stopped = true;
          const { state: _state, ...paid } = res; // eslint-disable-line @typescript-eslint/no-unused-vars
          onPaidRef.current(paid);
          return;
        }
        if (res.state === "expired" || res.state === "failed") {
          stopped = true;
          setWatch(res);
          return;
        }
      } catch {
        // offline for a moment: try again on the next tick
      } finally {
        busy = false;
      }
      if (!stopped) timer = setTimeout(poll, POLL_MS);
    }

    const onVisible = () => document.visibilityState === "visible" && void poll();
    document.addEventListener("visibilitychange", onVisible);
    timer = setTimeout(poll, POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [qr.tranId, done]);

  const mm = Math.floor(secondsLeft / 60);
  const ss = String(secondsLeft % 60).padStart(2, "0");
  const lastMinute = secondsLeft < 60;
  const phone = useIsPhone();

  return (
    <Card className="space-y-3 sm:space-y-5" data-no-refresh>
      <CompactPage />
      {/* Title with the countdown beside it (one row, so the QR has more room on small phones). */}
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <StepTitle n={2}>{t("Scan to pay")}</StepTitle>
        {watch.state === "pending" && (
          <p
            role="timer"
            aria-live="off"
            className={cn(
              "inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium transition-colors sm:text-sm",
              lastMinute ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-700",
            )}
          >
            <Clock className="size-3.5 sm:size-4" aria-hidden /> {t("Expires in {time}", { time: `${mm}:${ss}` })}
          </p>
        )}
      </div>

      {/* The amount is on the KHQR card itself; the expired screen has no card, so it shows it here. */}
      <p className="truncate text-center text-sm text-slate-600">
        {qr.studentName} · {t.date(qr.monthLabel)}
        {watch.state !== "pending" && <> · <span className="font-semibold text-slate-900">{usd(qr.amount)}</span></>}
      </p>

      {watch.state === "pending" ? (
        <>
          <SaveQr url={qr.qrImageUrl} primary={!(phone && qr.deeplink)}>
            {phone && qr.deeplink && (
              <a href={qr.deeplink} className={buttonClass("primary", "w-full")}>
                <Smartphone className="size-5" aria-hidden /> {t("Pay in ABA Mobile")}
              </a>
            )}
          </SaveQr>
          <p className="flex items-center justify-center gap-2 text-center text-xs text-slate-500 sm:text-sm" role="status" aria-live="polite">
            <Spinner label={t("Waiting for payment")} className="size-4 shrink-0" />
            {t("Scan with any KHQR banking app · this page updates by itself.")}
          </p>
          {testMode && <SimulatePayment tranId={qr.tranId} onPaid={onPaid} />}
        </>
      ) : (
        <div className="space-y-3">
          <Alert tone={watch.state === "expired" ? "warning" : "error"} title={t(watch.state === "expired" ? "This QR has expired" : (watch.title ?? "Payment not completed"))}>
            {watch.state === "expired" ? t("Nothing was charged. Create a new QR to pay.") : t(watch.message, watch.vars)}
          </Alert>
          <button type="button" onClick={onNewQr} disabled={renewing} className={buttonClass("primary", "w-full")}>
            {renewing ? <Spinner label={t("Creating QR")} /> : <RotateCcw className="size-5" aria-hidden />} {t("Create a new QR")}
          </button>
        </div>
      )}
    </Card>
  );
}

/**
 * A touch-screen phone or tablet, where the "Pay in ABA Mobile" link can open
 * the app. The server render assumes a phone (most students), so phones never
 * see the button pop in; computers drop it right after loading.
 */
function useIsPhone() {
  return useSyncExternalStore(
    () => () => {},
    () => matchMedia("(pointer: coarse)").matches,
    () => true,
  );
}


/**
 * Test mode only (PAYMENT_TEST_MODE=true on a dev server): records this QR as
 * paid without PayWay, as if it was scanned and paid, so the whole flow can be
 * tried. English only, never shown to students.
 */
function SimulatePayment({ tranId, onPaid }: { tranId: string; onPaid: (paid: PaidResult) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setError(null);
    try {
      const res = await simulatePayment(tranId);
      if (res.state === "paid") {
        const { state: _state, ...paid } = res; // eslint-disable-line @typescript-eslint/no-unused-vars
        onPaid(paid);
        return;
      }
      setError(res.state === "failed" ? res.message : `Not recorded (${res.state}).`);
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  }

  return (
    <div className="space-y-2 rounded-xl border-2 border-dashed border-amber-300 bg-amber-50 p-3 text-center">
      <p className="text-xs font-semibold uppercase tracking-wide text-amber-800">Test mode · not shown to students</p>
      <button type="button" onClick={run} disabled={busy} className={buttonClass("secondary", "w-full")}>
        {busy ? <Spinner label="Recording" /> : <CheckCircle2 className="size-5 text-emerald-600" aria-hidden />} Simulate payment (as if scanned and paid)
      </button>
      {error && <p className="text-sm text-red-700">{error}</p>}
    </div>
  );
}

/** iPhone / iPad. Every iOS browser (Safari, Chrome, Firefox, Edge, in-app) is WebKit. */
function isIOS() {
  return /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
}

/** In-app browsers (Telegram, Facebook, Instagram, LINE, Android WebViews). */
function isInAppBrowser() {
  return /Telegram|FBAN|FBAV|Instagram|Line\/|; wv\)/i.test(navigator.userAgent);
}

/** Start a download of a same-origin attachment URL without leaving the page. */
function startDownload(url: string, fileName: string) {
  const href = new URL(url, location.href);
  href.searchParams.set("name", fileName);
  href.searchParams.set("download", "1"); // /receipt/… shows the image unless asked to download
  const a = document.createElement("a");
  a.href = href.pathname + href.search;
  a.download = "";
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** iPhone gets a "to Photos" label; the server render and other phones get the plain one. */
function useIosLabel(ios: string, other: string) {
  return useSyncExternalStore(
    () => () => {},
    () => (isIOS() ? ios : other),
    () => other,
  );
}

type SaveStatus = "idle" | "downloading" | "hint" | "photos" | "tapAgain";

/**
 * Save an image from a same-origin URL (/qr/download, /receipt/…) to the phone.
 *
 * - iPhone / iPad: the share menu with the image file, so "Save Image" puts it
 *   in Photos and the page stays put. Safari only opens the menu right after a
 *   tap, so the image is fetched ahead of time (`prefetch`, or on touch); if it
 *   was not ready yet, the student is asked to tap once more. Browsers without
 *   file sharing (Facebook / Instagram in-app) get "press and hold the image".
 * - Android and computers: a download of the attachment URL (no question; on
 *   Android it lands in Download, which the Gallery shows as an album).
 *   In-app browsers also get the press-and-hold tip as a backup.
 */
function useDownload(url: string, fileBase: string, { prefetch = false } = {}) {
  const [status, setStatus] = useState<SaveStatus>("idle");
  const blob = useRef<{ url: string; promise: Promise<Blob>; value?: Blob } | null>(null);

  useEffect(() => {
    if (status === "idle") return;
    const t = setTimeout(() => setStatus("idle"), status === "hint" ? 8000 : 4000);
    return () => clearTimeout(t);
  }, [status]);

  /** Fetch the image once (iPhone only) and remember it for the share menu. */
  function load() {
    if (blob.current?.url === url) return blob.current.promise;
    const entry: { url: string; promise: Promise<Blob>; value?: Blob } = {
      url,
      promise: fetch(url).then((res) => {
        if (!res.ok) throw new Error(String(res.status));
        return res.blob();
      }),
    };
    entry.promise.then(
      (b) => (entry.value = b),
      () => blob.current === entry && (blob.current = null),
    );
    blob.current = entry;
    return entry.promise;
  }

  useEffect(() => {
    if (prefetch && isIOS()) load().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load reads the latest url
  }, [url, prefetch]);

  async function shareToPhotos() {
    let image = blob.current?.url === url ? blob.current.value : undefined;
    if (!image) {
      // Not fetched yet: fetch now; Safari may then refuse the menu (no recent tap).
      try {
        image = await load();
      } catch {
        return setStatus("hint");
      }
    }
    const type = image.type.startsWith("image/") ? image.type : "image/png";
    const ext = type.includes("png") ? "png" : type.includes("webp") ? "webp" : "jpg";
    const file = new File([image], `${nextDownloadName(fileBase)}.${ext}`, { type });
    if (!navigator.canShare?.({ files: [file] })) return setStatus("hint");
    try {
      await navigator.share({ files: [file] });
      setStatus("photos");
    } catch (err) {
      const name = err instanceof DOMException ? err.name : "";
      if (name === "AbortError") setStatus("idle"); // closed the menu
      else if (name === "NotAllowedError") setStatus("tapAgain"); // image is ready now
      else setStatus("hint");
    }
  }

  /** Save the image (after a tap): share menu on iPhone, a file download elsewhere. */
  function start() {
    if (isIOS()) {
      void shareToPhotos();
      return;
    }
    startDownload(url, nextDownloadName(fileBase));
    setStatus(isInAppBrowser() ? "hint" : "downloading");
  }

  /** Warm the image on touch, so the share menu can open on this tap. */
  function warm() {
    if (isIOS()) load().catch(() => {});
  }

  return { status, start, warm };
}

/** Pulsing ring on the image while the "press and hold" tip shows. */
function highlightClass(status: SaveStatus) {
  return status === "hint" && "animate-pulse ring-4 ring-brand-500 ring-offset-2";
}

function DownloadButton({ status, onClick, onTouchStart, label, primary, className }: { status: SaveStatus; onClick: () => void; onTouchStart?: () => void; label: string; primary?: boolean; className?: string }) {
  const t = useT();
  const done = status === "downloading" || status === "photos";
  return (
    <button type="button" onClick={onClick} onTouchStart={onTouchStart} className={buttonClass(primary ? "primary" : "secondary", cn("w-full", className))}>
      {done ? (
        <>
          <CheckCircle2 className={cn("size-5", primary ? "text-white" : "text-emerald-600")} aria-hidden /> {t(status === "photos" ? "Saved" : "Downloading")}
        </>
      ) : (
        <>
          <Download className="size-5" aria-hidden /> {status === "tapAgain" ? t("Tap again to save") : label}
        </>
      )}
    </button>
  );
}

function DownloadToast({ status, what }: { status: SaveStatus; what: "QR" | "receipt" }) {
  const t = useT();
  const qr = what === "QR";
  const message =
    status === "photos"
      ? t(qr ? "QR image saved." : "Receipt image saved.")
      : status === "tapAgain"
        ? t("Ready — tap the button again, then choose “Save Image”.")
        : status === "hint"
          ? t(qr ? "Press and hold the QR image, then tap “Save image” / “Save to Photos”." : "Press and hold the receipt image, then tap “Save image” / “Save to Photos”.")
          : t(qr ? "Saving QR image to your phone…" : "Saving receipt image to your phone…");
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center px-4 transition-all duration-300",
        status !== "idle" ? "translate-y-0 opacity-100" : "translate-y-4 opacity-0",
      )}
    >
      <span className="flex max-w-sm items-center gap-2 rounded-2xl bg-gray-900 px-4 py-3 text-sm font-semibold text-white shadow-lg">
        <CheckCircle2 className="size-5 shrink-0 text-emerald-400" aria-hidden />
        {status === "idle" ? "" : message}
      </span>
    </div>
  );
}

/**
 * This payment's QR plus a "Save QR image" button (see useDownload: Photos on
 * iPhone, Download / Gallery on Android), for paying from a banking app on the
 * same phone by choosing the image from the gallery. `children` (the timer and
 * the app link) go between the QR and the button; `primary` makes the button
 * the main one when there is no app link.
 */
function SaveQr({ url, primary, children }: { url: string; primary?: boolean; children?: ReactNode }) {
  const { status, start, warm } = useDownload(url, "dormpay-qr", { prefetch: true });
  const t = useT();
  const label = useIosLabel(t("Save QR to Photos"), t("Save QR image"));
  return (
    <>
      <ScanFrame url={url} className={highlightClass(status)} />
      {children}
      <DownloadButton status={status} onClick={() => start()} onTouchStart={warm} label={label} primary={primary} />
      <DownloadToast status={status} what="QR" />
    </>
  );
}

/**
 * Width of the KHQR card on screen (3:4): 16rem (256px), smaller on short phone
 * screens so the whole QR step fits without scrolling. Sizes are in globals.css (.qr-fit).
 */
const QR_WIDTH = "qr-fit";

/**
 * The KHQR card drawn by /qr/[tranId], shown at QR_WIDTH.
 */
function ScanFrame({ url, className }: { url: string; className?: string | false }) {
  const t = useT();
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const img = useRef<HTMLImageElement>(null);
  // A cached image can finish loading before React attaches onLoad.
  useEffect(() => {
    const i = img.current;
    if (i?.complete) setState(i.naturalWidth > 0 ? "ready" : "error");
  }, []);

  return (
    <div className={cn("mx-auto w-full rounded-2xl transition-shadow", QR_WIDTH, className)}>
      {state === "loading" && (
        <div className="flex aspect-[3/4] w-full items-center justify-center rounded-2xl bg-slate-100">
          <Spinner label={t("Loading QR")} className="size-6 text-slate-400" />
        </div>
      )}
      {state === "error" && (
        <div className="flex aspect-[3/4] w-full flex-col items-center justify-center gap-2 rounded-2xl bg-slate-100 p-4 text-center text-sm text-slate-600">
          <QrCode className="size-8 text-slate-400" aria-hidden />
          {t("Could not load the QR. Use “Create a new QR” after it expires, or refresh the page.")}
        </div>
      )}
      {/* eslint-disable-next-line @next/next/no-img-element -- one-time KHQR generated by ABA PayWay */}
      <img
        ref={img}
        src={url}
        alt={t("ABA KHQR code for this payment")}
        onLoad={() => setState("ready")}
        onError={() => setState("error")}
        className={cn(
          "block aspect-[3/4] h-auto w-full rounded-2xl object-contain shadow-md ring-1 ring-slate-200 [-webkit-touch-callout:default]",
          state !== "ready" && "hidden",
        )}
      />
    </div>
  );
}

/**
 * Buttons of the success screen: "Save receipt" (left) and "Done" (right).
 * Nothing downloads on its own: the student taps "Save receipt"
 * (on iPhone the image is fetched ahead, so the share menu opens on that tap).
 * Where saving is blocked (in-app browsers), the receipt image is shown so it
 * can be pressed and held instead.
 */
function ReceiptActions({ receipt, onDone }: { receipt: { reference: string; receiptUrl: string }; onDone: () => void }) {
  const { status, start, warm } = useDownload(receipt.receiptUrl, `dormpay-receipt-${receipt.reference}`, { prefetch: true });
  const t = useT();
  const label = t("Save receipt");
  const [showImage, setShowImage] = useState(false);
  if (status === "hint" && !showImage) setShowImage(true); // stays once needed

  return (
    <>
      {showImage && (
        // eslint-disable-next-line @next/next/no-img-element -- generated receipt PNG
        <img
          src={receipt.receiptUrl}
          alt={t("Your payment receipt")}
          className={cn("mx-auto w-full max-w-60 rounded-xl border border-slate-200 transition-shadow [-webkit-touch-callout:default]", highlightClass(status))}
        />
      )}
      {/* Two half-width buttons: less side padding on phones, so "Save receipt" stays on one line. */}
      <div className="grid grid-cols-2 gap-2">
        <DownloadButton status={status} onClick={() => start()} onTouchStart={warm} label={label} primary className="max-sm:gap-1.5 max-sm:px-2" />
        <button type="button" onClick={onDone} className={buttonClass("secondary", "w-full max-sm:gap-1.5 max-sm:px-2")}>
          <CheckCircle2 className="size-5" aria-hidden /> {t("Done")}
        </button>
      </div>
      <DownloadToast status={status} what="receipt" />
    </>
  );
}

function paidTime(iso: string) {
  return new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Phnom_Penh" }).format(new Date(iso));
}

/**
 * Success screen, styled like a paper receipt: tick and "Paid" first (quick and
 * reassuring), the amount, then the details a student may need as proof, with
 * a copy button on the reference so it can be pasted to the office.
 */
function PaidScreen({ paid, onDone }: { paid: PaidResult; onDone: () => void }) {
  const t = useT();
  const amount = paid.currency.toUpperCase() === "USD" ? usd(paid.amount) : `${paid.amount.toLocaleString()} ${paid.currency}`;
  const rows: [string, ReactNode][] = [
    [t("Room"), paid.room],
    [t("Month"), t.date(paid.monthLabel)],
    [t("Date"), t.date(paidTime(paid.paidAt))],
    [t("Reference"), <CopyReference key="ref" reference={paid.reference} />],
  ];
  return (
    // Phones: tighter, so the whole receipt fits on one screen (the header already shows the logo).
    <Card className="relative space-y-3 overflow-hidden text-center sm:space-y-5" data-no-refresh>
      <CompactPage />
      <div className="pointer-events-none absolute inset-x-0 top-0 h-40 bg-linear-to-b from-emerald-50 to-transparent" aria-hidden />

      <div className="relative space-y-2 sm:space-y-4">
        <Image src="/logo.png" alt="" unoptimized width={64} height={64} className="mx-auto hidden size-16 rounded-full bg-white shadow-sm ring-1 ring-slate-200 sm:block" />
        <div className="relative mx-auto size-14 sm:size-20">
          <span className="absolute inset-0 animate-ring rounded-full bg-emerald-400/40" aria-hidden />
          <span className="relative flex size-14 animate-pop items-center justify-center rounded-full bg-emerald-500 shadow-lg shadow-emerald-500/30 sm:size-20">
            <Check className="size-7 text-white sm:size-10" strokeWidth={3} aria-hidden />
          </span>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 sm:flex-col sm:gap-y-2">
          <h2 className="text-lg font-bold sm:text-xl">{t("Payment successful")}</h2>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-800">
            <span className="size-1.5 rounded-full bg-emerald-500" aria-hidden /> {t("Paid")}
          </span>
        </div>
      </div>

      <div className="relative">
        <p className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">{amount}</p>
        <p className="mt-0.5 text-sm text-slate-500 sm:mt-1">{t("Dormitory fee")}</p>
      </div>

      {/* Torn-receipt edge */}
      <div className="relative -mx-5 flex items-center sm:-mx-6" aria-hidden>
        <span className="-ml-3 size-6 rounded-full border border-slate-200 bg-slate-50" />
        <span className="flex-1 border-t-2 border-dashed border-slate-200" />
        <span className="-mr-3 size-6 rounded-full border border-slate-200 bg-slate-50" />
      </div>

      <dl className="divide-y divide-slate-100 text-left text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="flex items-center justify-between gap-4 py-1.5 sm:py-2.5">
            <dt className="text-slate-500">{label}</dt>
            <dd className="min-w-0 truncate text-right font-medium text-slate-900">{value}</dd>
          </div>
        ))}
      </dl>

      <div className="space-y-2">
        <ReceiptActions receipt={paid} onDone={onDone} />
      </div>
    </Card>
  );
}

/** Reference number with a button that copies it (to paste in a chat with the office). */
function CopyReference({ reference }: { reference: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(id);
  }, [copied]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(reference);
      setCopied(true);
    } catch {
      return; // clipboard blocked: the reference is still on screen to read
    }
  }

  return (
    <span className="inline-flex items-center gap-1">
      <span className="font-mono font-bold tracking-wider">{reference}</span>
      <button
        type="button"
        onClick={copy}
        className="-my-1 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
        aria-label={t(copied ? "Copied" : "Copy reference")}
        title={t(copied ? "Copied" : "Copy reference")}
      >
        {copied ? <Check className="size-4 text-emerald-600" aria-hidden /> : <Copy className="size-4" aria-hidden />}
      </button>
      <span role="status" className="sr-only">{copied ? t("Copied") : ""}</span>
    </span>
  );
}

/** Makes a textarea exactly as tall as its text. */
function fitHeight(el: HTMLTextAreaElement) {
  el.style.height = "auto";
  el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
}

function inputClass(error?: string) {
  return cn(
    "block min-h-11 w-full rounded-xl border bg-surface px-3 text-base sm:min-h-12 sm:px-4 outline-none transition placeholder:text-slate-400 focus:ring-4",
    error ? "border-red-400 focus:ring-red-100" : "border-slate-300 focus:border-brand-500 focus:ring-brand-100",
  );
}

/**
 * One form field (label + box + error). Phones: label on the left, box on the right, in one
 * row, so the whole form fits on one screen above the pay bar. Wider screens: label above.
 */
const FIELD_ROW =
  "max-sm:grid max-sm:grid-cols-[5.5rem_minmax(0,1fr)] max-sm:items-center max-sm:gap-x-3 max-sm:gap-y-1 sm:space-y-1.5";
const FIELD_LABEL = "block text-sm font-semibold leading-tight text-slate-800 sm:leading-5";

function StepTitle({ n, children }: { n: number; children: ReactNode }) {
  return (
    <h2 className="flex items-center gap-2 text-lg font-bold">
      <span className="flex size-7 items-center justify-center rounded-full bg-brand-600 text-sm text-white">{n}</span>
      {children}
    </h2>
  );
}

function FieldError({ id, error }: { id: string; error?: string | null }) {
  if (!error) return null;
  return (
    <p id={`${id}-error`} className="text-sm font-medium text-red-700 max-sm:col-start-2 dark:text-red-400">
      {error}
    </p>
  );
}

function SelectField({
  id,
  label,
  options,
  placeholder,
  error,
  value,
  onChange,
}: {
  id: string;
  label: string;
  options: string[];
  placeholder: string;
  error?: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className={FIELD_ROW}>
      <label htmlFor={id} className={FIELD_LABEL}>{label}</label>
      <SheetSelect id={id} name={id} label={label} placeholder={placeholder} options={options} value={value} onChange={onChange} error={error} />
      <FieldError id={id} error={error} />
    </div>
  );
}
