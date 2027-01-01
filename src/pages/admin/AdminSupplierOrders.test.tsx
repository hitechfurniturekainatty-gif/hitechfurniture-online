import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const mock = vi.hoisted(() => ({
  orders: [] as Array<Record<string, unknown>>,
  todo: [] as Array<Record<string, unknown>>,
  assign: vi.fn(),
  archived: vi.fn(),
  archive: vi.fn(),
  bulk: vi.fn(),
  pdf: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
  register: vi.fn(),
  directory: vi.fn(),
  supplierWrites: [] as Array<Record<string, unknown>>,
}));
vi.mock("@/components/admin/AdminShell", () => ({ AdminShell: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/lib/workCreditors", async importOriginal => {
  const actual = await importOriginal<typeof import("@/lib/workCreditors")>();
  return { ...actual, registerWorkCreditor: mock.register, loadWorkCreditors: mock.directory, assignCreditorItems: mock.assign, loadArchivedWorkCreditors: mock.archived, setWorkCreditorArchived: mock.archive, bulkImportWorkCreditors: mock.bulk };
});
vi.mock("@/lib/quotationPdf", () => ({ generateJobWorkPdf: mock.pdf }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async (name: string) => ({ data: name === "custom_items_not_ordered" ? mock.todo : [], error: null }),
    from: (table: string) => {
      if (table !== "supplier_orders") throw new Error("Unexpected table: " + table);
      const query = {
        select: () => query,
        eq: () => query,
        in: () => query,
        range: async () => ({ data: [...mock.orders], error: null }),
        or: () => query,
        order: () => query,
        limit: async () => ({ data: [...mock.orders], error: null }),
        insert: mock.insert,
        update: mock.update,
      };
      return query;
    },
  },
}));
import SupplierOrders from "./AdminSupplierOrders";

beforeEach(() => {
  mock.orders = [];
  mock.todo = [];
  mock.assign.mockReset();
  mock.archived.mockReset().mockResolvedValue([]);
  mock.archive.mockReset();
  mock.bulk.mockReset();
  mock.pdf.mockReset();
  mock.supplierWrites = [];
  mock.directory.mockReset().mockResolvedValue([]);
  mock.register.mockReset().mockImplementation(async (vendor_name: string, work_phone: string) =>
    ({ id: "creditor-fixture", vendor_name, work_phone }));
  mock.insert.mockReset();
  mock.update.mockReset().mockImplementation((patch: Record<string, unknown>) => ({
    eq: (col: string, id: string) => {
      expect(col).toBe("id");
      return { eq: (statusColumn: string, status: string) => {
        expect(statusColumn).toBe("status");
        return { select: () => ({ maybeSingle: async () => {
          const order = mock.orders.find(o => o.id === id && o.status === status);
          if (!order) return { data: null, error: null };
          mock.supplierWrites.push(patch);
          Object.assign(order, patch, { received_on: "2026-12-17" });
          return { data: { id }, error: null };
        } }) };
      } };
    },
  }));
});
afterEach(cleanup);

function open(path = "/admin/supplier-orders") {
  return render(<MemoryRouter initialEntries={[path]}><SupplierOrders /></MemoryRouter>);
}
it("registers a creditor on the existing page without creating a worker or an order", async () => {
  open();
  fireEvent.click(await screen.findByRole("button", { name: "Add creditor" }));
  const modal = screen.getByRole("dialog", { name: "Add creditor" });
  fireEvent.change(within(modal).getByRole("textbox", { name: "Creditor name" }), { target: { value: "Fixture Workshop" } });
  fireEvent.change(within(modal).getByRole("textbox", { name: "Phone (optional)" }), { target: { value: "5550188" } });
  fireEvent.click(within(modal).getByRole("button", { name: "Save creditor" }));
  expect(await screen.findByText("Fixture Workshop")).toBeInTheDocument();
  expect(mock.register).toHaveBeenCalledWith("Fixture Workshop", "5550188");
  expect(mock.insert).not.toHaveBeenCalled();
});

it("marks a creditor's piece received in the same tab and shows it under Arrived", async () => {
  mock.orders = [{
    id: "fixture-order", quotation_id: "fixture-quote", quotation_item_id: "fixture-item", supplier_name: "Fixture Workshop",
    item_text: "Custom headboard", qty: 1, status: "ordered", progress: "ready", ordered_on: "2026-12-15",
    expected_on: "2026-12-18", created_at: "2026-12-15T09:00:00Z",
    quotations: { party_name: "Fixture customer", quotation_id: "TEST-Q" },
  }];
  open("/admin/supplier-orders?q=fixture-quote&tab=creditor");
  fireEvent.click(await screen.findByRole("button", { name: "Received" }));
  await waitFor(() => expect(screen.getByRole("tab", { name: "Arrived (1)" })).toBeInTheDocument());
  const quote = screen.getByRole("region", { name: "TEST-Q" });
  expect(within(quote).getByText("0 waiting")).toBeInTheDocument();
  expect(within(quote).getByText("1 received")).toBeInTheDocument();
  expect(within(quote).getByText("Fixture customer")).toBeInTheDocument();
  expect(within(quote).getByText(/Custom headboard/)).toBeVisible();
  await screen.getByRole("tab", { name: "Arrived (1)" }).focus();
  fireEvent.keyDown(screen.getByRole("tab", { name: "Arrived (1)" }), { key: "Enter" });
  expect(await screen.findByText(/Arrived .* from Fixture Workshop/)).toBeInTheDocument();
  expect(mock.supplierWrites).toEqual([{ status: "received" }]);
});

it("assigns from Not ordered yet, then creates a separate PDF from By creditor", async () => {
  const acp = { id: "acp", vendor_name: "ACP FURNITURE", work_phone: null };
  mock.directory.mockResolvedValue([acp]);
  mock.todo = [{
    item_id: "demo-line", quotation_id: "demo-quote", quotation_code: "DEMO-001",
    party_name: "Demo customer", description: "Custom wardrobe", quantity: 1,
  }];
  const row = {
    id: "demo-order", quotation_id: "demo-quote", quotation_item_id: "demo-line", supplier_name: acp.vendor_name,
    qty: 1, status: "ordered", ordered_on: "2026-12-17", expected_on: "2026-12-24",
    created_at: "2026-12-17T09:00:00Z", quotations: { quotation_id: "DEMO-001" },
    quotation_items: { description: "Custom wardrobe; Price: 20000", measurement: "6 x 7 ft", item_notes: "Matte walnut" },
  };
  mock.assign.mockImplementation(async () => { mock.todo = []; mock.orders = [row]; });
  mock.pdf.mockResolvedValue(new Blob(["%PDF-1.7"], { type: "application/pdf" }));
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL() { return "blob:demo-creditor-pdf"; }
    static revokeObjectURL() {}
  });
  try {
    open();
    fireEvent.click(await screen.findByRole("button", { name: /Order from/ }));
    const input = screen.getByRole("combobox", { name: "Creditor" });
    await waitFor(() => expect(input).toBeEnabled());
    fireEvent.change(input, { target: { value: acp.vendor_name } });
    fireEvent.click(screen.getByRole("button", { name: /^save/i }));
    const tab = await screen.findByRole("tab", { name: /Waiting \(1\)/ });
    expect(tab).toHaveAttribute("aria-selected", "true");
    expect(mock.assign).toHaveBeenCalledWith("demo-quote", ["demo-line"], acp.vendor_name, "", expect.any(String), "");
    expect(mock.insert).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByRole("tab", { name: /By creditor/ }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("button", { name: /Waiting orders/ }));
    expect(screen.getByRole("button", { name: /Waiting orders/ })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(await screen.findByRole("button", { name: /Order PDF/ }));
    expect(await screen.findByRole("link", { name: "Preview PDF" })).toHaveAttribute("href", "blob:demo-creditor-pdf");
    expect(screen.getByRole("button", { name: "Share PDF" })).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: /I checked the slip/ }));
    expect(screen.getByRole("button", { name: "Share PDF" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Prepare JPG" })).toBeEnabled();
    expect(mock.pdf).toHaveBeenCalledWith(expect.objectContaining({
      worker_name: "ACP FURNITURE", quotation_id: "DEMO-001",
      items: [expect.objectContaining({ description: "Custom wardrobe", measurement: "6 x 7 ft" })],
    }));
    expect(JSON.stringify(mock.pdf.mock.calls)).not.toContain("20000");
  } finally {
    cleanup();
    vi.unstubAllGlobals();
  }
});

it("bulk adds names and can remove then restore a creditor without deleting orders", async () => {
  const entry = { id: "k", vendor_name: "Example Supplier", work_phone: null };
  mock.directory.mockResolvedValue([entry]);
  mock.archived.mockResolvedValue([]);
  mock.bulk.mockResolvedValue({ added: 1, skipped: 1, unique_names: 2 });
  mock.archive.mockImplementation(async (_name: string, removed: boolean) => {
    mock.archived.mockResolvedValue(removed ? [entry.vendor_name] : []);
    mock.directory.mockResolvedValue(removed ? [] : [entry]);
  });
  open("/admin/supplier-orders?tab=creditor");
  fireEvent.click(await screen.findByRole("button", { name: "Manage creditors" }));
  const dialog = screen.getByRole("dialog", { name: "Manage creditors" });
  fireEvent.click(within(dialog).getByText("Paste supplier names"));
  fireEvent.change(within(dialog).getByLabelText(/One name per line/), { target: { value: "Example Supplier\nSecond Supplier\nExample Supplier" } });
  const importButton = within(dialog).getByRole("button", { name: "Import supplier names" });
  await waitFor(() => expect(importButton).toBeEnabled());
  fireEvent.click(importButton);
  expect(await within(dialog).findByRole("status")).toHaveTextContent("1 added");
  expect(mock.bulk).toHaveBeenCalledWith(["Example Supplier", "Second Supplier"]);
  fireEvent.click(within(dialog).getByRole("button", { name: "Remove", exact: true }));
  fireEvent.click(within(dialog).getByRole("button", { name: "Remove from new orders" }));
  fireEvent.click(await within(dialog).findByRole("button", { name: "Restore" }));
  await waitFor(() => expect(mock.archive).toHaveBeenLastCalledWith("Example Supplier", false));
  expect(mock.supplierWrites).toEqual([]);
});

it("keeps the same creditor's two quotations in separate sections", async () => {
  const common = { supplier_name: "ACP FURNITURE", qty: 1, status: "ordered",
    progress: "ready", ordered_on: "2026-12-17", expected_on: "2026-12-24", created_at: "2026-12-17T09:00:00Z" };
  mock.orders = [
    { ...common, id: "first", quotation_id: "qid-1", quotation_item_id: "item-1", item_text: "Demo sofa",
      quotations: { quotation_id: "DEMO-Q1", party_name: "Same customer" } },
    { ...common, id: "second", quotation_id: "qid-2", quotation_item_id: "item-2", item_text: "Demo dining table",
      quotations: { quotation_id: "DEMO-Q2", party_name: "Same customer" } },
  ];
  open("/admin/supplier-orders?tab=creditor");
  const first = await screen.findByRole("region", { name: "DEMO-Q1" });
  const second = screen.getByRole("region", { name: "DEMO-Q2" });
  expect(within(first).getByText(/Demo sofa/)).toBeInTheDocument();
  expect(within(first).queryByText(/Demo dining table/)).not.toBeInTheDocument();
  expect(within(second).getByText(/Demo dining table/)).toBeInTheDocument();
  expect(within(second).queryByText(/Demo sofa/)).not.toBeInTheDocument();
  expect(within(first).getByRole("button", {name: "Order PDF for DEMO-Q1"})).toBeEnabled();
  expect(within(second).getByRole("button", {name: "Order PDF for DEMO-Q2"})).toBeEnabled();
});

it("shows the first photo of a multi-photo item and makes one PDF per quotation and creditor from Waiting", async () => {
  const row = (id: string, supplier: string, images: string) => ({
    id, quotation_id: "q1", quotation_item_id: "item-" + id, supplier_name: supplier, qty: 1, status: "ordered",
    ordered_on: "2027-01-01", expected_on: "2027-01-20", created_at: "2027-01-01T09:00:00Z",
    quotations: { quotation_id: "DEMO-216", party_name: "Demo" },
    quotation_items: { description: "Cot " + id, item_image_url: images, fulfillment_route: "custom" },
  });
  mock.orders = [
    row("a", "ACP", "https://x.test/1.jpg\nhttps://x.test/2.jpg"),
    row("b", "ACP", "https://x.test/3.jpg"),
    row("c", "Other", "https://x.test/4.jpg"),
  ];
  mock.pdf.mockResolvedValue(new Blob(["%PDF-1.7"], { type: "application/pdf" }));
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL() { return "blob:one"; }
    static revokeObjectURL() {}
  });
  try {
    open("/admin/supplier-orders?tab=waiting");
    const block = await screen.findByRole("region", { name: "DEMO-216 · ACP" });
    expect([...block.querySelectorAll("img")].map(i => i.getAttribute("src"))).toEqual(["https://x.test/1.jpg", "https://x.test/3.jpg"]);
    fireEvent.click(within(block).getByRole("button", { name: /One PDF for ACP/ }));
    await screen.findByRole("link", { name: "Preview PDF" });
    const info = mock.pdf.mock.calls[0][0];
    expect(info.items.map((i: { description: string }) => i.description)).toEqual(["Cot a", "Cot b"]);
    expect(info.items[0].item_image_url).toContain("2.jpg");
  } finally {
    cleanup();
    vi.unstubAllGlobals();
  }
});
