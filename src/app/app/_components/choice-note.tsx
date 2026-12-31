import type { Company } from "@/lib/types";
import { FormNote } from "./form-note";

/** Put this below the vendor field of a submission. Choosing a vendor marked "Do not use" warns, and never blocks. */
export function DoNotUseNote({ field, saved, companies }: { field: string; saved?: string | null; companies: (Pick<Company, "id"> & Partial<Pick<Company, "relationship">>)[] }) {
  const notes = Object.fromEntries(companies.filter((c) => c.relationship === "avoid").map((c) => [c.id, "You marked this vendor as do not use."]));
  return <FormNote field={field} saved={saved ?? ""} notes={notes} />;
}
