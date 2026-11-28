// Grey placeholder shown while the payment form loads. Same sizes as page.tsx and
// payment-form.tsx (header, "Your details" card, "Pay with KHQR" card), so nothing jumps.
function Bone({ className = "" }: { className?: string }) {
  return <div className={`rounded bg-slate-200/80 ${className}`} />;
}

function StepTitle() {
  return (
    <div className="flex h-7 items-center gap-2">
      <div className="size-7 rounded-full bg-brand-600/30" />
      <Bone className="h-5 w-32" />
    </div>
  );
}

/** Label + 48px select, like SelectField (the name box is a 50px textarea). */
function FieldBones({ label = "w-20", control = "h-12" }: { label?: string; control?: string }) {
  return (
    <div className="space-y-1.5">
      <div className="flex h-5 items-center"><Bone className={`h-3.5 ${label}`} /></div>
      <div className={`${control} w-full rounded-xl border border-slate-200 bg-slate-50`} />
    </div>
  );
}

const card = "space-y-4 rounded-2xl border border-slate-200 bg-surface p-5 shadow-sm sm:p-6";

export default function Loading() {
  return (
    <div className="animate-pulse space-y-6" aria-busy="true" aria-label="Loading">
      <header>
        <div className="flex h-8 items-center sm:h-9"><Bone className="h-7 w-64 max-w-full rounded-md sm:h-8" /></div>
        {/* One 24px line on wide screens, two on phones. */}
        <div className="mt-1.5">
          <div className="flex h-6 items-center"><Bone className="h-4 w-full bg-slate-200/60" /></div>
          <div className="flex h-6 items-center sm:hidden"><Bone className="h-4 w-2/3 bg-slate-200/60" /></div>
        </div>
      </header>

      {/* The real card ends with a hidden field, which leaves 16px more space at the bottom. */}
      <div className={`${card} pb-9 sm:pb-10`}>
        <StepTitle />
        <FieldBones label="w-12" />
        <div className="space-y-1.5">
          <FieldBones label="w-28" control="h-[50px]" />
          <div className="flex h-5 items-center"><Bone className="h-3.5 w-64 max-w-full bg-slate-100" /></div>
        </div>
        <FieldBones label="w-14" />
        <FieldBones label="w-20" />
      </div>

      <div className={card}>
        <StepTitle />
        <div className="flex h-14 items-center justify-between rounded-xl bg-slate-50 px-4">
          <Bone className="h-3.5 w-40 bg-slate-200/70" />
          <Bone className="h-7 w-20" />
        </div>
        {/* 20px lines: two on wide screens, three on phones. */}
        <div>
          <div className="flex h-5 items-center"><Bone className="h-3.5 w-full bg-slate-100" /></div>
          <div className="flex h-5 items-center"><Bone className="h-3.5 w-full bg-slate-100 sm:w-3/4" /></div>
          <div className="flex h-5 items-center sm:hidden"><Bone className="h-3.5 w-1/2 bg-slate-100" /></div>
        </div>
        <div className="h-12 w-full rounded-xl bg-brand-600/30" />
      </div>
    </div>
  );
}
