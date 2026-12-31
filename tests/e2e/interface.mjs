// Shared interface controls at desktop and phone widths, using only the local test app.
import assert from "node:assert/strict";
import { runInBrowser } from "./harness.mjs";

async function hasKeyboardFocus(control) {
  return control.evaluate((el) => {
    const style = getComputedStyle(el);
    return el === document.activeElement && el.matches(":focus-visible") &&
      style.outlineStyle !== "none" && parseFloat(style.outlineWidth) >= 2;
  });
}

await runInBrowser("Shared interface", async ({ base, person, signUp, step, shot }) => {
  const ann = await person();
  await ann.goto(`${base}/signup`);
  await signUp(ann, "Ann");
  await ann.waitForURL(`${base}/app`);
  await ann.goto(`${base}/app/settings`);
  await ann.getByRole("heading", { name: "About you", exact: true }).waitFor();
  const fullName = ann.getByLabel("Full name");
  const headline = ann.getByLabel("Headline");
  const save = ann.getByRole("button", { name: "Save profile", exact: true });

  await ann.setViewportSize({ width: 1280, height: 800 });
  const boundaryContrast = await fullName.evaluate((el) => {
    const styles = getComputedStyle(el);
    const ring = styles.getPropertyValue("--tw-ring-color").trim();
    if (!CSS.supports("color", ring) || styles.boxShadow === "none") return 0;
    const ctx = document.createElement("canvas").getContext("2d");
    const luminance = (color) => {
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, 1, 1);
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 1, 1);
      const rgb = Array.from(ctx.getImageData(0, 0, 1, 1).data).slice(0, 3).map((n) => n / 255);
      const linear = rgb.map((n) => n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4);
      return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
    };
    const a = luminance(ring);
    const b = luminance(styles.backgroundColor);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  });
  assert.ok(boundaryContrast >= 3, "field boundary has at least 3:1 contrast with the field background");
  // Use the actual Tab key, not just a programmatic focus that may use pointer styling.
  await fullName.focus();
  await ann.keyboard.press("Tab");
  assert.ok(await hasKeyboardFocus(headline), "a keyboard-focused field has a visible outline");

  const nav = ann.getByRole("navigation", { name: "Main" });
  const dashboard = nav.getByRole("link", { name: "Dashboard", exact: true });
  await dashboard.focus();
  await ann.keyboard.press("Tab");
  const nextLink = nav.locator("a:focus");
  assert.equal(await nextLink.count(), 1, "Tab reaches another navigation link");
  assert.ok(await hasKeyboardFocus(nextLink), "a keyboard-focused navigation link has a visible outline");
  await shot(ann, "interface-desktop-focus");
  step("keyboard focus is visible in forms and navigation");

  for (const width of [360, 390]) {
    await ann.setViewportSize({ width, height: 800 });
    for (const control of [fullName, headline, save]) {
      const box = await control.boundingBox();
      assert.ok(box && box.height >= 44, `standard control is at least 44px high at ${width}px`);
    }
    assert.ok(await ann.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `no sideways scrolling at ${width}px`);
  }
  await headline.fill("Data engineer");
  await save.waitFor({ state: "visible" });
  assert.ok(await save.isEnabled(), "edit still enables the save button");
  await save.click();
  await ann.getByText("Profile saved.", { exact: true }).waitFor();
  await shot(ann, "interface-phone");
  step("larger touch targets fit a phone and the profile still saves");
}, { companies: false, jobSearch: false });
