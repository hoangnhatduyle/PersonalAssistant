import Image from "next/image";
import { ASSISTANT_AVATAR_URL } from "@/lib/brand";

type PortraitSize = "xs" | "sm" | "md" | "lg";

const SIZE: Record<PortraitSize, { box: string; pixels: number }> = {
  xs: { box: "h-5 w-5", pixels: 20 },
  sm: { box: "h-10 w-10", pixels: 40 },
  md: { box: "h-16 w-16", pixels: 64 },
  lg: { box: "h-24 w-24 sm:h-28 sm:w-28", pixels: 112 },
};

type Props = {
  size?: PortraitSize;
  /** The rings turn and pulse while he is busy with something the user asked for. */
  working?: boolean;
  className?: string;
};

/** Arthur's face inside the icon's rings. Decorative: the text beside it says who is speaking. */
export function ArthurPortrait({ size = "sm", working = false, className = "" }: Props) {
  const { box, pixels } = SIZE[size];
  return (
    <span aria-hidden="true" data-size={size} data-working={working} className={`arthur-portrait ${box} ${className}`}>
      <Image src={ASSISTANT_AVATAR_URL} alt="" width={pixels} height={pixels} className="h-full w-full rounded-full object-cover" />
    </span>
  );
}
