import { describe, expect, it } from "vitest";
import { catalogSearchLink, offerState, safeOfferLink } from "./offers";

describe("offers", () => {
  const today = "2026-12-15";
  it("works out where an offer stands", () => {
    expect(offerState({ is_active: false, starts_on: null, ends_on: null }, today)).toBe("off");
    expect(offerState({ is_active: true, starts_on: null, ends_on: null }, today)).toBe("live");
    expect(offerState({ is_active: true, starts_on: "2026-12-15", ends_on: "2026-12-15" }, today)).toBe("live");
    expect(offerState({ is_active: true, starts_on: "2026-12-20", ends_on: null }, today)).toBe("scheduled");
    expect(offerState({ is_active: true, starts_on: null, ends_on: "2026-12-14" }, today)).toBe("ended");
  });
  it("builds a catalog search link", () => {
    expect(catalogSearchLink(" sofa set ")).toBe("/catalog?q=sofa%20set");
    expect(catalogSearchLink("")).toBe("");
  });
  it("keeps only site or https links", () => {
    expect(safeOfferLink("/catalog?q=sofa")).toBe("/catalog?q=sofa");
    expect(safeOfferLink("https://wa.me/919895134482")).toBe("https://wa.me/919895134482");
    expect(safeOfferLink("javascript:alert(1)")).toBeNull();
    expect(safeOfferLink("//evil.example")).toBeNull();
    expect(safeOfferLink("http://x.com")).toBeNull();
    expect(safeOfferLink("")).toBeNull();
  });
});

import { reviewRequestMessage } from "./supplierOrders";
describe("review request message", () => {
  it("is warm, short and carries the link in both languages", () => {
    const ml = reviewRequestMessage("Anu", "https://x/s/f/t", "ml");
    expect(ml).toContain("നമസ്കാരം Anu");
    expect(ml).toContain("search.google.com/local/writereview?placeid=ChIJh4fFy6kMpjsR9mGrdWARwXo");
    expect(ml.endsWith("Hitech Furniture, Kalpetta")).toBe(true);
    const en = reviewRequestMessage(null, "https://x/s/f/t", "en");
    expect(en.startsWith("Hello, warm greetings")).toBe(true);
    expect(en.split("\n").length).toBe(5);
  });
});
