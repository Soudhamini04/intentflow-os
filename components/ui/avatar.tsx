import { cn } from "@/lib/cn";

type AvatarProps = {
  initials: string;
  name: string;
  size?: "sm" | "md" | "lg";
  className?: string;
};

export function Avatar({ initials, name, size = "md", className }: AvatarProps) {
  const sizeClasses = {
    sm: "size-5 text-[10px]",
    md: "size-6 text-[11px]",
    lg: "size-8 text-[12px]",
  };

  return (
    <div
      title={name}
      aria-label={name}
      className={cn(
        "grid shrink-0 place-items-center rounded-[4px] border border-line bg-surface-elevated font-mono font-medium text-ink select-none",
        sizeClasses[size],
        className,
      )}
    >
      {initials}
    </div>
  );
}
