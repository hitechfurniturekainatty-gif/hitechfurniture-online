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

const elsewhere: ReorderItem[] = [
  { id: "sofa-1", product_name: "Corner Sofa", product_code: "ACP59", location_id: "ground-b", floor_display_order: 30, stock: 2, location_text: "Main Shop / Ground / Part B" },
  { id: "cot-1", product_name: "Cot 5ft", product_code: "IROK27", location_id: null, floor_display_order: 0, stock: 1 },
];
function showWithSearch() {
  const onSaved = vi.fn();
  const onOpenChange = vi.fn();
  render(<FloorReorderDialog open onOpenChange={onOpenChange} onSaved={onSaved} items={items.slice(0, 2)}
    locationLabel="Main Shop / 1st Floor / Part A" allLocations={[section]} targetLocationId={section.id}
    searchItems={[...items.slice(0, 2), ...elsewhere]} />);
  return { onSaved, onOpenChange };
}

it("finds an item by barcode typed loosely and brings it into the section being arranged", async () => {
  const { onSaved } = showWithSearch();
  fireEvent.change(screen.getByRole("searchbox", { name: "Search item to bring here" }), { target: { value: "acp 59" } });
  const results = screen.getByRole("list", { name: "Search results" });
  expect(results).toHaveTextContent("Now: Main Shop / Ground / Part B");
  fireEvent.click(within(results).getByRole("button", { name: "Bring Corner Sofa (ACP59) here" }));
  await waitFor(() => expect(within(screen.getByRole("list", { name: "Walking order" })).getAllByRole("listitem")).toHaveLength(3));
  expect(rpc).toHaveBeenCalledWith("save_staff_floor", expect.objectContaining({
    p_action: "move", p_location: section.id,
    p_items: [{ id: "sofa-1", kind: "product", location_id: "ground-b", floor_display_order: 30 }],
  }));
  fireEvent.click(screen.getByRole("button", { name: "Save Arrangement" }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
  expect(rpc).toHaveBeenLastCalledWith("save_staff_floor", expect.objectContaining({
    p_action: "arrange",
    p_items: [
      { id: "item-1", kind: "product", location_id: section.id, floor_display_order: 1 },
      { id: "item-2", kind: "product", location_id: section.id, floor_display_order: 2 },
      { id: "sofa-1", kind: "product", location_id: section.id, floor_display_order: 0 },
    ],
  }));
});

it("brings a single exact code match on Enter, as a barcode scanner sends it", async () => {
  showWithSearch();
  const box = screen.getByRole("searchbox", { name: "Search item to bring here" });
  fireEvent.change(box, { target: { value: "IROK27" } });
  fireEvent.keyDown(box, { key: "Enter" });
  await waitFor(() => expect(rpc).toHaveBeenCalledWith("save_staff_floor", expect.objectContaining({
    p_action: "move", p_location: section.id, p_items: [{ id: "cot-1", kind: "product", location_id: null, floor_display_order: 0 }],
  })));
});

it("marks items already in this section instead of moving them again", () => {
  showWithSearch();
  fireEvent.change(screen.getByRole("searchbox", { name: "Search item to bring here" }), { target: { value: "seat 1" } });
  const results = screen.getByRole("list", { name: "Search results" });
  expect(results).toHaveTextContent("Already in this section");
  expect(within(results).queryByRole("button", { name: /Bring Seat 1/ })).not.toBeInTheDocument();
});

it("refreshes the catalog when the dialog closes after an item was brought in", async () => {
  const { onSaved, onOpenChange } = showWithSearch();
  fireEvent.change(screen.getByRole("searchbox", { name: "Search item to bring here" }), { target: { value: "cot" } });
  fireEvent.click(screen.getByRole("button", { name: "Bring Cot 5ft (IROK27) here" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Close" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(onOpenChange).toHaveBeenCalledWith(false);
  expect(onSaved).toHaveBeenCalledOnce();
});
