import type { ComponentProps } from "react";
import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";

// Adapted from the shadcn/ui button for native buttons and local styles.
export function Button({ className, ...props }: ComponentProps<"button">) {
  return <button data-slot="button" className={twMerge(clsx(
    "inline-flex items-center gap-2 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50",
    className
  ))} {...props} />;
}
