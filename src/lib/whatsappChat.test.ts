import { describe, expect, it } from "vitest";
import { chatContent, chatPreview, dayLabel } from "./whatsappChat";

describe("whatsapp chat content", () => {
  it("separates photos the AI sent from the text", () => {
    const c = chatContent("ഉണ്ട് 😊\nPHOTO SENT: https://a.example/1.jpg\nPHOTO SENT: https://a.example/2.jpg");
    expect(c).toEqual({ text: "ഉണ്ട് 😊", photos: ["https://a.example/1.jpg", "https://a.example/2.jpg"], missing: null });
  });
  it("names files that arrive without text", () => {
    const raw = "I received a audio message, but I can currently only read text right now. Could you please type your question?";
    expect(chatContent(raw, "audio")).toEqual({ text: "", photos: [], missing: "🎤 Voice" });
    expect(chatPreview(raw)).toBe("🎤 Voice");
  });
  it("keeps the caption of a customer photo", () => {
    expect(chatContent("[image] ഇതുപോലെ വേണം", "image").text).toBe("ഇതുപോലെ വേണം");
    expect(chatContent("[image] plain text").text).toBe("[image] plain text");
  });
  it("labels days", () => {
    const now = new Date(2026, 11, 23, 9);
    expect(dayLabel(new Date(2026, 11, 23, 1).toISOString(), now)).toBe("ഇന്ന്");
    expect(dayLabel(new Date(2026, 11, 22, 23).toISOString(), now)).toBe("ഇന്നലെ");
    expect(dayLabel(new Date(2026, 8, 15).toISOString(), now)).toContain("2026");
  });
});
