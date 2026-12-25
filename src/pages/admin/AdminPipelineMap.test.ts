import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { drawnArrowMeaning } from "./AdminPipelineMap";

describe("drawnArrowMeaning", () => {
  it("names the skipped stages for a forward jump", () => {
    const t = drawnArrowMeaning("quote", "billing");
    expect(t).toContain("ഒഴിവാക്കി");
    expect(t).toContain("Order confirm");
  });
  it("says it goes back for a backward arrow", () => {
    expect(drawnArrowMeaning("order", "quote")).toContain("തിരിച്ച്");
  });
  it("plain next step", () => {
    expect(drawnArrowMeaning("lead", "check")).toContain("കഴിഞ്ഞാൽ");
  });
});
