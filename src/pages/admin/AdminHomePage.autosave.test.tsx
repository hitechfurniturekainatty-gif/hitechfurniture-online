import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const mock = vi.hoisted(() => ({
  updates: [] as { table: string; patch: Record<string, unknown>; id: string }[],
  settings: {
    id: "set1", brand_tagline: "", contact_phone: "+91 1", contact_phone_secondary: "", contact_email: "", address_lines: [],
    google_maps_url: "", google_maps_embed_url: "", whatsapp_number: "91", whatsapp_default_message: "Hi", instagram_url: "",
    facebook_url: "", managing_partner: "", footer_about: "Old footer", hero_arch_image_url: null, hero_glass_door_image_url: null,
    hero_interior_image_url: null, show_hero_window: true, show_hero_text: true, show_google_review: true, hero_brand_text: null,
    hero_headline_line1: null, hero_headline_line2: null, hero_scroll_hint: null, hero_caption_eyebrow: null, hero_caption_title: null,
    hide_public_prices: false, show_public_catalog: true, theme: { primary: "#000" },
  } as Record<string, unknown>,
  slides: [{ id: "sl1", image_url: "https://x/a.webp", headline: null, subheadline: null, cta_label: null, cta_link: null, display_order: 10, is_visible: true }],
  sections: [{ id: "se1", section_key: "made_to_order", eyebrow: "Made", title: "Old title", body: "Old body", cta_label: null, cta_link: null, image_url: null, image_urls: null, style_preset: "bold", text_align: "center", display_order: 50, is_visible: true }],
}));

vi.mock("@/components/admin/AdminShell", () => ({ AdminShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }));
vi.mock("@/components/admin/HomeLayoutEditor", () => ({ HomeLayoutEditor: () => <div>layout</div> }));
vi.mock("@/components/admin/ThemeEditor", () => ({ default: () => <div>theme</div> }));
vi.mock("@/components/admin/SocialLinksAdminCard", () => ({ SocialLinksAdminCard: () => <div>social</div> }));
vi.mock("@/components/admin/OptimizeHomeImagesButton", () => ({ OptimizeHomeImagesButton: () => null }));
vi.mock("@/components/admin/SingleImagePicker", () => ({ SingleImagePicker: () => <div>img</div> }));
vi.mock("@/components/admin/MultiImagePicker", () => ({ MultiImagePicker: () => <div>imgs</div> }));
vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => {
  const from = (table: string) => {
    const rows = table === "homepage_settings" ? [mock.settings] : table === "homepage_hero_slides" ? mock.slides : mock.sections;
    const read = {
      select: () => read, order: () => Promise.resolve({ data: rows, error: null }), limit: () => read,
      maybeSingle: () => Promise.resolve({ data: rows[0], error: null }), eq: () => read, is: () => read,
    };
    return {
      ...read,
      update: (patch: Record<string, unknown>) => ({
        eq: (_c: string, id: string) => ({
          select: () => { mock.updates.push({ table, patch, id }); return Promise.resolve({ data: [{ id }], error: null }); },
          then: (r: (v: unknown) => void) => { mock.updates.push({ table, patch, id }); r({ data: null, error: null }); },
        }),
      }),
    };
  };
  return { supabase: { from } };
});

import AdminHomePage from "./AdminHomePage";

const openTab = (name: RegExp) => {
  const t = screen.getByRole("tab", { name });
  fireEvent.mouseDown(t, { button: 0 });
  fireEvent.click(t);
};

beforeEach(() => { mock.updates = []; });

describe("home page admin auto-save", () => {
  it("saves typed slide text by itself, only the changed field", async () => {
    render(<MemoryRouter><AdminHomePage /></MemoryRouter>);
    await screen.findByText("layout");
    openTab(/Hero Slider/);
    const box = (await screen.findAllByRole("textbox"))[0];
    fireEvent.change(box, { target: { value: "Year-end offer" } });
    await waitFor(() => expect(mock.updates).toContainEqual({ table: "homepage_hero_slides", patch: { headline: "Year-end offer" }, id: "sl1" }), { timeout: 3000 });
    expect(mock.updates.filter((u) => u.table === "homepage_settings")).toHaveLength(0);
  });

  it("saves section and contact text without pressing Save", async () => {
    render(<MemoryRouter><AdminHomePage /></MemoryRouter>);
    await screen.findByText("layout");
    openTab(/Sections/);
    const title = await screen.findByDisplayValue("Old title");
    fireEvent.change(title, { target: { value: "New title" } });
    await waitFor(() => expect(mock.updates).toContainEqual({ table: "homepage_sections", patch: { title: "New title" }, id: "se1" }), { timeout: 3000 });
    openTab(/Contact/);
    const footer = await screen.findByDisplayValue("Old footer");
    await act(async () => { fireEvent.change(footer, { target: { value: "New footer" } }); });
    await waitFor(() => expect(mock.updates).toContainEqual({ table: "homepage_settings", patch: { footer_about: "New footer" }, id: "set1" }), { timeout: 3000 });
    // Theme colours are never touched by these tabs.
    expect(mock.updates.some((u) => "theme" in u.patch)).toBe(false);
  });
});
