import { describe, expect, it } from "vitest";
import { mergedQuotationItemNotes } from "./outputBooksNarration";

describe("Output Books quotation item notes", () => {
  it("shows the source item narration and preserves separate staff notes", () => {
    expect(mergedQuotationItemNotes("QTE-EXAMPLE", { item_notes: "Confirm armrest height", catalog_text: "Colour: Black" }))
      .toBe("Colour: Black\nConfirm armrest height");
  });
  it("does not repeat an equivalent staff colour note", () => {
    expect(mergedQuotationItemNotes("QTE-EXAMPLE", { item_notes: "BLACK", catalog_text: "Colour: Black" }))
      .toBe("Colour: Black");
  });
  it("does not treat a regular quotation's catalog code as an item note", () => {
    expect(mergedQuotationItemNotes(null, { item_notes: "Wall side", catalog_text: "SOFA-01" })).toBe("Wall side");
  });
  it("keeps the staff note when no source narration exists", () => {
    expect(mergedQuotationItemNotes("QTE-EXAMPLE", { item_notes: "Keep this", catalog_text: "  " })).toBe("Keep this");
  });
});
