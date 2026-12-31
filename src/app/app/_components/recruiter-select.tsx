"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Select } from "@/components/ui";
import type { Contact } from "@/lib/types";
import { ContactOptions } from "./options";

type ContactRef = Pick<Contact, "id" | "full_name" | "company_id" | "archived_at">;

/** Archived ones are left out, except the saved one. The recruiters of the vendor chosen in the same form come first. Changing the vendor never changes the chosen recruiter. */
export function RecruiterSelect({ id, saved, vendor: savedVendor, vendors, contacts }: { id: string; saved: string; vendor: string; vendors: { id: string; name: string }[]; contacts: ContactRef[] }) {
  const ref = useRef<HTMLSelectElement>(null);
  const chosen = useRef(saved);
  const [vendor, setVendor] = useState(savedVendor);

  useEffect(() => {
    const select = ref.current;
    const form = select?.form;
    const field = form?.elements.namedItem("vendor_id");
    if (!select || !form || !(field instanceof HTMLSelectElement)) return;
    const regroup = (to: string) => {
      chosen.current = select.value;
      setVendor(to);
    };
    const change = (e: Event) => {
      if (e.target instanceof HTMLSelectElement && e.target.name === "vendor_id") regroup(e.target.value);
    };
    const reset = () => {
      regroup(savedVendor);
      chosen.current = saved;
    };
    regroup(field.value); // chosen before the scripts started
    form.addEventListener("change", change);
    form.addEventListener("reset", reset);
    return () => {
      form.removeEventListener("change", change);
      form.removeEventListener("reset", reset);
    };
  }, [saved, savedVendor]);
  // An option that moves to another group is a new one for the browser, which then forgets that it was chosen.
  useLayoutEffect(() => {
    if (ref.current) ref.current.value = chosen.current;
  }, [vendor]);

  const at = vendor ? contacts.filter((c) => c.company_id === vendor && (!c.archived_at || c.id === saved)) : [];
  return (
    <Select ref={ref} id={id} name="recruiter_id" defaultValue={saved}>
      <option value="">None</option>
      {at.length ? (
        <>
          <optgroup label={`At ${vendors.find((v) => v.id === vendor)?.name ?? "this vendor"}`}>
            <ContactOptions contacts={at} current={saved} />
          </optgroup>
          <optgroup label="Other contacts">
            <ContactOptions contacts={contacts.filter((c) => c.company_id !== vendor)} current={saved} />
          </optgroup>
        </>
      ) : (
        <ContactOptions contacts={contacts} current={saved} />
      )}
    </Select>
  );
}
