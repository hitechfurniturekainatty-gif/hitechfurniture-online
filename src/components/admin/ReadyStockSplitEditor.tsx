import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Loader2, Save } from "lucide-react";
import { toast } from "@/hooks/use-toast";

export const ReadyStockSplitEditor = ({
  itemId,
  quantity,
  productId,
  onRouteChange,
}: {
  itemId: string;
  quantity: number;
  /** Catalog product of this line: lets staff take the free shop pieces and make only the rest. */
  productId?: string | null;
  onRouteChange?: (route: "ready_stock" | "custom", readyQty: number, decision: "ready_stock" | "custom") => void;
}) => {
  const [ready, setReady] = useState(0);
  const [decision, setDecision] = useState<"ready_stock" | "custom" | null>(null);
  const [draft, setDraft] = useState("0");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [free, setFree] = useState<number | null>(null);

  const load = async () => {
    if (!itemId || itemId.startsWith("tmp-")) return;
    setLoading(true);
    const db = supabase as any;
    const { data } = await db
      .from("quotation_items")
      .select("ready_stock_qty, stock_decision")
      .eq("id", itemId)
      .maybeSingle();
    const value = Number(data?.ready_stock_qty ?? 0);
    setReady(value);
    setDecision((data?.stock_decision as "ready_stock" | "custom" | null) ?? null);
    setDraft(String(value));
    if (productId) {
      const { data: fs } = await db.rpc("item_free_stock", { p_item_id: itemId });
      const row = Array.isArray(fs) ? fs[0] : null;
      setFree(row ? Number(row.free) : null);
    } else setFree(null);
    setLoading(false);
  };

  useEffect(() => {
    void load();
  }, [itemId, quantity, productId]);

  if (!itemId || itemId.startsWith("tmp-")) return null;
  if (loading) return <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />;

  const total = Math.max(0, Number(quantity) || 0);
  const pending = Math.max(0, total - ready);

  const persist = async (nextReady: number, nextDecision: "ready_stock" | "custom") => {
    const next = Math.max(0, Math.min(total, nextReady));
    const route: "ready_stock" | "custom" = next >= total ? "ready_stock" : "custom";
    setSaving(true);
    const db = supabase as any;
    const { error } = await db
      .from("quotation_items")
      .update({
        ready_stock_qty: next,
        fulfillment_route: route,
        stock_decision: nextDecision,
      })
      .eq("id", itemId);
    setSaving(false);

    if (error) {
      toast({ title: "Stock status update failed", description: error.message, variant: "destructive" });
      return;
    }

    setReady(next);
    setDecision(nextDecision);
    setDraft(String(next));
    onRouteChange?.(route, next, nextDecision);
    toast({
      title: nextDecision === "ready_stock" ? "Marked Ready Stock" : "Marked Customize",
      description: `Ready ${next} · Customize ${Math.max(0, total - next)}`,
    });
  };

  const save = async () => {
    const next = Math.max(0, Math.min(total, Number(draft) || 0));
    await persist(next, next >= total ? "ready_stock" : "custom");
  };

  return (
    <div className="inline-flex max-w-full flex-wrap items-center gap-1.5 rounded-md border border-primary/25 bg-primary/[0.025] px-2 py-1.5">
      <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Stock</span>

      <Button
        type="button"
        size="sm"
        variant={decision === "ready_stock" && ready >= total ? "default" : "outline"}
        className="h-7 px-2 text-[11px]"
        disabled={saving}
        onClick={() => void persist(total, "ready_stock")}
      >
        Ready
      </Button>

      <Button
        type="button"
        size="sm"
        variant={decision === "custom" ? "default" : "outline"}
        className="h-7 px-2 text-[11px]"
        disabled={saving}
        onClick={() => void persist(0, "custom")}
      >
        Customize
      </Button>

      {decision && (
        <span className="text-[10px] text-muted-foreground">
          {decision === "ready_stock"
            ? `Ready ${ready}/${total}`
            : `Ready ${ready} · Custom ${pending}`}
        </span>
      )}

      {free != null && (
        <span className={`text-[10px] font-medium ${free >= total ? "text-emerald-700" : free > 0 ? "text-amber-700" : "text-stone-600"}`}>
          Shop free: {free}
        </span>
      )}
      {free != null && free > 0 && free < total && !(decision === "custom" && ready === free) && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-7 border-amber-300 px-2 text-[11px]"
          disabled={saving}
          onClick={() => void persist(free, "custom")}
          title="Take the free pieces from the shop and give only the rest to a worker or supplier"
        >
          Use {free} from shop · make {total - free}
        </Button>
      )}

      {total > 1 && decision === "custom" && (
        <>
          <span className="ml-1 text-[10px] font-medium text-muted-foreground">Ready Qty</span>
          <Input
            type="number"
            min={0}
            max={total}
            step="1"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            className="h-7 w-16 px-2 text-xs"
            aria-label="Ready stock quantity"
          />
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="h-7 px-2 text-[11px]"
            onClick={() => void save()}
            disabled={saving}
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="mr-1 h-3.5 w-3.5" />}
            Save
          </Button>
        </>
      )}
    </div>
  );
};
