import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { Part } from "@/lib/timeline";
import { EventText } from "./event-text";

it("does not call a resume deleted when resumes were not read", () => {
  const show = (versions: [] | null) => renderToStaticMarkup(createElement(EventText, { parts: ["Resume chosen: ", { version: "a" }], versions, timeZone: "UTC" }));
  expect(show([])).toBe("Resume chosen: a deleted version");
  expect(show(null)).toBe("Resume chosen: a saved version");
});

it("shows a moment and its day in the person's zone, and a plain day as it is", () => {
  const show = (part: Part) => renderToStaticMarkup(createElement(EventText, { parts: [part], versions: [], timeZone: "America/New_York" }));
  expect(show({ dayOf: "2025-12-30T02:30:00Z" })).toBe("Dec 29, 2025");
  expect(show({ at: "2025-12-30T02:30:00Z" })).toMatch(/^Dec 29, 2025, 9:30\sPM$/);
  expect(show({ day: "2025-12-30" })).toBe("Dec 30, 2025");
});
