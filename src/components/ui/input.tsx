import * as React from "react";

import { cn } from "@/lib/utils";

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, type, ...props }, ref) => {
    return (
      <input
        type={type}
        className={cn(
          "flex h-11 w-full rounded-xl border border-[#DCE0D5] bg-white px-3.5 py-2 text-base text-[#141714] transition-all file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-[#141714] placeholder:text-[#8A9287] hover:border-[#D2D6C8] focus-visible:outline-none focus-visible:border-[#82BD2F] focus-visible:ring-4 focus-visible:ring-[#82BD2F]/15 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
          className,
        )}
        ref={ref}
        {...props}
      />
    );
  },
);
Input.displayName = "Input";

export { Input };
