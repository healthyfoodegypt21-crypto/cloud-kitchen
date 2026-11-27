import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 tabular-nums",
  {
    variants: {
      variant: {
        default: "border-[#CBE59E] bg-[#EDF7DC] text-[#3F6610] hover:bg-[#E2F2C8]",
        secondary: "border-[#E5E7DF] bg-[#FAFAF7] text-[#5C635A] hover:bg-[#EAECE4]",
        destructive: "border-[#F5C2BE] bg-[#FDF0EF] text-[#B42318] hover:bg-[#FBE2E0]",
        warning: "border-[#F5D08A] bg-[#FEF7E6] text-[#9A5B04]",
        info: "border-[#C7DBFE] bg-[#EEF4FF] text-[#1D4ED8]",
        success: "border-[#CBE59E] bg-[#EDF7DC] text-[#3B630E]",
        outline: "border-[#DCE0D5] text-[#141714] bg-white",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

export interface BadgeProps extends React.HTMLAttributes<HTMLDivElement>, VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <div className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
