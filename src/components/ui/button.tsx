import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full text-[14px] font-semibold ring-offset-background transition-all duration-200 ease-out active:scale-[0.98] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#82BD2F]/20 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 cursor-pointer",
  {
    variants: {
      variant: {
        default:
          "bg-[#82BD2F] text-white font-bold shadow-[0_6px_18px_rgba(130,189,47,0.28)] hover:bg-[#6FA524] active:bg-[#5E8E1D]",
        dark:
          "bg-[#141714] text-white font-semibold hover:bg-[#262C26]",
        destructive:
          "bg-[#FDF0EF] text-[#B42318] border border-[#F5C2BE] hover:bg-[#B42318] hover:text-white hover:border-[#B42318]",
        outline:
          "border border-[#DCE0D5] bg-white text-[#141714] hover:bg-[#F5F6F1] hover:border-[#82BD2F] hover:text-[#141714]",
        secondary:
          "bg-[#141714] text-white font-semibold hover:bg-[#262C26]",
        ghost:
          "text-[#5C635A] hover:bg-[#EAECE4]/70 hover:text-[#141714] active:scale-100",
        link:
          "text-[#6FA524] underline-offset-4 hover:underline active:scale-100",
      },
      size: {
        default: "h-[42px] px-[22px] py-2",
        sm: "h-9 rounded-full px-4 text-xs",
        lg: "h-12 rounded-full px-7 text-base",
        icon: "h-10 w-10 rounded-full p-0",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />;
  },
);
Button.displayName = "Button";

export { Button, buttonVariants };
