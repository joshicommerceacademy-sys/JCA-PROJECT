import jcaBadge from "@/assets/jca-badge.png"

// The exam header band (logo + exam name on the brand colour) shown at the top of EVERY student page,
// exactly as on the main exam page. 30% larger than before: text 20px -> 26px, logo 50px -> 65px.
export function ExamBrand({ name, logoUrl }: { name: string; logoUrl?: string | null }) {
  return (
    <div className="flex w-full items-center justify-center gap-3 bg-primary px-4 py-2 text-center text-lg leading-tight font-bold text-primary-foreground shadow-sm sm:gap-[17.6px] sm:px-6 sm:py-[11px] sm:text-[28.6px] [@media(max-height:500px)]:gap-2 [@media(max-height:500px)]:py-1 [@media(max-height:500px)]:text-base">
      <img
        src={logoUrl || jcaBadge}
        alt="Exam logo"
        onError={(event) => { event.currentTarget.onerror = null; event.currentTarget.src = jcaBadge }}
        className="size-11 shrink-0 rounded-md bg-white/90 object-contain p-1 sm:size-[71.5px] [@media(max-height:500px)]:size-8"
      />
      <span className="tracking-wide">{name}</span>
    </div>
  )
}
