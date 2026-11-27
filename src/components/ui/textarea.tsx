import * as React from "react";

import { cn } from "@/lib/utils";

export type TextareaProps = React.TextareaHTMLAttributes<HTMLTextAreaElement>;

const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(({ className, ...props }, ref) => {
  return (
    <textarea
      className={cn(
        "flex min-h-[88px] w-full rounded-xl border border-[#DCE0D5] bg-white px-3.5 py-2.5 text-sm text-[#141714] transition-all placeholder:text-[#8A9287] hover:border-[#D2D6C8] focus-visible:outline-none focus-visible:border-[#82BD2F] focus-visible:ring-4 focus-visible:ring-[#82BD2F]/15 disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      ref={ref}
      {...props}
    />
  );
});
Textarea.displayName = "Textarea";

export { Textarea };
