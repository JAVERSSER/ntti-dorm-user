// Placeholder shown while the payment form loads. Same sizes and colours as page.tsx and
// payment-form.tsx (header, "Your details" card with the month tiles, the fixed pay bar),
// so nothing jumps or changes colour when the real form arrives.
// Only the grey / blue bars pulse (see .skeleton in globals.css); cards and boxes stay solid.
function Bone({ className = "" }: { className?: string }) {
  return <div className={`rounded bg-slate-200/80 ${className}`} />;
}

/** text-sm font-semibold label (20px line), like the real <label>s and the month legend. */
function Label({ width }: { width: string }) {
  return <div className="flex h-5 items-center"><Bone className={`h-3.5 ${width}`} /></div>;
}

/** Label + 50px select box with the real input colours (white / dark card, slate-300 border). */
function FieldBones({ label, control = "h-[50px]" }: { label: string; control?: string }) {
  return (
    <div className="space-y-1.5">
      <Label width={label} />
      <div className={`${control} w-full rounded-xl border border-slate-300 bg-surface`} />
    </div>
  );
}

/** Same as a MonthPicker tile: "This month" + mark, month name, fee, then the date badge. */
function MonthTile({ selected }: { selected?: boolean }) {
  return (
    <div
      className={`flex min-h-28 flex-col rounded-2xl border-2 p-3 sm:p-4 ${
        selected ? "border-brand-600/40 bg-brand-50" : "border-slate-200 bg-surface"
      }`}
    >
      <div className="flex h-5 items-center justify-between gap-2">
        <Bone className="h-2.5 w-16" />
        <div className={`size-5 rounded-full ${selected ? "bg-brand-600/30" : "border-2 border-slate-200"}`} />
      </div>
      <div className="mt-0.5 flex h-5 items-center sm:h-[22.5px]"><Bone className="h-4 w-28 max-w-full" /></div>
      <div className="mt-1 flex h-5 items-center"><Bone className="h-3.5 w-12" /></div>
      <div className="mt-auto pt-3" />
      <div className="h-[20.5px] w-24 max-w-full rounded-full bg-slate-100" />
    </div>
  );
}

export default function Loading() {
  return (
    <div className="skeleton space-y-6" aria-busy="true" aria-label="Loading">
      <header>
        <div className="flex h-8 items-center sm:h-9"><Bone className="h-7 w-56 max-w-full rounded-md sm:h-8" /></div>
        {/* text-sm (20px lines) on phones, two lines; text-base (24px) on wide screens, one line. */}
        <div className="mt-1.5">
          <div className="flex h-5 items-center sm:h-6"><Bone className="h-3.5 w-full bg-slate-200/60 sm:h-4" /></div>
          <div className="flex h-5 items-center sm:hidden"><Bone className="h-3.5 w-2/3 bg-slate-200/60" /></div>
        </div>
      </header>

      {/* pb +16px: the real card ends with a hidden field, so its last box keeps its 16px gap. */}
      <div className="space-y-4 rounded-2xl border border-slate-200 bg-surface p-4 pb-8 shadow-sm sm:p-6 sm:pb-10">
        <div className="flex h-7 items-center gap-2">
          <div className="size-7 rounded-full bg-brand-600/30" />
          <Bone className="h-5 w-32" />
        </div>
        <div>
          <div className="mb-2"><Label width="w-44" /></div>
          <div className="grid grid-cols-2 gap-3">
            <MonthTile selected />
            <MonthTile />
          </div>
        </div>
        <FieldBones label="w-12" />
        {/* "Choose your room first…" box: two lines (50px) on phones, one line on wide screens. */}
        <FieldBones label="w-28" control="h-[50px] sm:h-12" />
        <FieldBones label="w-14" />
        <FieldBones label="w-20" />
      </div>

      {/* Same as the fixed pay bar: fee line + amount on the left, the QR button on the right. */}
      <div className="skeleton-pay-bar pay-bar fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-surface/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_16px_rgb(0_0_0/0.06)] backdrop-blur">
        <div className="mx-auto flex max-w-2xl items-center gap-3 px-4 py-3">
          <div className="min-w-0 flex-1">
            <div className="flex h-4 items-center"><Bone className="h-3 w-40 max-w-full bg-slate-100" /></div>
            <div className="flex h-[25px] items-center"><Bone className="h-5 w-16" /></div>
          </div>
          <div className="h-12 w-44 shrink-0 rounded-xl bg-brand-600/30" />
        </div>
      </div>
    </div>
  );
}
