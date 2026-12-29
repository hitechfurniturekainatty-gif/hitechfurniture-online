import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/hooks/use-toast";
import { ArrowDownToLine, ArrowRightLeft, ChevronDown, ChevronUp, GripVertical, Loader2, Package, Search, X } from "lucide-react";
import { DndContext, closestCenter, pointerWithin, MouseSensor, TouchSensor, KeyboardSensor, useSensor, useSensors, type CollisionDetection, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, rectSortingStrategy, sortableKeyboardCoordinates, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

export type ReorderItem = {
  id: string; product_name: string; product_code: string; cover_url?: string | null;
  kind?: "product" | "variant" | "variant_stock" | "bundle";
  color_label?: string | null; color_hex?: string | null; stock?: number;
  location_id?: string | null; floor_display_order?: number;
  /** Colour/variant the row belongs to, so a moved colour merges into the same colour already here. */
  variant_id?: string | null;
  /** Where the item stands now, shown in "bring here" search results. */
  location_text?: string | null;
};
export type LocationOption = {
  id: string; building: string; floor: string; section: string | null; part?: string | null;
};
const label = (l: LocationOption) => [l.building, l.floor, ...new Set([l.section, l.part].filter(Boolean))].join(" / ");
const key = (i: ReorderItem) => (i.kind || "product") + ":" + i.id;
const payload = (i: ReorderItem) => ({ id: i.id, kind: i.kind || "product", location_id: i.location_id, floor_display_order: i.floor_display_order || 0 });
type FloorRpc = { rpc(name: "save_staff_floor", args: { p_request_id: string; p_action: "arrange" | "move"; p_items: ReturnType<typeof payload>[]; p_location: string | null }): PromiseLike<{ error: { message: string } | null }> };
/** Lower-case and drop spaces, dashes and dots, so "acp-59", "ACP 59" and "acp59" all match the label ACP59. */
const norm = (s?: string | null) => (s || "").toLowerCase().replace(/[\s\-_/.]+/g, "");
/** Rank an item for a typed code or name: exact code, code start, code part, all words in name/colour, else no match. */
export function searchScore(i: ReorderItem, query: string): number {
  const q = norm(query);
  if (!q) return -1;
  const code = norm(i.product_code);
  if (code && code === q) return 0;
  if (code && code.startsWith(q)) return 1;
  if (code && code.includes(q)) return 2;
  const text = [i.product_name, i.color_label, i.product_code].filter(Boolean).join(" ").toLowerCase();
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length && words.every(w => text.includes(w))) return 3;
  if (norm(text).includes(q)) return 4;
  return -1;
}
const gridCollision: CollisionDetection = args => args.pointerCoordinates ? pointerWithin(args) : closestCenter(args);

/** Turn a typed place number into a list index: 1-based, kept inside the list; null when nothing usable was typed. */
export function targetIndex(typed: string, count: number): number | null {
  const n = parseInt(typed.replace(/\D/g, ""), 10);
  if (!Number.isFinite(n) || count < 1) return null;
  return Math.min(Math.max(n, 1), count) - 1;
}

/** The item's place number; type another number and press Enter or Done to jump the item there. */
function PositionBox({ index, count, name, disabled, onMoveTo }: {
  index: number; count: number; name: string; disabled: boolean; onMoveTo: (to: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const skipBlur = useRef(false);
  const commit = () => {
    const typed = draft;
    setDraft(null);
    if (typed === null) return;
    const to = targetIndex(typed, count);
    if (to !== null && to !== index) onMoveTo(to);
  };
  return (
    <input type="text" inputMode="numeric" pattern="[0-9]*" enterKeyHint="done" autoComplete="off" maxLength={5}
      value={draft ?? String(index + 1)} disabled={disabled}
      aria-label={"Position of " + name + ", type a number to move it there"} title="Type a number and press Enter to move here"
      onFocus={e => { setDraft(String(index + 1)); e.currentTarget.select(); }}
      onChange={e => setDraft(e.target.value.replace(/\D/g, ""))}
      onKeyDown={e => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Enter") { e.preventDefault(); commit(); skipBlur.current = true; e.currentTarget.blur(); }
        else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setDraft(null); skipBlur.current = true; e.currentTarget.blur(); }
      }}
      onBlur={() => { if (skipBlur.current) { skipBlur.current = false; return; } commit(); }}
      className="h-10 w-11 shrink-0 rounded-md border border-stone-300 bg-white px-0.5 text-center text-[14px] font-medium tabular-nums text-stone-800 focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-500 disabled:border-transparent disabled:bg-transparent" />
  );
}

function Tile({ item, index, count, selecting, selected, onToggle, onMove, onMoveTo, disabled, flash }: {
  item: ReorderItem; index: number; count: number; selecting: boolean; selected: boolean;
  onToggle: () => void; onMove: (delta: number) => void; onMoveTo: (to: number) => void; disabled: boolean; flash: boolean;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: key(item), disabled: disabled || selecting });
  const caption = item.product_code + (item.color_label ? " · " + item.color_label : "");
  const name = item.product_name + (caption ? " (" + caption + ")" : "");
  const box = useRef<HTMLLIElement | null>(null);
  useEffect(() => { if (flash) box.current?.scrollIntoView?.({ block: "center", behavior: "smooth" }); }, [flash]);
  const control = "flex h-10 w-9 shrink-0 items-center justify-center rounded-md text-stone-800 hover:bg-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber-600 disabled:opacity-30";
  return (
    <li ref={node => { setNodeRef(node); box.current = node; }} style={{ transform: CSS.Translate.toString(transform), transition, zIndex: isDragging ? 1 : undefined }}
      className={"relative flex min-h-[3.5rem] min-w-0 items-center gap-2 rounded-lg border bg-white py-1 pl-1.5 pr-1 transition-shadow " + (isDragging ? "border-amber-500 shadow-lg" : selected ? "border-amber-500 bg-amber-50" : flash ? "border-amber-500 ring-2 ring-amber-400" : "border-stone-200")}>
      {/* Left: the item itself, photo and name as large as the row allows. */}
      <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-md bg-stone-100 text-stone-400">
        {item.cover_url ? <img src={item.cover_url} alt="" loading="lazy" decoding="async" className="h-full w-full object-contain" /> : <Package aria-hidden="true" className="h-5 w-5" />}
      </div>
      <div className="min-w-0 flex-1" title={name}>
        <p className="line-clamp-2 break-words text-[13px] font-semibold leading-tight text-stone-900">{item.product_name}</p>
        <p className="truncate text-xs leading-tight text-stone-600">{caption}</p>
      </div>
      {/* Right: every control together, place number, drag handle, up and down. */}
      {selecting ? (
        <div className="flex shrink-0 items-center gap-1">
          <span className="w-9 text-center text-[13px] tabular-nums text-stone-600">{index + 1}</span>
          <label className="flex h-10 cursor-pointer items-center gap-1.5 px-1.5 text-xs">
            <Checkbox checked={selected} onCheckedChange={onToggle} disabled={disabled} aria-label={"Select " + name} />
            <span className="hidden sm:inline">{selected ? "Selected" : "Select"}</span>
          </label>
        </div>
      ) : (
        <div className="flex shrink-0 items-center gap-0.5 rounded-lg border border-stone-200 bg-stone-50 p-0.5">
          <PositionBox index={index} count={count} name={name} disabled={disabled} onMoveTo={onMoveTo} />
          <button ref={setActivatorNodeRef} type="button" disabled={disabled} {...attributes} {...listeners}
            className={control + " touch-none select-none cursor-grab bg-amber-100 text-amber-900 [-webkit-touch-callout:none] active:cursor-grabbing active:bg-amber-200"}
            aria-label={"Drag " + name} title="Hold and drag to move">
            <GripVertical aria-hidden="true" className="h-5 w-5" />
          </button>
          <button type="button" className={control} disabled={disabled || index === 0} aria-label={"Move " + name + " earlier"} onClick={() => onMove(-1)}>
            <ChevronUp aria-hidden="true" className="h-5 w-5" />
          </button>
          <button type="button" className={control} disabled={disabled || index === count - 1} aria-label={"Move " + name + " later"} onClick={() => onMove(1)}>
            <ChevronDown aria-hidden="true" className="h-5 w-5" />
          </button>
        </div>
      )}
    </li>
  );
}

export function FloorReorderDialog({ open, onOpenChange, locationLabel, items: initialItems, onSaved, allLocations = [], targetLocationId = null, searchItems = [] }: {
  open: boolean; onOpenChange: (open: boolean) => void; locationLabel: string;
  items: ReorderItem[]; onSaved: () => void; allLocations?: LocationOption[];
  /** The section being arranged; with searchItems it turns on "find by barcode / name and bring here". */
  targetLocationId?: string | null; searchItems?: ReorderItem[];
}) {
  const [items, setItems] = useState<ReorderItem[]>([]);
  const [movingLocation, setMovingLocation] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [target, setTarget] = useState("");
  const [saving, setSaving] = useState(false);
  const [hydrating, setHydrating] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const [flash, setFlash] = useState<string | null>(null);
  const token = useRef("");
  const lock = useRef(false);
  const initialRef = useRef(initialItems);
  initialRef.current = initialItems;
  const [query, setQuery] = useState("");
  const [pool, setPool] = useState<ReorderItem[]>([]);
  const [bringing, setBringing] = useState<string | null>(null);
  const brought = useRef(false);
  const poolRef = useRef(searchItems);
  poolRef.current = searchItems;
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setSelected(new Set()); setTarget(""); setMovingLocation(false); setAnnouncement(""); setFlash(null);
    setQuery(""); setPool(poolRef.current); setBringing(null); brought.current = false;
    token.current = crypto.randomUUID();
    const rows = initialRef.current;
    if (rows.every(i => i.location_id !== undefined)) {
      setHydrating(false); setItems(rows); return;
    }
    // Resolve persisted positions for callers supplying IDs only.
    setHydrating(true);
    Promise.all(rows.map(async i => {
      const table = i.kind === "variant_stock" ? "product_variant_stock" : i.kind === "variant" ? "product_variants" : i.kind === "bundle" ? "product_bundles" : "products";
      const { data, error } = await supabase.from(table).select("location_id,floor_display_order").eq("id", i.id).single();
      if (error) throw error;
      return { ...i, ...data };
    })).then(next => { if (!cancelled) setItems(next); })
      .catch((error: Error) => { if (!cancelled) { setItems([]); toast({ title: "Could not load positions", description: error.message, variant: "destructive" }); } })
      .finally(() => { if (!cancelled) setHydrating(false); });
    return () => { cancelled = true; };
  }, [open]);

  const canBring = !!targetLocationId && pool.length > 0;
  const results = useMemo(() => {
    if (!canBring || !query.trim()) return [];
    const here = new Set(items.map(key));
    const rows = [
      ...items.map(i => ({ item: i, here: true, score: searchScore(i, query) })),
      ...pool.filter(i => !here.has(key(i))).map(i => ({ item: i, here: false, score: searchScore(i, query) })),
    ].filter(r => r.score >= 0);
    return rows.sort((a, b) => a.score - b.score || Number(a.here) - Number(b.here)
      || (b.item.stock || 0) - (a.item.stock || 0) || a.item.product_name.localeCompare(b.item.product_name)).slice(0, 20);
  }, [canBring, query, items, pool]);
  const close = (next: boolean) => {
    if (lock.current) return;
    onOpenChange(next);
    // Items brought in are already saved in their new section; refresh the page behind the dialog.
    if (!next && brought.current) { brought.current = false; onSaved(); }
  };
  const bring = async (i: ReorderItem) => {
    if (lock.current || hydrating || !targetLocationId) return;
    lock.current = true; setBringing(key(i));
    try {
      const { error } = await (supabase as unknown as FloorRpc).rpc("save_staff_floor", { p_request_id: crypto.randomUUID(), p_action: "move", p_items: [payload(i)], p_location: targetLocationId });
      if (error) throw error;
      brought.current = true;
      setPool(current => current.filter(p => key(p) !== key(i)));
      setItems(current => {
        // The same colour already here: the database adds the quantity to that row instead of a second one.
        const twin = i.kind === "variant_stock" && i.variant_id ? current.find(c => c.kind === "variant_stock" && c.variant_id === i.variant_id) : undefined;
        if (twin) return current.map(c => c === twin ? { ...c, stock: (c.stock || 0) + (i.stock || 0) } : c);
        return [...current, { ...i, location_id: targetLocationId, floor_display_order: 0, location_text: null }];
      });
      token.current = crypto.randomUUID();
      setQuery("");
      setAnnouncement(i.product_name + " brought to this section");
      toast({ title: "Brought here: " + i.product_name + " (" + i.product_code + ")", description: "It is at the end of the list. Move it to its place and tap Save Arrangement." });
    } catch (error) {
      toast({ title: "Could not bring the item here", description: error instanceof Error ? error.message :
        (error as { message?: string } | null)?.message, variant: "destructive" });
    } finally {
      lock.current = false; setBringing(null);
    }
  };
  const onSearchKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    e.preventDefault();
    // A barcode scanner types the code and presses Enter: bring a single exact match straight away.
    const away = results.filter(r => !r.here);
    const exact = away.filter(r => r.score === 0);
    const pick = exact.length === 1 && !results.some(r => r.here && r.score === 0) ? exact[0] : results.length === 1 && !results[0].here ? results[0] : null;
    if (pick) void bring(pick.item);
  };

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const move = (from: number, to: number) => {
    if (lock.current || movingLocation || from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) return;
    setItems(current => arrayMove(current, from, to));
    setAnnouncement(items[from].product_name + " moved to position " + (to + 1) + " of " + items.length);
    token.current = crypto.randomUUID();
  };
  /** Typed place number: jump the item straight there and keep it in view, lit up for a moment. */
  const jump = (from: number, to: number) => {
    if (lock.current || movingLocation || from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) return;
    move(from, to);
    setFlash(key(items[from]));
  };
  useEffect(() => {
    if (!flash) return;
    const timer = window.setTimeout(() => setFlash(null), 2000);
    return () => window.clearTimeout(timer);
  }, [flash]);
  const drag = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    move(items.findIndex(i => key(i) === active.id), items.findIndex(i => key(i) === over.id));
  };
  const openMove = () => {
    setMovingLocation(active => !active);
    setSelected(new Set()); setTarget("");
    token.current = crypto.randomUUID();
  };
  const execute = async (action: "arrange" | "move") => {
    if (lock.current || hydrating) return;
    const chosen = action === "move" ? items.filter(i => selected.has(key(i))) : items;
    if (!chosen.length || (action === "move" && !target)) return;
    if (action === "arrange" && (new Set(chosen.map(i => i.location_id)).size !== 1 || !chosen[0].location_id)) {
      toast({ title: "Choose one section to arrange", variant: "destructive" });
      return;
    }
    lock.current = true; setSaving(true);
    try {
      const { error } = await (supabase as unknown as FloorRpc).rpc("save_staff_floor", { p_request_id: token.current, p_action: action, p_items: chosen.map(payload), p_location: action === "move" ? target : null });
      if (error) throw error;
      toast({ title: action === "arrange" ? "Display order saved" : "Items moved", description: action === "arrange" ? "All staff will see this sequence." : "Total stock is unchanged." });
      onOpenChange(false); onSaved();
    } catch (error) {
      toast({ title: "Could not save changes", description: error instanceof Error ? error.message :
        (error as { message?: string } | null)?.message, variant: "destructive" });
    } finally {
      lock.current = false; setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="flex h-[96dvh] w-[calc(100vw-0.5rem)] max-w-2xl flex-col md:max-w-4xl gap-2 overflow-hidden rounded-xl p-2.5 sm:h-[88dvh] sm:gap-3 sm:p-4" closeClassName="right-3 top-3">
        <DialogHeader className="shrink-0 space-y-1 pr-8 text-left">
          <DialogTitle>Arrange Display</DialogTitle>
          <DialogDescription className="truncate text-xs" title={locationLabel}>{locationLabel} · {items.length} items</DialogDescription>
        </DialogHeader>
        {canBring && !movingLocation && <div className="shrink-0 space-y-1.5">
          <div className="relative">
            <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input type="search" value={query} onChange={e => setQuery(e.target.value)} onKeyDown={onSearchKey} disabled={saving || hydrating}
              placeholder="Barcode / code or name, to bring here" aria-label="Search item to bring here" enterKeyHint="search"
              autoComplete="off" autoCorrect="off" spellCheck={false} className="h-10 rounded-lg pl-8 pr-9 [&::-webkit-search-cancel-button]:appearance-none" />
            {query && <button type="button" onClick={() => setQuery("")} aria-label="Clear search"
              className="absolute right-1 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-stone-500 hover:bg-stone-100">
              <X aria-hidden="true" className="h-4 w-4" />
            </button>}
          </div>
          {query.trim() && <div className="max-h-[40dvh] overflow-y-auto overscroll-contain rounded-lg border bg-white">
            {results.length ? <ul aria-label="Search results">
              {results.map(({ item: i, here }) => <li key={key(i)} className="flex items-center gap-2 border-b border-stone-100 px-2 py-1.5 last:border-0">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded bg-stone-100 text-stone-400">
                  {i.cover_url ? <img src={i.cover_url} alt="" loading="lazy" decoding="async" className="h-full w-full object-contain" /> : <Package aria-hidden="true" className="h-4 w-4" />}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-stone-900">{i.product_name}</p>
                  <p className="truncate text-[11px] text-stone-600">{i.product_code}{i.color_label ? " · " + i.color_label : ""}{i.kind !== "bundle" && typeof i.stock === "number" ? " · " + i.stock + " pcs" : ""}</p>
                  <p className="truncate text-[11px] text-stone-500">{here ? "Already in this section" : "Now: " + (i.location_text || "Not placed yet")}</p>
                </div>
                {here ? <span className="shrink-0 rounded-md bg-emerald-50 px-2 py-1 text-[11px] font-medium text-emerald-800">Here</span> :
                  <Button type="button" size="sm" className="h-9 shrink-0 bg-amber-200 px-2.5 text-xs text-amber-950 hover:bg-amber-300" disabled={!!bringing || saving}
                    aria-label={"Bring " + i.product_name + " (" + i.product_code + (i.color_label ? " · " + i.color_label : "") + ") here"} onClick={() => void bring(i)}>
                    {bringing === key(i) ? <Loader2 aria-hidden="true" className="mr-1 h-3.5 w-3.5 animate-spin" /> : <ArrowDownToLine aria-hidden="true" className="mr-1 h-3.5 w-3.5" />}Bring here
                  </Button>}
              </li>)}
            </ul> : <p className="p-3 text-center text-xs text-muted-foreground">No item found for this code or name.</p>}
          </div>}
        </div>}
        <div className="flex shrink-0 items-center justify-between gap-2">
          <p className="text-xs leading-tight text-muted-foreground">Type a place number in the box and press Done, or hold the yellow handle and drag, or tap ↑ ↓.<span className="hidden md:inline"> Order reads left to right.</span></p>
          {allLocations.length > 0 && <Button type="button" size="sm" variant="outline" className="h-8 shrink-0 px-2 text-xs" aria-expanded={movingLocation}
            disabled={saving || hydrating || !items.length} onClick={openMove}>
            <ArrowRightLeft aria-hidden="true" className="mr-1 h-3.5 w-3.5" />{movingLocation ? "Back to order" : "Move location"}
          </Button>}
        </div>
        {movingLocation && <div className="shrink-0 space-y-1.5 rounded-lg border bg-stone-50 p-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium">{selected.size} selected</p>
            <Button size="sm" variant="ghost" className="h-7" disabled={saving} onClick={() => {
              setSelected(selected.size === items.length ? new Set() : new Set(items.map(key)));
              token.current = crypto.randomUUID();
            }}>{selected.size === items.length ? "Clear all" : "Select all"}</Button>
          </div>
          <Select value={target} onValueChange={value => { setTarget(value); token.current = crypto.randomUUID(); }} disabled={saving}>
            <SelectTrigger className="h-9 bg-white" aria-label="Destination"><SelectValue placeholder="Choose destination" /></SelectTrigger>
            <SelectContent>{allLocations.map(l => <SelectItem key={l.id} value={l.id}>{label(l)}</SelectItem>)}</SelectContent>
          </Select>
        </div>}
        <span className="sr-only" role="status">{announcement}</span>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-px">
          {hydrating ? <div className="p-8 text-center"><Loader2 className="mx-auto h-6 w-6 animate-spin" /></div> : !items.length ?
            <p className="p-8 text-center text-sm text-muted-foreground">{canBring ? "No items here yet. Search a barcode or name above to bring one in." : "No items to arrange."}</p> :
            <DndContext sensors={sensors} collisionDetection={gridCollision} onDragEnd={drag}>
              <SortableContext items={items.map(key)} strategy={rectSortingStrategy}>
                <ol aria-label="Walking order" className="grid grid-cols-1 gap-1 md:grid-cols-2 md:gap-1.5">
                  {items.map((i, index) => <Tile key={key(i)} item={i} index={index} count={items.length} selecting={movingLocation} selected={selected.has(key(i))}
                    disabled={saving} flash={flash === key(i)} onMove={delta => move(index, index + delta)} onMoveTo={to => jump(index, to)} onToggle={() => {
                      setSelected(prev => { const next = new Set(prev); if (next.has(key(i))) next.delete(key(i)); else next.add(key(i)); return next; });
                      token.current = crypto.randomUUID();
                    }} />)}
                </ol>
              </SortableContext>
            </DndContext>}
        </div>
        <DialogFooter className="shrink-0 flex-row justify-end gap-2 border-t pt-2 sm:space-x-0">
          <Button variant="outline" disabled={saving} onClick={() => close(false)}>{brought.current ? "Done" : "Cancel"}</Button>
          <Button disabled={saving || hydrating || !items.length || (movingLocation && (!target || !selected.size))}
            onClick={() => void execute(movingLocation ? "move" : "arrange")} className="bg-amber-200 text-amber-950 hover:bg-amber-300">
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{movingLocation ? "Move " + selected.size + " selected" : "Save Arrangement"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
