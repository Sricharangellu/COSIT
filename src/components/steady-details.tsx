"use client";

import { useState, type ComponentProps } from "react";
import { Details } from "@/components/ui";

/** Details that `open` opens only when the page loads: a save inside must not close it, because its message would be hidden. */
export function SteadyDetails({ open, ...props }: ComponentProps<typeof Details>) {
  const [first] = useState(open);
  return <Details open={first} {...props} />;
}
