import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const { rpc, notify } = vi.hoisted(() => ({ rpc: vi.fn(), notify: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
vi.mock("@/hooks/use-toast", () => ({ toast: notify }));
import { FloorReorderDialog, type ReorderItem } from "./FloorReorderDialog";

const section = { id: "first-a", building: "Main Shop", floor: "1st Floor", section: "Part A" };
const items: ReorderItem[] = Array.from({ length: 12 }, (_, index) => ({
  id: "item-" + (index + 1),
  product_name: "Seat " + (index + 1),
  product_code: "S" + (index + 1),
  location_id: section.id,
  floor_display_order: index + 1,
}));

function show(rows = items) {
  const onSaved = vi.fn();
  const onOpenChange = vi.fn();
  render(<FloorReorderDialog open onOpenChange={onOpenChange} onSaved={onSaved}
    items={rows} locationLabel="Main Shop / 1st Floor / Part A" allLocations={[section]} />);
  return { onSaved, onOpenChange };
}

beforeEach(() => {
  rpc.mockReset().mockResolvedValue({ error: null });
  notify.mockClear();
});
afterEach(cleanup);

it("exposes an ordered, two-column grid and moves items across rows before saving", async () => {
  const { onSaved } = show();
  const grid = screen.getByRole("list", { name: "Walking order" });
  expect(grid).toHaveClass("grid-cols-2");
  expect(within(grid).getAllByRole("listitem")).toHaveLength(12);
  expect(screen.getByRole("button", { name: "Move Seat 1 (S1) earlier" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Move Seat 12 (S12) later" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Move Seat 2 (S2) later" }));
  expect(within(grid).getAllByRole("listitem")[2]).toHaveTextContent("Seat 2");
  expect(screen.getAllByRole("status").some(status => status.textContent?.includes("moved to position 3"))).toBe(true);
  expect(rpc).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Save Arrangement" }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
  expect(rpc).toHaveBeenCalledWith("save_staff_floor", expect.objectContaining({
    p_action: "arrange", p_location: null,
    p_items: [items[0], items[2], items[1], ...items.slice(3)].map(({ id, location_id, floor_display_order }) => ({
      id, kind: "product", location_id, floor_display_order,
    })),
  }));
});

it("keeps relocation separate from the walking order", () => {
  show();
  expect(screen.queryByRole("checkbox", { name: "Select Seat 1 (S1)" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Move location" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Select Seat 1 (S1)" }));
  expect(screen.getByText("1 selected")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Move 1 selected" })).toBeDisabled();
  expect(screen.queryByRole("button", { name: "Save Arrangement" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Back to order" }));
  expect(screen.getByRole("button", { name: "Save Arrangement" })).toBeEnabled();
  expect(rpc).not.toHaveBeenCalled();
});

it("never saves an arrangement across separate sections", () => {
  show([items[0], { ...items[1], location_id: "part-b" }]);
  fireEvent.click(screen.getByRole("button", { name: "Save Arrangement" }));
  expect(rpc).not.toHaveBeenCalled();
  expect(notify).toHaveBeenCalledWith(expect.objectContaining({ title: "Choose one section to arrange" }));
});
