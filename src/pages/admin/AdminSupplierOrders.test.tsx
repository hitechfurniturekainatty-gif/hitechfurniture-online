import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const mock = vi.hoisted(() => ({
  orders: [] as Array<Record<string, unknown>>,
  insert: vi.fn(),
  update: vi.fn(),
  register: vi.fn(),
  directory: vi.fn(),
  supplierWrites: [] as Array<Record<string, unknown>>,
}));
vi.mock("@/components/admin/AdminShell", () => ({ AdminShell: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/lib/workCreditors", async importOriginal => {
  const actual = await importOriginal<typeof import("@/lib/workCreditors")>();
  return { ...actual, registerWorkCreditor: mock.register, loadWorkCreditors: mock.directory };
});
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async () => ({ data: [], error: null }),
    from: (table: string) => {
      if (table !== "supplier_orders") throw new Error("Unexpected table: " + table);
      const query = {
        select: () => query,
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
  expect(screen.getByText("0 waiting")).toBeInTheDocument();
  expect(screen.getByText("1 received")).toBeInTheDocument();
  fireEvent.click(screen.getByText("Received items (1)"));
  expect(screen.getByText(/Custom headboard/)).toHaveTextContent("Fixture customer");
  await screen.getByRole("tab", { name: "Arrived (1)" }).focus();
  fireEvent.keyDown(screen.getByRole("tab", { name: "Arrived (1)" }), { key: "Enter" });
  expect(await screen.findByText(/Arrived .* from Fixture Workshop/)).toBeInTheDocument();
  expect(mock.supplierWrites).toEqual([{ status: "received" }]);
});
