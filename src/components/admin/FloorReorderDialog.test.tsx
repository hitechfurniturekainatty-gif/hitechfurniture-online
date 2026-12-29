import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const { rpc, notify } = vi.hoisted(() => ({ rpc: vi.fn(), notify: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
vi.mock("@/hooks/use-toast", () => ({ toast: notify }));
import { FloorReorderDialog, targetIndex, type ReorderItem } from "./FloorReorderDialog";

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

it("exposes an ordered grid (one column on phones, two on wider screens) and moves items across rows before saving", async () => {
  const { onSaved } = show();
  const grid = screen.getByRole("list", { name: "Walking order" });
  expect(grid).toHaveClass("grid-cols-1", "sm:grid-cols-2");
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
  await waitFor(() => expect(screen.getByRole("button", { name: "Done" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  expect(onOpenChange).toHaveBeenCalledWith(false);
  expect(onSaved).toHaveBeenCalledOnce();
});

it("turns a typed place number into a list index, kept inside the list", () => {
  expect(targetIndex("10", 308)).toBe(9);
  expect(targetIndex("1", 308)).toBe(0);
  expect(targetIndex("0", 308)).toBe(0);
  expect(targetIndex("999", 308)).toBe(307);
  expect(targetIndex("", 308)).toBeNull();
  expect(targetIndex("abc", 308)).toBeNull();
});

it("jumps an item to a typed position on Enter, shifting the rest, and saves only on Save Arrangement", async () => {
  const { onSaved } = show();
  const grid = screen.getByRole("list", { name: "Walking order" });
  const box = screen.getByRole("textbox", { name: /Position of Seat 11 \(S11\)/ });
  expect(box).toHaveValue("11");
  fireEvent.focus(box);
  fireEvent.change(box, { target: { value: "3" } });
  fireEvent.keyDown(box, { key: "Enter" });
  const rows = within(grid).getAllByRole("listitem");
  expect(rows[2]).toHaveTextContent("Seat 11");
  expect(rows[3]).toHaveTextContent("Seat 3");
  expect(rows[10]).toHaveTextContent("Seat 10");
  expect(screen.getByRole("textbox", { name: /Position of Seat 11 \(S11\)/ })).toHaveValue("3");
  expect(rpc).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Save Arrangement" }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
  const order = [0, 1, 10, 2, 3, 4, 5, 6, 7, 8, 9, 11].map(n => items[n]);
  expect(rpc).toHaveBeenCalledWith("save_staff_floor", expect.objectContaining({
    p_action: "arrange",
    p_items: order.map(({ id, location_id, floor_display_order }) => ({ id, kind: "product", location_id, floor_display_order })),
  }));
});

it("moves on Done (leaving the box), sends too-large numbers to the end, and Escape keeps the place", () => {
  show();
  const grid = screen.getByRole("list", { name: "Walking order" });
  const box = screen.getByRole("textbox", { name: /Position of Seat 2 \(S2\)/ });
  fireEvent.focus(box);
  fireEvent.change(box, { target: { value: "500" } });
  fireEvent.blur(box);
  expect(within(grid).getAllByRole("listitem")[11]).toHaveTextContent("Seat 2");
  const first = screen.getByRole("textbox", { name: /Position of Seat 1 \(S1\)/ });
  fireEvent.focus(first);
  fireEvent.change(first, { target: { value: "7" } });
  fireEvent.keyDown(first, { key: "Escape" });
  fireEvent.blur(first);
  expect(within(grid).getAllByRole("listitem")[0]).toHaveTextContent("Seat 1");
  expect(first).toHaveValue("1");
});
