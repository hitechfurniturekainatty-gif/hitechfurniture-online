import { supabase } from "@/integrations/supabase/client";

// New RPCs pending the next generated database types update.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const paymentsDb = supabase as any;
export const paymentMethods: Record<string, string> = { cash: "Cash", upi: "UPI", bank: "Bank Transfer" };
export type QuotationPayment = { id: string; amount: number; payment_method: string; reference_no: string | null; payer_name: string | null; received_at: string };

export function readQuotationBalances(ids: string[]) {
  return paymentsDb.rpc("quotation_collection_balances", { p_ids: ids });
}
