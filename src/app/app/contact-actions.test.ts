import { vi } from "vitest";
import { OWNER, startEachTest, testDeletingFrom } from "./_lib/test-support";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn((path: string) => { throw new Error(`redirect ${path}`); }) }));
vi.mock("@/lib/log", async (original) => ({ ...(await original<typeof import("@/lib/log")>()), logError: () => "abcd1234" }));
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn() }));
vi.mock("@/lib/env", () => ({ jobSearchEnabled: vi.fn() }));
vi.mock("@/lib/request-timezone", () => ({ getTimeZone: async () => "UTC" }));
const { deleteContact } = await import("./contact-actions");

startEachTest();

testDeletingFrom({ table: "contacts", column: "contact_id", remove: deleteContact, id: OWNER, keeps: ["job_id", "submission_id", "company_id"] });
