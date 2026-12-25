import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, it, expect } from "vitest";
import { SimpleMap } from "./PipelineDashboard";
import { HUBS } from "@/lib/pipelineRoutes";

const live = { items: {}, counts: {}, sources: [], waiting: [], activity: [], loaded: true } as any;
describe("pipeline map simple view", () => {
  for (const h of HUBS) it("opens " + h.id, () => {
    render(<MemoryRouter><SimpleMap live={live} isOn={() => true} renderRoute={(r) => <div>{r.key}</div>} /></MemoryRouter>);
    const btns = screen.getAllByRole("button");
    const b = btns.find((x) => x.textContent?.startsWith(h.code.replace(/^0/, "")))!;
    fireEvent.click(b);
    expect(document.body.textContent).toContain("ഇവിടെ ചെയ്യുന്നത്");
  });
});
