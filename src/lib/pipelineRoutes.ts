// Pipeline map (25 Dec 2026). The stages and arrows the admin "Pipeline map" page draws.
// Each arrow's on/off state lives in the pipeline_routes table; the database functions
// check the same keys, so turning an arrow off really switches that route off.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type NodeId =
  | "lead" | "check" | "quote" | "measure" | "lost" | "rejected" | "order"
  | "shop" | "creditor" | "billing" | "delivery" | "done" | "balance" | "review";

export type PipelineNode = {
  id: NodeId;
  num?: number;          // main stages are numbered 1..8
  title: string;         // short name on the picture
  ml: string;            // Malayalam line
  who: string;
  screen?: { label: string; to: string };
  what: string;          // what staff do here, in Malayalam
  x: number; y: number; w: number; h: number;
  side?: boolean;
};

export type RouteKey =
  | "sources_lead" | "lead_check" | "check_quote" | "lead_direct_quote" | "lead_lost"
  | "quote_measurement" | "measurement_quote" | "quote_reject" | "quote_order_advance"
  | "quote_order_no_advance" | "order_shop_stock" | "order_creditor" | "shop_billing"
  | "creditor_billing" | "order_jump" | "billing_delivery" | "order_deliver_unbilled"
  | "delivery_done" | "done_balance" | "done_review" | "bill_before_arrival" | "lead_measurement";

export type PipelineRoute = {
  key: RouteKey;
  from: NodeId;
  to: NodeId;
  label: string;        // short label drawn on the arrow
  how: string;          // where it happens in the app (button / screen)
  offMeans?: string;    // what turning it off does
  locked?: boolean;     // core arrow, cannot be removed
  defaultOn: boolean;
  // Hand-drawn path in the 360-wide picture (optional, else a straight line).
  path?: string;
  labelAt?: [number, number];
};

const W = 120, H = 50, SW = 96, SH = 40;
export const NODES: PipelineNode[] = [
  { id: "lead", num: 1, title: "Lead വരുന്നു", ml: "എല്ലാ വഴിയിൽ നിന്നും", who: "Salesman", screen: { label: "Leads & Follow-up", to: "/admin/leads" }, what: "Lead തനിയെ വരും, അല്ലെങ്കിൽ + Walk-in / + Phone call വഴി ചേർക്കും. Salesman-നും അടുത്ത call സമയവും കിട്ടും.", x: 180, y: 36, w: W, h: H },
  { id: "check", num: 2, title: "Check round", ml: "Salesman വിളിച്ച് ഉറപ്പിക്കുന്നു", who: "Salesman", screen: { label: "Leads & Follow-up", to: "/admin/leads" }, what: "Customer-നെ വിളിച്ച് ആവശ്യം, size, budget ചോദിക്കുക. താല്പര്യമുണ്ട് / Quotation ചോദിച്ചു എന്ന് രേഖപ്പെടുത്തിയാൽ മാത്രം quotation-ലേക്ക് പോകും. ഇത് staff ചെയ്യുന്നതാണ്, bot അല്ല.", x: 180, y: 132, w: W, h: H },
  { id: "lost", title: "Lost", ml: "വേണ്ട എന്ന് പറഞ്ഞു", who: "Salesman", what: "കാരണം തിരഞ്ഞെടുത്ത് Lost ആക്കുക. Data delete ആകില്ല.", x: 44, y: 132, w: SW - 24, h: SH, side: true },
  { id: "quote", num: 3, title: "Quotation", ml: "Items, വില, PDF", who: "Salesman", screen: { label: "Quotations & Orders", to: "/admin/quotations" }, what: "Items ചേർത്ത് Save, Share / Export വഴി customer-ന് അയക്കുക (send അമർത്തുന്നത് staff).", x: 180, y: 234, w: W, h: H },
  { id: "measure", title: "Measurement", ml: "അളവ് എടുക്കൽ", who: "Measurement staff", screen: { label: "Measurement Tasks", to: "/admin/measurement-tasks" }, what: "Order actions → Assign measurement. അളവ് submit ചെയ്താൽ quotation-ലേക്ക് തിരിച്ച് വരും.", x: 316, y: 234, w: SW - 24, h: SH, side: true },
  { id: "rejected", title: "Rejected", ml: "Quotation റദ്ദാക്കി", who: "Salesman / Office", what: "Order actions → Reject quotation.", x: 44, y: 234, w: SW - 24, h: SH, side: true },
  { id: "order", num: 4, title: "Order confirm", ml: "Order ഉറപ്പായി", who: "Salesman / Office", screen: { label: "Order Board", to: "/admin/order-board" }, what: "Confirm & Convert to Order. Delivery date ഇടുക. കടയിൽ stock ഉള്ള item shop stock-ലേക്ക്. Catalog-ൽ ഇല്ലാത്ത (CUSTOM) item, കടയിൽ ഇല്ലാത്ത item എപ്പോഴും creditor-ലേക്ക്.", x: 180, y: 350, w: W, h: H },
  { id: "shop", num: 5, title: "Shop stock", ml: "കടയിലെ stock മാറ്റിവെക്കും", who: "Office", screen: { label: "Order Board", to: "/admin/order-board" }, what: "കടയിലുള്ള item ഈ customer-ന് hold ചെയ്യും. വേറെ ആർക്കും വിൽക്കില്ല.", x: 96, y: 458, w: SW + 14, h: H },
  { id: "creditor", num: 5, title: "Creditor പണി", ml: "Supplier / maker ഉണ്ടാക്കുന്നു", who: "Office / Purchase", screen: { label: "Supplier Orders · By creditor", to: "/admin/supplier-orders?tab=creditor" }, what: "Hitech ഒന്നും ഉണ്ടാക്കുന്നില്ല: കടയിൽ ഇല്ലാത്തതെല്ലാം creditor-ക്ക് കൊടുക്കും. Assign job · Creditor, due date customer തീയതിക്ക് 2 ദിവസം മുമ്പ്. എത്തേണ്ട തീയതിക്ക് 2 ദിവസം മുമ്പും അന്നും staff-ന് reminder വരും. PDF / WhatsApp അയച്ച ശേഷം By creditor-ൽ ‘Details അയച്ചു’ tick ചെയ്യണം; tick ഇല്ലെങ്കിൽ എല്ലാ ദിവസവും രാവിലെ staff-ന് alert വരും. By creditor-ൽ ആ creditor-ന്റെ എല്ലാ items-ഉം quotation തിരിച്ച് കാണാം: Call, WhatsApp reminder (staff send), Order PDF. വന്നാൽ Received / Arrived. Arrived ആകും വരെ order ഈ stage-ൽ നിൽക്കും.", x: 258, y: 458, w: SW + 10, h: H },
  { id: "billing", num: 6, title: "Billing", ml: "Output Books-ൽ ബിൽ", who: "Billing / Accounts", screen: { label: "Billing", to: "/admin/billing" }, what: "Ready to bill → Bill sheet → Output Books-ൽ ബിൽ → Billed.", x: 180, y: 566, w: W, h: H },
  { id: "delivery", num: 7, title: "Delivery", ml: "Loading, vehicle, deliver", who: "Warehouse / Delivery team", screen: { label: "Delivery", to: "/admin/delivery" }, what: "Loading sheet, Assign vehicle & dispatch, My Trips-ൽ ഓരോ item tick, പണം എഴുതുക. എത്താത്ത item deliver ചെയ്യാൻ പറ്റില്ല.", x: 180, y: 674, w: W, h: H },
  { id: "done", num: 8, title: "Delivered", ml: "Delivery കഴിഞ്ഞു", who: "Accounts / Salesman", screen: { label: "Delivery Collections", to: "/admin/collections" }, what: "Driver വാങ്ങിയ പണം Verify ചെയ്യുക. ബാക്കി ഉണ്ടെങ്കിൽ promise date-ന് follow-up.", x: 180, y: 782, w: W, h: H },
  { id: "balance", title: "ബാക്കി പണം", ml: "Promise date follow-up", who: "Salesman", screen: { label: "Balance Follow-up", to: "/admin/balance-followup" }, what: "Promise date My Diary-യിൽ വരും. ഓർമ്മപ്പെടുത്തൽ staff-ന് മാത്രം.", x: 60, y: 876, w: SW + 4, h: SH, side: true },
  { id: "review", title: "Review", ml: "Google review ചോദിക്കൽ", who: "Office", screen: { label: "Customer Feedback", to: "/admin/feedback" }, what: "Delivery കഴിഞ്ഞ് പിറ്റേന്ന് staff-ന് reminder വരും. WhatsApp തുറക്കും, send അമർത്തുന്നത് staff.", x: 300, y: 876, w: SW + 4, h: SH, side: true },
];

export const ROUTES: PipelineRoute[] = [
  { key: "lead_check", from: "lead", to: "check", label: "വിളിക്കുക", how: "Lead തുറന്ന് Call, പിന്നെ call-ന്റെ ഫലം രേഖപ്പെടുത്തുക", locked: true, defaultOn: true },
  { key: "check_quote", from: "check", to: "quote", label: "Confirm / Advance", how: "Leads → Confirm · Quotation-ലേക്ക് (customer confirm ചെയ്തു / advance കിട്ടി)", locked: true, defaultOn: true },
  { key: "lead_measurement", from: "check", to: "measure", label: "അളവ്", labelAt: [300, 172], how: "Leads → Measurement (lead ഇവിടെ തന്നെ നിൽക്കും, അളവ് കിട്ടിയാൽ lead-ൽ വരും)", offMeans: "Off ആണെങ്കിൽ Leads-ൽ Measurement button ഉണ്ടാകില്ല; quotation-ൽ നിന്ന് മാത്രം.", defaultOn: true, path: "M240 142 C 300 150, 316 180, 316 214" },
  { key: "lead_direct_quote", from: "lead", to: "quote", label: "check ഇല്ലാതെ", how: "Lead → Convert to quotation, വിളിച്ച് ഉറപ്പിക്കാതെ നേരിട്ട്", offMeans: "Off ആണെങ്കിൽ check round കഴിയാതെ quotation ഉണ്ടാക്കാൻ പറ്റില്ല.", defaultOn: false, path: "M240 36 C 352 36, 352 234, 240 234", labelAt: [312, 126] },
  { key: "lead_lost", from: "check", to: "lost", label: "വേണ്ട", labelAt: [100, 126], how: "Lead form-ൽ Status: Lost, കാരണം തിരഞ്ഞെടുക്കുക", locked: true, defaultOn: true },
  { key: "quote_measurement", from: "quote", to: "measure", label: "അളവ്", labelAt: [260, 228], how: "Quotation → Order actions → Assign measurement", offMeans: "Off ആണെങ്കിൽ Assign measurement button ഉണ്ടാകില്ല.", defaultOn: true },
  { key: "measurement_quote", from: "measure", to: "quote", label: "", how: "Measurement staff → Submit for pricing", locked: true, defaultOn: true, path: "M280 248 L 240 248" },
  { key: "quote_reject", from: "quote", to: "rejected", label: "വേണ്ട", labelAt: [100, 228], how: "Quotation → Order actions → Reject quotation", offMeans: "Off ആണെങ്കിൽ Reject button ഉണ്ടാകില്ല.", defaultOn: true },
  { key: "quote_order_advance", from: "quote", to: "order", label: "Advance", how: "Advance Received എഴുതി Confirm & Convert to Order", offMeans: "Off ആണെങ്കിൽ advance ഉള്ള quotation confirm ചെയ്യാൻ പറ്റില്ല.", defaultOn: true, path: "M162 259 L 162 325", labelAt: [128, 294] },
  { key: "quote_order_no_advance", from: "quote", to: "order", label: "Advance ഇല്ലാതെ", how: "Advance ഇല്ലാതെ Confirm & Convert to Order", offMeans: "Off ആണെങ്കിൽ advance എഴുതിയ ശേഷം മാത്രം order confirm ആകും.", defaultOn: true, path: "M198 259 L 198 325", labelAt: [246, 294] },
  { key: "order_shop_stock", from: "order", to: "shop", label: "stock ഉണ്ട്", how: "Confirm ചെയ്യുമ്പോൾ കടയിലെ stock തനിയെ hold ആകും", locked: true, defaultOn: true },
  { key: "order_creditor", from: "order", to: "creditor", label: "ഉണ്ടാക്കണം", how: "Quotation → Assign job · Creditor", offMeans: "Off ആണെങ്കിൽ Assign job button ഉണ്ടാകില്ല, creditor-ക്ക് പണി കൊടുക്കാൻ പറ്റില്ല.", defaultOn: true },
  { key: "shop_billing", from: "shop", to: "billing", label: "", how: "എല്ലാ items-ഉം ready ആയാൽ Billing-ൽ Ready to bill", locked: true, defaultOn: true },
  { key: "creditor_billing", from: "creditor", to: "billing", label: "Arrived", how: "Incoming items → Arrived", locked: true, defaultOn: true },
  { key: "order_jump", from: "order", to: "delivery", label: "Move order to", how: "Quotation → Order actions → Move order to Production / Warehouse / Logistics", offMeans: "Off ആണെങ്കിൽ ഒരു stage ചാടി കടക്കാൻ പറ്റില്ല.", defaultOn: true, path: "M240 350 C 362 350, 362 674, 240 674", labelAt: [322, 528] },
  { key: "bill_before_arrival", from: "creditor", to: "billing", label: "എത്തും മുമ്പ് ബിൽ", how: "Creditor സാധനം എത്തിക്കും മുമ്പ് Billing-ൽ Billed", offMeans: "Off ആണെങ്കിൽ എല്ലാ items-ഉം Arrived ആയ ശേഷം മാത്രം ബിൽ.", defaultOn: false, path: "M300 483 C 318 540, 280 566, 240 572", labelAt: [312, 540] },
  { key: "billing_delivery", from: "billing", to: "delivery", label: "Billed", how: "Billing → Billed", locked: true, defaultOn: true },
  { key: "order_deliver_unbilled", from: "shop", to: "delivery", label: "ബിൽ ഇല്ലാതെ", how: "ബിൽ ചെയ്യാതെ Mark delivered / My Trips", offMeans: "Off ആണെങ്കിൽ Billed ആയ order മാത്രം delivered ആക്കാം.", defaultOn: true, path: "M56 483 C 18 570, 48 674, 120 674", labelAt: [38, 604] },
  { key: "delivery_done", from: "delivery", to: "done", label: "Delivered", how: "My Trips / Mark delivered", locked: true, defaultOn: true },
  { key: "done_balance", from: "done", to: "balance", label: "ബാക്കി", how: "Promise date എഴുതിയാൽ follow-up തനിയെ", locked: true, defaultOn: true },
  { key: "done_review", from: "done", to: "review", label: "Review", how: "പിറ്റേന്ന് 11 മണിക്ക് staff-ന് review reminder", offMeans: "Off ആണെങ്കിൽ review reminder വരില്ല.", defaultOn: true },
];

export const SOURCES_NOTE = "Output Books quotation, Website enquiry form, Meta lead-form, Walk-in, Phone call: എല്ലാം ആദ്യം Leads-ൽ വരും, നേരെ Quotations-ലേക്ക് പോകില്ല. Instagram / Facebook / WhatsApp-ൽ വെറുതെ chat ചെയ്താൽ lead ആകില്ല; customer phone number തന്ന് enquiry form fill ചെയ്താൽ lead ആകും.";

export const nodeById = (id: NodeId) => NODES.find((n) => n.id === id)!;

/** Straight line between two boxes, from the edge of one to the edge of the other. */
export function edgePath(r: PipelineRoute): string {
  if (r.path) return r.path;
  const a = nodeById(r.from), b = nodeById(r.to);
  const dx = b.x - a.x, dy = b.y - a.y;
  const clip = (n: PipelineNode, ux: number, uy: number) => {
    const tx = ux === 0 ? Infinity : (n.w / 2) / Math.abs(ux);
    const ty = uy === 0 ? Infinity : (n.h / 2) / Math.abs(uy);
    const t = Math.min(tx, ty);
    return [n.x + ux * t, n.y + uy * t];
  };
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len, uy = dy / len;
  const [x1, y1] = clip(a, ux, uy);
  const [x2, y2] = clip(b, -ux, -uy);
  return `M${x1.toFixed(1)} ${y1.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}

export function edgeLabelAt(r: PipelineRoute): [number, number] {
  if (r.labelAt) return r.labelAt;
  const a = nodeById(r.from), b = nodeById(r.to);
  return [(a.x + b.x) / 2, (a.y + b.y) / 2];
}

export type RouteState = Record<string, boolean>;

/** Live on/off state of every arrow. Falls back to each arrow's default while loading. */
export function usePipelineRoutes() {
  const client = useQueryClient();
  const q = useQuery({
    queryKey: ["pipeline_routes"],
    staleTime: 60_000,
    queryFn: async () => {
      const r = await (supabase as any).from("pipeline_routes").select("key,enabled");
      if (r.error) throw r.error;
      return Object.fromEntries((r.data ?? []).map((x: { key: string; enabled: boolean }) => [x.key, x.enabled])) as RouteState;
    },
  });
  const isOn = (key: RouteKey) => {
    const v = q.data?.[key];
    if (typeof v === "boolean") return v;
    return ROUTES.find((r) => r.key === key)?.defaultOn ?? true;
  };
  const refresh = () => client.invalidateQueries({ queryKey: ["pipeline_routes"] });
  return { isOn, loading: q.isLoading, error: q.error as Error | null, refresh };
}

/** Plain-language reason for the database's route errors. */
export function routeErrorText(code: string | undefined | null): string | null {
  switch (code) {
    case "check_round_needed": return "ആദ്യം check round: customer-നെ വിളിച്ച് 'താല്പര്യമുണ്ട്' അല്ലെങ്കിൽ 'Quotation ചോദിച്ചു' എന്ന് രേഖപ്പെടുത്തുക.";
    case "advance_required": return "Advance ഇല്ലാതെ order confirm ചെയ്യുന്ന വഴി Pipeline map-ൽ off ആണ്. Advance Received എഴുതി Save ചെയ്ത ശേഷം confirm ചെയ്യുക.";
    case "route_off_advance": return "Advance ഉള്ള order confirm ചെയ്യുന്ന വഴി Pipeline map-ൽ off ആണ്.";
    default: return null;
  }
}

/** The dashboard ring: each numbered stage as a hub, with the real steps staff do there. */
export type Hub = { id: NodeId; code: string; color: string; steps: string[]; sides: NodeId[] };
export const HUBS: Hub[] = [
  { id: "lead", code: "01", color: "#e07a8a", sides: [], steps: ["Website enquiry form", "Instagram DM", "Facebook Messenger", "Meta lead-form ad", "WhatsApp", "+ Walk-in", "+ Phone call", "Salesman തനിയെ", "അടുത്ത call സമയം"] },
  { id: "check", code: "02", color: "#e5a55a", sides: ["lost"], steps: ["Call", "Call ഫലം രേഖപ്പെടുത്തുക", "Budget catalogue അയക്കുക", "Follow-up തീയതി", "Lost, കാരണം സഹിതം"] },
  { id: "quote", code: "03", color: "#d8c25a", sides: ["measure", "rejected"], steps: ["From catalog", "Custom item", "Assign measurement", "Save", "PDF / JPG / Link", "WhatsApp (staff send)", "Follow-up"] },
  { id: "order", code: "04", color: "#6fbf8e", sides: [], steps: ["Advance Received", "Confirm & Convert to Order", "Delivery date", "Stock check", "Order Board"] },
  { id: "shop", code: "5A", color: "#5fb3b3", sides: [], steps: ["Stock hold", "Free stock കുറയും", "Part stock"] },
  { id: "creditor", code: "5B", color: "#6aa3d8", sides: [], steps: ["Assign job · Creditor", "Due date (2 ദിവസം മുമ്പ്)", "Work PDF download / share", "Details അയച്ചു ✓ tick", "2 ദിവസം മുമ്പും അന്നും staff-ന് alert", "Call / WhatsApp reminder", "Follow-up / date", "Arrived", "Arrived ആയാൽ മാത്രം ബിൽ, delivery"] },
  { id: "billing", code: "06", color: "#8f8fe0", sides: [], steps: ["Ready to bill", "Bill sheet", "Output Books ബിൽ", "Billed"] },
  { id: "delivery", code: "07", color: "#b88ad8", sides: [], steps: ["Delivery calendar", "Loading sheet", "Assign vehicle & dispatch", "My Trips tick", "Cash / UPI", "Promise date"] },
  { id: "done", code: "08", color: "#d88ab3", sides: ["balance", "review"], steps: ["Verify cash / UPI", "Balance follow-up", "Review reminder", "Service & Complaints"] },
];
