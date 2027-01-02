import "server-only";
import type { requireUser } from "@/lib/auth";
import { logError } from "@/lib/log";
import { NEW_VENDOR, newVendorSchema, parseForm, type FormState } from "@/lib/validation";
import { dbFailure, refresh } from "./action-helpers";
import { lookAlikes } from "./look-alikes";

// A vendor that is typed in the form of a submission. Never add "use server" here, see action-helpers.ts.

type Supabase = Awaited<ReturnType<typeof requireUser>>["supabase"];
/** `save`: what is left to do before the submission. `answer`: what the person said about the name. */
type Vendor = { id: string; name: string; save: "add" | "bring back" | null; answer?: string };

/** An answer counts for the name it was given for: another name is another question. */
const answerFor = (id: string, name: string) => `use:${id}:${name}`;
const addNew = (name: string) => `add::${name}`;

/**
 * The vendor whose name was typed, or a question about it. One with the same name is used, so that a second try adds nothing twice. Nothing is
 * saved here. Ids in the answer count only when the person's own records have them now.
 */
export async function newVendor(supabase: Supabase, formData: FormData): Promise<{ vendor?: Vendor; refused?: undefined } | { vendor?: undefined; refused: FormState }> {
  if (formData.get("vendor_id") !== NEW_VENDOR) return {};
  const parsed = parseForm(newVendorSchema, formData);
  if (parsed.error) return { refused: parsed.error };
  const name = parsed.data.new_vendor;
  const answer = String(formData.get("$vendorAnswer") ?? "");

  const found = await supabase
    .from("companies")
    .select("id, name, relationship, archived_at")
    .eq("kind", "vendor")
    .ilike("name", name.replace(/[\\%_]/g, "\\$&"));
  if (found.error) return { refused: { error: `We couldn't check your vendors. Nothing was saved. Try again. Reference: ${logError("personal records", found.error)}` } };
  // A "*" in a name stands for anything here.
  const same = (found.data as { id: string; name: string; relationship: string | null; archived_at: string | null }[]).find((c) => c.name.toLowerCase() === name.toLowerCase());
  if (same) {
    const avoid = same.relationship === "avoid";
    const vendor: Vendor = { id: same.id, name: same.name, save: same.archived_at ? "bring back" : null };
    if (!same.archived_at && !avoid) return { vendor };
    if (answer === answerFor(same.id, name)) return { vendor: { ...vendor, answer } };
    const text = [`You have this vendor already${same.archived_at ? ", and it is archived" : ""}.`, avoid ? "You marked it as do not use." : null].filter(Boolean).join(" ");
    return ask(text, [{ href: `/app/companies/${same.id}`, label: same.name, about: "the same name", use: { label: `${same.archived_at ? "Bring back and use" : "Use"} ${same.name}`, value: answerFor(same.id, name) } }]);
  }

  const alike = await lookAlikes(supabase, { name, kind: "vendor", website: null });
  if (alike.refused) return { refused: alike.refused };
  const chosen = alike.rows.find((r) => r.kind === "vendor" && answer === answerFor(r.id, name));
  if (chosen) return { vendor: { id: chosen.id, name: chosen.name, save: chosen.archived ? "bring back" : null, answer } };
  if (!alike.rows.length || answer === addNew(name)) return { vendor: { id: crypto.randomUUID(), name, save: "add", ...(alike.rows.length ? { answer } : {}) } };
  return ask(
    "You may have this vendor already.",
    alike.rows.map((r, i) => ({
      href: `/app/companies/${r.id}`,
      label: r.name,
      about: [...alike.similar[i]!.reasons, ...alike.similar[i]!.lines, r.archived ? "archived" : null].filter(Boolean).join(" · "),
      // Only a vendor can send somebody.
      ...(r.kind === "vendor" ? { use: { label: `${r.archived ? "Bring back and use" : "Use"} ${r.name}`, value: answerFor(r.id, name) } } : {}),
    })),
    addNew(name),
  );
}

function ask(text: string, found: NonNullable<FormState["vendorQuestion"]>["found"], add?: string): { refused: FormState } {
  const error = `${text} Nothing was saved yet.`;
  return { refused: { error, fieldErrors: { vendorQuestion: error }, vendorQuestion: { text: error, found, ...(add ? { add } : {}) } } };
}

/** Adds the vendor or brings it back. Call it when nothing is left to ask. An error: nothing was saved. */
export async function saveVendor(supabase: Supabase, user: string, vendor: Vendor): Promise<FormState> {
  const { data, error } =
    vendor.save === "add"
      ? await supabase.from("companies").insert({ id: vendor.id, name: vendor.name, kind: "vendor", user_id: user }).select("id")
      : await supabase.from("companies").update({ archived_at: null }).eq("id", vendor.id).select("id");
  if (error?.code === "23505") {
    refresh();
    return { error: `${vendor.name} was added to your vendors a moment ago. The submission was not saved. Try again.` };
  }
  if (error) return dbFailure(error);
  return data.length ? { ok: true } : { error: "That vendor no longer exists. Nothing was saved. Try again." };
}
