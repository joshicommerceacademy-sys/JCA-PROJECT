import jcaBadge from "@/assets/jca-badge.png"

// The exam header band (logo + exam name on the brand colour) shown at the top of EVERY student page,
// exactly as on the main exam page. 30% larger than before: text 20px -> 26px, logo 50px -> 65px.
export function ExamBrand({ name, logoUrl }: { name: string; logoUrl?: string | null }) {
  return (
    <div className="flex w-full items-center justify-center gap-4 bg-primary px-4 py-2.5 text-center text-[26px] leading-tight font-bold text-primary-foreground shadow-sm sm:px-6">
      <img
        src={logoUrl || jcaBadge}
        alt="Exam logo"
        onError={(event) => { event.currentTarget.onerror = null; event.currentTarget.src = jcaBadge }}
        className="size-[65px] shrink-0 rounded-md bg-white/90 object-contain p-1"
      />
      <span className="tracking-wide">{name}</span>
    </div>
  )
}
