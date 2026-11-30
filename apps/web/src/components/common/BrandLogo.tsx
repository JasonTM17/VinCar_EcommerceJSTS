import Link from "next/link";

interface BrandLogoProps {
  className?: string;
  size?: "sm" | "md" | "lg";
  showTagline?: boolean;
}

export function BrandLogo({ className = "", size = "md", showTagline = true }: BrandLogoProps) {
  const badgeSizes = {
    sm: "w-8 h-8",
    md: "w-10 h-10",
    lg: "w-12 h-12",
  };

  const textSizes = {
    sm: "text-lg",
    md: "text-xl sm:text-2xl",
    lg: "text-2xl sm:text-3xl",
  };

  return (
    <Link href="/" className={`flex items-center gap-3 group ${className}`}>
      <div
        className={`${badgeSizes[size]} rounded-lg bg-[#0B0B0C] p-0.5 shadow-md flex items-center justify-center shrink-0 border border-black/15`}
      >
        <img
          src="/assets/cars/ev-brand-mark.webp"
          alt="Lạc Việt EV"
          className="w-full h-full object-contain transition-transform group-hover:scale-105 duration-200"
        />
      </div>

      <div className="flex flex-col">
        <span className={`${textSizes[size]} font-display font-bold tracking-wider text-[#0B0B0C] leading-none`}>
          LẠC VIỆT EV
        </span>
        {showTagline && (
          <span className="text-[9px] uppercase tracking-[0.22em] text-slate-500 font-semibold mt-0.5">
            Pure Vietnamese Electric
          </span>
        )}
      </div>
    </Link>
  );
}
