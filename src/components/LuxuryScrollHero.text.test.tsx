import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { LuxuryScrollHero } from "./LuxuryScrollHero";
import { emptyHomeLayout } from "@/lib/homeLayout";
import type { HeroSlide, HomepageSettings } from "@/lib/homepage";

const slide = (o: Partial<HeroSlide> = {}): HeroSlide => ({ id: "s1", image_url: "https://x/a.webp", headline: null, subheadline: null, cta_label: null, cta_link: null, display_order: 1, is_visible: true, ...o } as HeroSlide);

describe("big photo text on the website", () => {
  it("uses the built-in text when nothing is filled in", () => {
    render(<LuxuryScrollHero layout={emptyHomeLayout()} slides={[slide()]} settings={null} />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Furniture crafted for the way you live.");
  });
  it("shows the Hero Slider headline, subheadline and button", () => {
    render(<LuxuryScrollHero layout={emptyHomeLayout()} slides={[slide({ headline: "Year-end sale", subheadline: "Up to 30% off", cta_label: "See offers", cta_link: "/catalog?offer=1" })]} settings={null} />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Year-end sale");
    expect(screen.getByText("Up to 30% off")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /See offers/ })).toHaveAttribute("href", "/catalog?offer=1");
  });
  it("shows the Main Images text boxes when Page Layout has no text there", () => {
    const settings = { hero_brand_text: "Since 2012", hero_headline_line1: "Wayanad's", hero_headline_line2: "furniture home", hero_scroll_hint: "Scroll down", hero_caption_eyebrow: "Showroom", hero_caption_title: "Open all week", show_hero_text: true, show_hero_window: true } as unknown as HomepageSettings;
    render(<LuxuryScrollHero layout={emptyHomeLayout()} slides={[slide()]} settings={settings} />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Wayanad's furniture home");
    expect(screen.getByText("Since 2012")).toBeInTheDocument();
    expect(screen.getByText("Open all week")).toBeInTheDocument();
  });
  it("Page Layout text beats the Main Images boxes", () => {
    const l = emptyHomeLayout(); l.text["hero.title"] = "From the layout";
    const settings = { hero_headline_line1: "From main images", show_hero_window: true } as unknown as HomepageSettings;
    render(<LuxuryScrollHero layout={l} slides={[slide()]} settings={settings} />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("From the layout");
  });
  it("adds the Main Images photos after the Hero Slider photos", () => {
    const settings = { hero_arch_image_url: "https://x/main1.webp", show_hero_window: true } as unknown as HomepageSettings;
    const { container } = render(<LuxuryScrollHero layout={emptyHomeLayout()} slides={[slide()]} settings={settings} />);
    // two scenes → two progress dots
    expect(container.querySelectorAll("span.h-1\\.5.rounded-full").length).toBe(2);
  });
});
