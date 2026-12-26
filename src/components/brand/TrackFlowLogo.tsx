interface TrackFlowLogoProps {
  size?: number;
  className?: string;
}

/** The "Flowing T". Its corners are part of the drawing, so don't round it. */
export function TrackFlowLogo({ size = 36, className }: TrackFlowLogoProps) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/icons/logo.svg"
      alt="" // always next to the name, so reading it twice would be noise
      width={size}
      height={size}
      style={{ width: size, height: size, display: "block" }}
      className={className}
    />
  );
}
