import { describe, expect, it } from "vitest";
import { SUBMISSION_STATUSES } from "./domain";
import { clientKey, findSubmitted, referenceKey, sentState, submittedHref, submittedVerdict, type SubmittedRow } from "./submitted";

let n = 0;
const row = (more: Partial<SubmittedRow> = {}): SubmittedRow => ({
  id: String(++n), job_id: `j${n}`, job_title: "Data Engineer", company_name: "Example Labs, Inc.", reference_id: null, vendor_id: "v", vendor_name: "Vendor A", recruiter_name: null,
  status: "submitted", pipeline_stage: "submitted", rate: 72, rate_unit: "hourly", submitted_at: "2026-12-03T17:00:00Z", created_at: "2026-12-01T17:00:00Z", ...more,
});
const unsent = { status: "prospect", pipeline_stage: "rtr_signed", submitted_at: null } as const;
const ask = (rows: SubmittedRow[], typed: string) => {
  const answer = findSubmitted(rows, typed);
  const ids = (key: "client" | "reference" | "sameClient" | "similar") => answer[key].flatMap((g) => [...g.sent, ...g.unknown, ...g.unsent]).map((r) => r.id);
  return { answer, client: ids("client"), reference: ids("reference"), sameClient: ids("sameClient"), similar: ids("similar"), noClient: answer.noClient.map((r) => r.id), ...submittedVerdict(answer, typed) };
};

it("knows one client under names written differently", () => {
  for (const name of ["example labs", "Example Labs, Inc.", "EXAMPLE LABS LLC", "The Example Labs Co., Ltd.", "Example-Labs Incorporated", "Ｅxample Labs", "Examplé Labs"]) expect(clientKey(name), name).toBe("examplelabs");
  expect(clientKey("EY LLP")).toBe(clientKey("EY"));
  for (const [a, b] of [["Smith & Jones", "Smith and Jones"], ["P & G", "P&G"], ["AT&T", "AT & T"], ["Smith&Jones", "Smith + Jones"], ["JPMorgan Chase & Co.", "JPMorgan Chase"], ["Example and Company", "Example"]]) expect(clientKey(a), a).toBe(clientKey(b));
  expect(clientKey("AND Example")).not.toBe(clientKey("Example"));
  expect([clientKey("C++ Labs"), clientKey("C# Labs")]).toEqual(["c++labs", "c#labs"]);
  expect(["Inc", "The Limited", "株式会社例"].map(clientKey)).toEqual(["inc", "limited", "株式会社例"]);
  expect(clientKey("कि")).not.toBe(clientKey("कु")); // vowel signs are part of the word
  expect([clientKey(null), clientKey("&&")]).toEqual(["", ""]);
});

it("knows a reference ID with other separators", () => {
  expect([referenceKey("REQ-123"), referenceKey(" req 123 "), referenceKey("#Req.123")]).toEqual(["req123", "req123", "req123"]);
  expect([referenceKey("A1"), referenceKey("A-1"), referenceKey(null)]).toEqual(["a1", "a-1", ""]);
});

it("calls it sent by its date or its status, and never guesses about a closed one", () => {
  for (const status of SUBMISSION_STATUSES) expect(sentState({ status, submitted_at: "2026-12-03T17:00:00Z" })).toBe("sent");
  const without = Object.fromEntries(SUBMISSION_STATUSES.map((status) => [status, sentState({ status, submitted_at: null })]));
  expect(without).toEqual({ prospect: "unsent", submitted: "sent", screening: "sent", interviewing: "sent", offer: "sent", accepted: "sent", rejected: "unknown", withdrawn: "unknown" });
});

describe("the answer", () => {
  it("finds every job of a client, the newest first, also when it is saved twice", () => {
    const [old, other, newer] = [row(), row({ company_name: "Other Client" }), row({ company_name: "example labs", submitted_at: "2026-12-09T17:00:00Z", status: "rejected" })];
    const got = ask([old, other, newer], "Example Labs");
    expect([got.client, got.similar]).toEqual([[newer.id, old.id], []]);
    expect(got.text).toBe("Yes. 2 submissions were sent to example labs / Example Labs, Inc.");
  });

  it("says yes only when something was sent", () => {
    expect(ask([row(unsent)], "example labs")).toMatchObject({ sure: "no", text: 'Not sent to "example labs" yet, as far as COSIT knows.' });
    expect(ask([row({ status: "withdrawn", submitted_at: null })], "example labs").sure).toBe("maybe");
    // Closed without a date: never "not", wherever it is found.
    const closed = { status: "rejected", submitted_at: null } as const;
    expect(ask([row({ ...closed, company_name: "JPMorgan Chase" })], "JP Morgan")).toMatchObject({ sure: "maybe", text: expect.stringMatching(/^COSIT cannot tell/) });
    expect(ask([row({ ...closed, reference_id: "REQ-123" }), row()], "REQ-123").text).toMatch(/^COSIT cannot tell.* But 1 submission was sent to Example Labs, Inc\. for other jobs\.$/);
    expect(ask([row({ ...unsent, company_name: "JPMorgan Chase" })], "JP Morgan").text).toBe('Nothing for "JP Morgan" is recorded as sent. Check the similar ones below.');
    expect(ask([row({ status: "withdrawn" })], "example labs").sure).toBe("yes");
    expect(ask([row()], "Nobody")).toMatchObject({ sure: "no", text: 'No submission for "Nobody" is recorded in COSIT.' });
  });

  it("calls a part of a name only similar, in both directions", () => {
    for (const [saved, typed] of [["JPMorgan Chase", "JP Morgan"], ["J.P. Morgan Chase & Co.", "JPMorgan"], ["Wells Fargo", "Wells Fargo Bank"], ["United Example", "Uni"], ["EY Parthenon", "EY"], ["EY", "EY Parthenon"], ["C# Labs", "C++ Labs"], ["Example", "Example+"], ["C#", "C"], ["Smith and Jones", "and Jones"], ["EY", "And EY"], ["And EY", "EY"], ["AND Example", "Example"]]) {
      const got = ask([row({ company_name: saved })], typed);
      expect([got.client.length, got.similar.length, got.sure], `${saved}, ${typed}`).toEqual([0, 1, "maybe"]);
      expect(got.text).toContain(saved);
    }
    for (const [saved, typed] of [["Goldman Example", "man"], ["Key Bank", "EY"], ["They", "EY"]]) expect(ask([row({ company_name: saved })], typed).similar, `${saved}, ${typed}`).toEqual([]);
  });

  it("finds a reference ID, and then the other jobs of that client, without calling those a yes", () => {
    const [asked, same, twin, other] = [row({ ...unsent, reference_id: "REQ-123" }), row(), row({ company_name: "Second Client", reference_id: "req 123", ...unsent }), row({ company_name: "Third Client" })];
    const got = ask([asked, same, twin, other], "req123");
    expect([got.reference.toSorted(), got.sameClient, got.similar]).toEqual([[asked.id, twin.id].toSorted(), [same.id], []]);
    expect(got.answer.reference.map((g) => g.names)).toEqual(expect.arrayContaining([["Example Labs, Inc."], ["Second Client"]])); // never one client
    expect(got).toMatchObject({ sure: "maybe", text: 'Not for the reference ID "req123", as far as COSIT knows. But 1 submission was sent to Example Labs, Inc. for other jobs.' });
    expect(ask([row({ reference_id: "REQ-7781" })], "7781")).toMatchObject({ sure: "maybe", reference: [] });
    expect(ask([row({ reference_id: "REQ-123" })], "123").sure).toBe("maybe");
    for (const typed of ["778", "REQ"]) expect(ask([row({ reference_id: "REQ-7781" })], typed).similar).toEqual([]);
  });

  it("finds a reference ID without a client, and says what nobody recorded", () => {
    const [hidden, withReference, notSent] = [row({ company_name: null }), row({ company_name: null, reference_id: "AB-900" }), row({ company_name: null, ...unsent })];
    const got = ask([hidden, withReference, notSent], "ab900");
    expect([got.reference, got.sameClient, got.noClient, got.sure]).toEqual([[withReference.id], [], [hidden.id], "yes"]);
    expect(ask([hidden, withReference, notSent], "Nobody").noClient).toEqual([hidden.id, withReference.id]);
  });

  it("matches nothing when the typed words hold no name", () => {
    const got = ask([row({ company_name: "++", reference_id: null }), row({ company_name: null })], "&&");
    expect([got.client, got.reference, got.similar]).toEqual([[], [], []]);
  });

  it("counts a vendor with that name apart", () => {
    const got = ask([row({ vendor_name: "Apex Staffing LLC" }), row({ vendor_name: "Apex Staffing LLC", ...unsent })], "apex staffing");
    expect([got.answer.through, got.sure]).toEqual([1, "no"]);
  });
});

it("keeps the words in the address", () => {
  expect([submittedHref(), submittedHref("a&b #1")]).toEqual(["/app/search?ask=submitted", "/app/search?ask=submitted&q=a%26b+%231"]);
});
