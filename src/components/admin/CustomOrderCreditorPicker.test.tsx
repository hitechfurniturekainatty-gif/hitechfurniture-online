import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { CustomOrderCreditorPicker } from "./CustomOrderCreditorPicker";

const { list, register } = vi.hoisted(() => ({ list: vi.fn(), register: vi.fn() }));
vi.mock("@/lib/workCreditors", () => ({
  creditorKey: (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase(),
  loadWorkCreditors: list,
  registerWorkCreditor: register,
}));

const existing = { id: "existing", vendor_name: "Existing Workshop", work_phone: "5550101" };
const added = { id: "new", vendor_name: "New Workshop", work_phone: "5550102" };
beforeEach(() => {
  list.mockReset().mockResolvedValue([existing]);
  register.mockReset().mockResolvedValue(added);
});
afterEach(cleanup);

it("still selects a creditor from the existing list without creating one", async () => {
  const select = vi.fn();
  render(<CustomOrderCreditorPicker name="" onSelect={select} />);
  const input = screen.getByRole("combobox", { name: "Creditor" });
  await waitFor(() => expect(input).toBeEnabled());
  fireEvent.change(input, { target: { value: existing.vendor_name } });
  expect(select).toHaveBeenLastCalledWith(existing);
  expect(register).not.toHaveBeenCalled();
});

it("adds a creditor in the order and puts it into the same list and selection", async () => {
  const select = vi.fn();
  render(<CustomOrderCreditorPicker name="" onSelect={select} />);
  const add = screen.getByRole("button", { name: "Add creditor" });
  await waitFor(() => expect(add).toBeEnabled());
  const picker = screen.getByRole("combobox", { name: "Creditor" });
  fireEvent.change(picker, { target: { value: " New   Workshop " } });
  expect(select).toHaveBeenLastCalledWith(null);
  fireEvent.click(add);
  expect(screen.getByLabelText("New creditor name")).toHaveValue(" New   Workshop ");
  fireEvent.change(screen.getByLabelText("Phone (optional)"), { target: { value: added.work_phone } });
  fireEvent.click(screen.getByRole("button", { name: "Save creditor" }));
  expect(await screen.findByRole("status")).toHaveTextContent("New Workshop saved and selected.");
  expect(register).toHaveBeenCalledExactlyOnceWith("New Workshop", added.work_phone);
  expect(picker).toHaveValue(added.vendor_name);
  expect(select).toHaveBeenLastCalledWith(added);
  expect(picker.ownerDocument.querySelector("#job-supplier-options option[value='New Workshop']")).not.toBeNull();
});

it("keeps the order unassigned if save fails and lets staff retry", async () => {
  register.mockRejectedValueOnce(new Error("Could not save creditor."));
  const select = vi.fn();
  render(<CustomOrderCreditorPicker name="" onSelect={select} />);
  const add = screen.getByRole("button", { name: "Add creditor" });
  await waitFor(() => expect(add).toBeEnabled());
  fireEvent.click(add);
  fireEvent.change(screen.getByLabelText("New creditor name"), { target: { value: added.vendor_name } });
  fireEvent.click(screen.getByRole("button", { name: "Save creditor" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not save creditor.");
  expect(select).toHaveBeenLastCalledWith(null);
  fireEvent.click(screen.getByRole("button", { name: "Save creditor" }));
  expect(await screen.findByRole("status")).toHaveTextContent("saved and selected");
  expect(select).toHaveBeenLastCalledWith(added);
});
