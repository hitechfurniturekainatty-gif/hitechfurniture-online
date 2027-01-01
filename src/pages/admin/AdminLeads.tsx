import { firstUrl } from "@/lib/firstUrl";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { AdminShell } from "@/components/admin/AdminShell";
import { OfficeStaffOnly } from "@/components/admin/OfficeStaffOnly";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "sonner";
import { indiaDateKey } from "@/lib/deliveryPlanning";
import { LeadFollowupPanel } from "@/components/leads/LeadFollowupPanel";
import { usePipelineRoutes, routeErrorText } from "@/lib/pipelineRoutes";
import { leadCreatorLabel, leadSourceLabel, LEAD_SOURCES, AD_SOURCES, LOST_REASONS, CONFIRM_OUTCOMES, defaultFollowUpInput, followUpInDays } from "@/lib/leadSource";
import { LeadMeasurementDialog } from "@/components/leads/LeadMeasurementDialog";
import { LeadBoard, LeadOutcomeReport } from "@/components/leads/LeadBoard";
import { DetailSection, InfoGrid, InfoItem, LeadStatusPill } from "@/components/admin/DetailCard";
import { ArrowRightCircle, BookOpen, Ruler, CalendarClock, ClipboardList, FileText, Flag, History, MessageCircle, Phone, UserRound } from "lucide-react";

type Lead = { id: string; lead_code: string; customer_name: string; customer_phone: string | null; customer_place: string | null; requirement: string | null; source: string; status: string; created_by: string | null; assigned_to: string | null; next_follow_up_at: string | null; follow_up_notes: string | null; created_at: string; converted_quotation_id: string | null; item_image_url: string | null; ad_source?: string | null; ad_campaign?: string | null; duplicate_of?: string | null; lost_reason?: string | null };
type Staff = { user_id: string; display_name: string | null };
type LegacyLead = { id: string; quotation_id: string; party_name: string | null; party_place: string | null; party_phone: string | null; lead_type: string | null; created_at: string; total: number | null };
const waLink = (phone: string | null) => { const d = String(phone ?? "").replace(/\D/g, ""); if (!d) return null; return `https://wa.me/${d.length === 10 ? `91${d}` : d}`; };
const selectClass = "h-10 rounded-md border bg-background px-2 text-sm";
const fieldLabel = "mb-1 block text-xs font-medium text-muted-foreground";
const shortWhen = (iso: string | null) => iso ? new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "Not scheduled";
const catalogueLink = (l: { customer_name: string | null; requirement: string | null }) => `/admin/budget-catalogues?for=${encodeURIComponent(l.customer_name||"")}&need=${encodeURIComponent((l.requirement||"").slice(0,200))}`;
const isOpenLead = (status: string) => ["pending","contacted"].includes(status);
/** A lead that became a quotation lives in Quotations only; Leads shows it just under the Converted filter.
 *  An open lead can already have a quotation draft waiting behind it (Output Books / measurement): it stays a lead. */
const leadState = (r: { status: string; converted_quotation_id?: string | null }) => r.converted_quotation_id && !["pending","contacted","lost","cancelled"].includes(r.status) ? "converted" : r.status;
const localInput = (iso: string | null) => { if (!iso) return ""; const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}T${String(d.getHours()).padStart(2,"0")}:${String(d.getMinutes()).padStart(2,"0")}`; };

function LeadsPage() {
  const { user } = useAuth(); const navigate = useNavigate(); const [params,setParams] = useSearchParams();
  const [rows, setRows] = useState<Lead[]>([]); const [staff, setStaff] = useState<Staff[]>([]); const [names, setNames] = useState<Record<string,string>>({});
  const [loading,setLoading]=useState(true); const [error,setError]=useState(""); const [busy,setBusy]=useState(false);
  const [source,setSource]=useState("all"); const [status,setStatus]=useState("open"); const [owner,setOwner]=useState("all"); const [month,setMonth]=useState(""); const [search,setSearch]=useState(""); const [dueOnly,setDueOnly]=useState(false);
  const [legacy,setLegacy]=useState<LegacyLead[]>([]); const [edit,setEdit]=useState<Lead|null>(null); const [isNew,setIsNew]=useState(false); const [followDate,setFollowDate]=useState(""); const [confirmLead,setConfirmLead]=useState<Lead|null>(null);
  const pipeRoutes=usePipelineRoutes(); const needCheck=!pipeRoutes.isOn("lead_direct_quote"); const [checkOutcome,setCheckOutcome]=useState(""); const [checkNote,setCheckNote]=useState(""); const [measureLead,setMeasureLead]=useState<Lead|null>(null); const [view,setView]=useState<string>(()=>params.get("view")||"board"); const [measuring,setMeasuring]=useState<Set<string>>(new Set());
  const load=async()=>{
    setLoading(true); setError("");
    try {
      const all: Lead[]=[];
      for(let offset=0;;offset+=500){const r=await (supabase as any).from("sales_leads").select("*").is("deleted_at",null).order("created_at",{ascending:false}).order("id").range(offset,offset+499);if(r.error)throw r.error;all.push(...r.data);if(r.data.length<500)break;}
      const [p,r]=await Promise.all([supabase.from("profiles").select("user_id,display_name"),supabase.from("user_roles").select("user_id,role").in("role",["admin","staff"])]);
      if(p.error||r.error)throw p.error||r.error;
      setNames(Object.fromEntries((p.data??[]).map(x=>[x.user_id,x.display_name||"Staff name unavailable"])));
      const eligible=new Set((r.data??[]).map(x=>x.user_id));setStaff((p.data??[]).filter(x=>eligible.has(x.user_id)));
      setRows(all.filter(x=>!x.duplicate_of));
      // Older enquiries were saved as quotations with sales status "Lead". Show them here so all leads live in one place.
      const lq=await (supabase as any).from("quotations").select("id,quotation_id,party_name,party_place,party_phone,lead_type,created_at,total").is("deleted_at",null).eq("commercial_status","lead").order("created_at",{ascending:false}).limit(500);
      if(!lq.error)setLegacy(lq.data??[]);
      // Leads that are out with the measurement staff (shown in the board's Measurement column).
      const mt=await (supabase as any).from("measurement_tasks").select("lead_id,status").not("lead_id","is",null).is("deleted_at",null).neq("status","completed");
      if(!mt.error)setMeasuring(new Set((mt.data??[]).map((x:any)=>x.lead_id)));
    }catch(e:any){setError(e.message||"Could not load leads");}finally{setLoading(false);}
  };
  useEffect(()=>{void load();},[]);
  const openEdit=(lead:Lead)=>{setIsNew(false);setEdit({...lead});setFollowDate(localInput(lead.next_follow_up_at));};
  useEffect(()=>{const id=params.get("open");const row=rows.find(x=>x.id===id);if(row){openEdit(row);setParams({}, {replace:true});}},[params,rows]);
  useEffect(()=>{if(params.get("new")!=="1"||loading)return;const phone=params.get("phone")??"";const digits=phone.replace(/\D/g,"").slice(-10);const existing=digits?rows.find(r=>String(r.customer_phone??"").replace(/\D/g,"").slice(-10)===digits&&["pending","contacted"].includes(r.status)):undefined;setParams({}, {replace:true});if(existing){toast.info(`Open lead already exists: ${existing.lead_code}`);openEdit(existing);return;}newLead({customer_name:params.get("name")??"",customer_phone:phone,requirement:params.get("req")??"",source:params.get("source")==="whatsapp"?"whatsapp":"manual"});},[params,rows,loading]);
  const newLead=(prefill:Partial<Lead>={})=>{const id=crypto.randomUUID();setIsNew(true);setFollowDate(defaultFollowUpInput());setEdit({id,lead_code:`LD-${new Date().getFullYear()}-${id.slice(0,8).toUpperCase()}`,customer_name:prefill.customer_name??"",customer_phone:prefill.customer_phone??"",customer_place:"",requirement:prefill.requirement??"",source:prefill.source??"manual",status:"pending",created_by:user?.id??null,assigned_to:user?.id??null,next_follow_up_at:null,follow_up_notes:"",created_at:new Date().toISOString(),converted_quotation_id:null,item_image_url:null,ad_source:null});};
  const save=async()=>{
    if(!edit||busy)return;if(!edit.customer_name.trim())return toast.error("Enter customer name");if(!edit.customer_phone?.replace(/\D/g,""))return toast.error("ഫോൺ നമ്പർ വേണം");if(isNew&&!followDate)return toast.error("അടുത്ത ഫോളോ അപ്പ് തീയതി ഇടുക");if(!isNew&&["lost","cancelled"].includes(edit.status)&&!edit.lost_reason)return toast.error("Lost ആയതിന്റെ കാരണം തിരഞ്ഞെടുക്കുക");
    setBusy(true);
    const fields={customer_name:edit.customer_name.trim(),customer_phone:edit.customer_phone||null,customer_place:edit.customer_place||null,requirement:edit.requirement||null,assigned_to:edit.assigned_to||null,...(isNew&&followDate?{next_follow_up_at:new Date(followDate).toISOString()}:{}),ad_source:edit.ad_source||null,...(isNew?{follow_up_notes:edit.follow_up_notes||null}:{}),updated_at:new Date().toISOString()};
    let leadCode=edit.lead_code;
    if(isNew){const c=await (supabase as any).rpc("next_lead_code");if(!c.error&&c.data)leadCode=c.data;}
    let query=isNew?(supabase as any).from("sales_leads").insert({...fields,id:edit.id,lead_code:leadCode,source:edit.source,created_by:user?.id,status:"pending"}):(supabase as any).from("sales_leads").update({...fields,...(edit.status!=="converted"?{status:edit.status,lost_reason:["lost","cancelled"].includes(edit.status)?edit.lost_reason??null:null}:{})}).eq("id",edit.id);
    if(!isNew&&!edit.converted_quotation_id)query=query.is("converted_quotation_id",null);
    const result=await query.select("id").single();setBusy(false);
    if(result.error)return toast.error(result.error.message);
    if(isNew&&edit.follow_up_notes?.trim()){const h=await (supabase as any).from("sales_lead_followups").insert({lead_id:edit.id,outcome:"note",note:edit.follow_up_notes.trim(),next_follow_up_at:followDate?new Date(followDate).toISOString():null,created_by:user?.id});if(h.error)toast.error(`Lead saved, note not saved: ${h.error.message}`);}
    setEdit(null);toast.success(isNew?"Lead added":"Follow-up saved");void load();
  };
  const convert=async()=>{if(!confirmLead||busy)return;
    // Leads first (Harshid, 31 Dec): a lead becomes a quotation only after the customer confirms or pays an advance.
    if(needCheck&&!checkOutcome)return toast.error("Customer confirm ചെയ്തോ, advance തന്നോ എന്ന് തിരഞ്ഞെടുക്കുക");
    setBusy(true);
    if(needCheck){const f=await(supabase as any).rpc("log_sales_lead_followup",{p_lead_id:confirmLead.id,p_outcome:checkOutcome,p_note:(checkNote.trim()||(checkOutcome==="advance_received"?"Advance കിട്ടി":"Customer confirm ചെയ്തു")),p_next_follow_up_at:new Date(followUpInDays(1)).toISOString()});if(f.error||!f.data?.ok){setBusy(false);return toast.error(f.error?.message||f.data?.error||"Save ആയില്ല");}}
    const r=await(supabase as any).rpc("convert_sales_lead_to_quotation",{p_lead_id:confirmLead.id});setBusy(false);if(r.error||!r.data?.ok)return toast.error(r.error?.message||routeErrorText(r.data?.error)||r.data?.error||"Conversion failed");setCheckOutcome("");setCheckNote("");toast.success("Quotation-ലേക്ക് മാറ്റി");navigate(`/admin/quotations/${r.data.quotation_id}`);};
  const periodRows=useMemo(()=>rows.filter(r=>!month||indiaDateKey(new Date(r.created_at)).startsWith(month)),[rows,month]);
  const boardRows=periodRows.filter(r=>(source==="all"||r.source===source)&&(owner==="all"||(owner==="unassigned"?!r.assigned_to:r.assigned_to===owner))&&(!dueOnly||(isOpenLead(r.status)&&!!r.next_follow_up_at&&indiaDateKey(new Date(r.next_follow_up_at))<=indiaDateKey()))&&[r.lead_code,r.customer_name,r.customer_phone,r.customer_place].some(x=>String(x??"").toLowerCase().includes(search.toLowerCase())));
  const visible=periodRows.filter(r=>(source==="all"||r.source===source)&&(status==="all"?leadState(r)!=="converted":status==="open"?isOpenLead(leadState(r)):leadState(r)===status)&&(owner==="all"||(owner==="unassigned"?!r.assigned_to:r.assigned_to===owner))&&(!dueOnly||(isOpenLead(leadState(r))&&!!r.next_follow_up_at&&indiaDateKey(new Date(r.next_follow_up_at))<=indiaDateKey()))&&[r.lead_code,r.customer_name,r.customer_phone,r.customer_place].some(x=>String(x??"").toLowerCase().includes(search.toLowerCase())));
  return <AdminShell><div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="font-display text-2xl">Leads · enquiry follow-up</h1><p className="text-sm text-muted-foreground">എല്ലാ enquiry-യും (Output Books, website, Instagram, WhatsApp, walk-in) ആദ്യം ഇവിടെ. Customer confirm ചെയ്താൽ / advance തന്നാൽ മാത്രം Quotation.</p></div><div className="flex flex-wrap gap-2"><Button variant="outline" onClick={()=>newLead({source:"walkin"})}>+ Walk-in</Button><Button variant="outline" onClick={()=>newLead({source:"phone"})}>+ Phone call</Button><Button onClick={()=>newLead()}>+ Add lead</Button></div></div>
    <div role="tablist" aria-label="Leads view" className="grid grid-cols-3 gap-1 rounded-xl bg-muted p-1">{([["board","Board · stage"],["list","List · follow-up"],["report","Report · എന്തായി"]] as const).map(([v,l])=><button key={v} role="tab" aria-selected={view===v} onClick={()=>{setView(v);if(v==="board"||v==="report")setStatus("open");}} className={`min-h-11 rounded-lg px-2 text-sm font-medium ${view===v?"bg-background shadow-sm":"text-muted-foreground"}`}>{l}</button>)}</div>
    <details className="rounded-xl border bg-sky-50/40 p-3"><summary className="cursor-pointer font-semibold">സ്റ്റാഫ് എന്ത് ചെയ്യണം? · Workflow guide</summary><ol className="mt-3 list-decimal space-y-2 pl-5 text-sm"><li><b>Lead:</b> Source, customer details പരിശോധിക്കുക; salesman, next follow-up/meeting സമയം രേഖപ്പെടുത്തുക.</li><li><b>Follow-up:</b> വിളിച്ച് ആവശ്യം, size, budget മനസ്സിലാക്കുക. Notes എഴുതുക; തയ്യാറാകാത്ത lead ഇവിടെ തുടരട്ടെ.</li><li><b>Board:</b> പുതിയത് → വിളിച്ചു → Showroom visit → Measurement → Quotation → Order. Card വലിച്ചിടുക. വേണ്ടെങ്കിൽ Lost-ലേക്ക് ഇടുക, കാരണം തിരഞ്ഞെടുക്കുക.</li><li><b>Quotation:</b> Quotation-ലേക്ക് ഇട്ടാൽ draft ഉണ്ടാകും, lead ഇവിടെ തന്നെ. Customer confirm ചെയ്യുമ്പോൾ / advance തരുമ്പോൾ Order-ലേക്ക് ഇടുക: അപ്പോൾ മാത്രം Quotations &amp; Orders-ലേക്ക് പോകും.</li><li><b>Report:</b> ഓരോ lead-ഉം എന്തായി (Order / Lost / ഇപ്പോഴും open), salesman തിരിച്ച്.</li><li><b>Items:</b> ഓരോ item-നും Ready stock / Customize നൽകുക. Custom item-ന് worker, due date; ലഭിച്ച സാധനം പരിശോധിക്കുക.</li><li><b>Delivery:</b> റെഡിയായ items തിരഞ്ഞെടുക്കുക → Delivery slip → PDF / Share PDF → WhatsApp. Balance മുഴുവൻ order-ന്റെ outstanding ആണ്.</li><li><b>Delivered:</b> ലഭിച്ച items മാത്രം tick ചെയ്യുക. ബാക്കിയുള്ളത് pending; payment/installation follow-up വേറെ.</li></ol></details>
    {view==="list"&&<div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{[{label:"Leads (not quoted)",key:"all",count:periodRows.filter(r=>leadState(r)!=="converted").length},{label:"Pending follow-up",key:"open",count:periodRows.filter(r=>isOpenLead(leadState(r))).length},{label:"Moved to Quotations",key:"converted",count:periodRows.filter(r=>leadState(r)==="converted").length},{label:"Cancelled",key:"cancelled",count:periodRows.filter(r=>r.status==="cancelled").length}].map(c=><button key={c.key} onClick={()=>setStatus(c.key)} className="rounded-xl border bg-card p-3 text-left"><span className="text-xs">{c.label}</span><strong className="block text-2xl">{c.count}</strong></button>)}</div>}
    <div className="flex flex-wrap gap-2"><Input className="sm:w-52" aria-label="Search leads" placeholder="Name / phone / lead code" value={search} onChange={e=>setSearch(e.target.value)}/><select aria-label="Lead source" className={selectClass} value={source} onChange={e=>setSource(e.target.value)}><option value="all">All sources</option>{LEAD_SOURCES.map(s=><option key={s} value={s}>{leadSourceLabel(s)} ({periodRows.filter(r=>r.source===s).length})</option>)}</select>{view==="list"&&<select aria-label="Lead status" className={selectClass} value={status} onChange={e=>setStatus(e.target.value)}>{["open","all","pending","contacted","converted","lost","cancelled"].map(s=><option key={s}>{s}</option>)}</select>}<select aria-label="Salesman" className={selectClass} value={owner} onChange={e=>setOwner(e.target.value)}><option value="all">All salesmen</option><option value="unassigned">Not assigned</option>{staff.map(s=><option key={s.user_id} value={s.user_id}>{s.display_name||"Staff"}</option>)}</select><Input className="w-44" type="month" aria-label="Created month" value={month} onChange={e=>setMonth(e.target.value)}/><Button variant={dueOnly&&owner===user?.id?"default":"outline"} onClick={()=>{const on=!(dueOnly&&owner===user?.id);setDueOnly(on);setOwner(on&&user?.id?user.id:"all");setStatus("open");}}>എന്റെ ഇന്നത്തെ follow-ups</Button><Button variant={dueOnly?"default":"outline"} onClick={()=>setDueOnly(!dueOnly)}>Today / overdue follow-up</Button><Button variant="ghost" onClick={()=>{setSource("all");setStatus("all");setOwner("all");setMonth("");setDueOnly(false);setSearch("");}}>Clear filters</Button></div>
    {view==="report"&&<SourceReport rows={periodRows}/>}
    {error&&<div role="alert" className="rounded-lg border border-red-300 p-3">{error}<Button variant="outline" onClick={load}>Retry</Button></div>}
    {loading?<p>Loading leads…</p>:view==="board"?<LeadBoard leads={boardRows} measuring={measuring} names={names} onOpen={l=>openEdit(l as Lead)} onMeasure={l=>setMeasureLead(l as Lead)} onConfirm={l=>setConfirmLead(l as Lead)} onChanged={()=>void load()}/>:view==="report"?<LeadOutcomeReport leads={boardRows} measuring={measuring} names={names}/>:<><p className="text-xs text-muted-foreground">{visible.length} leads shown{status==="converted"?" · history only: these are now quotations, follow them up in Quotations & Orders":" · customer confirm ചെയ്ത lead മാത്രം Quotations & Orders-ലേക്ക് പോകും"}</p><div className="grid gap-3 lg:grid-cols-2">{visible.map(r=>{const overdue=isOpenLead(r.status)&&!!r.next_follow_up_at&&indiaDateKey(new Date(r.next_follow_up_at))<=indiaDateKey();return <div key={r.id} className="flex flex-col overflow-hidden rounded-2xl border border-border/70 bg-card shadow-[0_1px_3px_rgba(0,0,0,0.04)] transition-shadow hover:shadow-md">
      <button type="button" onClick={()=>openEdit(r)} className="flex-1 space-y-3 p-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" aria-label={`Open lead ${r.customer_name}`}>
        <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="font-mono text-[11px] text-muted-foreground">{r.lead_code} · {new Date(r.created_at).toLocaleDateString("en-IN",{day:"numeric",month:"short"})}</p><h2 className="truncate text-base font-semibold">{r.customer_name}</h2><p className="truncate text-sm text-muted-foreground">{[r.customer_place,r.customer_phone].filter(Boolean).join(" · ")||"No phone / place"}</p></div><LeadStatusPill status={r.status}/></div>
        <div className="flex flex-wrap gap-1.5"><Badge variant="secondary">{leadSourceLabel(r.source)}</Badge>{r.ad_source&&<Badge variant="outline">{AD_SOURCES.find(([v])=>v===r.ad_source)?.[1]??r.ad_source}{r.ad_campaign?` · ${r.ad_campaign}`:""}</Badge>}{r.lost_reason&&<Badge variant="destructive">{r.lost_reason}</Badge>}</div>
        {r.requirement&&<p className="line-clamp-2 rounded-lg bg-muted/50 px-3 py-2 text-sm">{r.requirement}</p>}
        <dl className="grid grid-cols-3 gap-2 text-xs"><div className="min-w-0"><dt className="text-muted-foreground">Salesman</dt><dd className="truncate font-medium">{r.assigned_to?names[r.assigned_to]||"Staff":"Not assigned"}</dd></div><div className="min-w-0"><dt className="text-muted-foreground">Next call</dt><dd className={`truncate font-medium ${overdue?"text-red-600":""}`}>{isOpenLead(r.status)?shortWhen(r.next_follow_up_at):"—"}</dd></div><div className="min-w-0"><dt className="text-muted-foreground">Entered by</dt><dd className="truncate font-medium">{leadCreatorLabel(r.source,r.created_by,names)}</dd></div></dl>
      </button>
      <div className="flex flex-wrap items-center gap-1.5 border-t border-border/60 bg-muted/20 px-3 py-2.5">
        {r.customer_phone&&<Button asChild variant="ghost" size="sm" className="h-9"><a href={`tel:${r.customer_phone}`}><Phone className="mr-1 h-4 w-4"/>Call</a></Button>}
        {waLink(r.customer_phone)&&<Button asChild variant="ghost" size="sm" className="h-9"><a href={waLink(r.customer_phone)!} target="_blank" rel="noreferrer"><MessageCircle className="mr-1 h-4 w-4"/>WhatsApp</a></Button>}
        {r.customer_phone&&<Button asChild variant="ghost" size="sm" className="h-9"><Link to={`/admin/customer?phone=${encodeURIComponent(r.customer_phone)}`}><History className="mr-1 h-4 w-4"/>History</Link></Button>}
        <Button asChild variant="ghost" size="sm" className="h-9"><Link to={catalogueLink(r)}><BookOpen className="mr-1 h-4 w-4"/>Catalogue</Link></Button>
        <LeadActions r={r} onConfirm={()=>setConfirmLead(r)} onMeasure={()=>setMeasureLead(r)} measureOn={pipeRoutes.isOn("lead_measurement")}/>
      </div>
    </div>;})}</div>{!visible.length&&!error&&<p>No leads match these filters.</p>}
    {legacy.length>0&&<details className="rounded-xl border border-amber-300 bg-amber-50/50 p-3 dark:bg-amber-950/20"><summary className="cursor-pointer font-semibold">പഴയ ലീഡുകൾ — കൊട്ടേഷനായി സൂക്ഷിച്ചവ ({legacy.length})</summary><p className="mt-2 text-xs text-muted-foreground">ഇവ പഴയ രീതിയിൽ Quotations-ൽ "Lead" ആയി സേവ് ചെയ്തവയാണ്. തുറന്ന് Quotation തയ്യാറാക്കുക, അല്ലെങ്കിൽ Sales & Follow-up-ൽ "Lost" ആക്കുക.</p><div className="mt-3 grid gap-2 lg:grid-cols-2">{legacy.map(l=><div key={l.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card p-3 text-sm"><div className="min-w-0"><p className="font-medium">{l.party_name||"—"} · {l.party_place||"—"}</p><p className="text-xs text-muted-foreground">{l.quotation_id} · {new Date(l.created_at).toLocaleDateString("en-IN")}{l.lead_type&&l.lead_type!=="lead"?` · ${l.lead_type.replace("_"," ")}`:""}{Number(l.total)>0?` · ₹${Number(l.total).toLocaleString("en-IN")}`:""}</p></div><div className="flex gap-2">{waLink(l.party_phone)&&<Button asChild variant="outline" size="sm"><a href={waLink(l.party_phone)!} target="_blank" rel="noreferrer">WhatsApp</a></Button>}<Button asChild size="sm"><Link to={`/admin/quotations/${l.id}`}>Open</Link></Button></div></div>)}</div></details>}</>}
  </div>
  <Dialog open={!!edit} onOpenChange={o=>!o&&!busy&&setEdit(null)}>
    <DialogContent className="max-h-[92vh] max-w-2xl gap-0 overflow-y-auto p-0">
      {edit&&<>
        <div className="border-b bg-gradient-to-br from-primary/[0.08] to-background px-5 pb-4 pt-5">
          <DialogHeader className="space-y-0 text-left">
            <div className="flex flex-wrap items-center gap-2 pr-8 text-xs">{!isNew&&<span className="font-mono text-muted-foreground">{edit.lead_code}</span>}<Badge variant="secondary">{leadSourceLabel(edit.source)}</Badge>{!isNew&&<LeadStatusPill status={edit.status}/>}</div>
            <DialogTitle className="mt-2 font-display text-xl leading-tight">{isNew?"New lead · പുതിയ enquiry":(edit.customer_name||"Lead")}</DialogTitle>
            {!isNew&&<p className="text-sm text-muted-foreground">{[edit.customer_place,edit.customer_phone].filter(Boolean).join(" · ")}</p>}
          </DialogHeader>
          {!isNew&&<div className="mt-3 flex flex-wrap gap-2">
            {edit.customer_phone&&<Button asChild variant="outline" size="sm" className="h-10 bg-background"><a href={`tel:${edit.customer_phone}`}><Phone className="mr-1.5 h-4 w-4"/>Call</a></Button>}
            {waLink(edit.customer_phone)&&<Button asChild variant="outline" size="sm" className="h-10 bg-background"><a href={waLink(edit.customer_phone)!} target="_blank" rel="noreferrer"><MessageCircle className="mr-1.5 h-4 w-4"/>WhatsApp</a></Button>}
            {edit.customer_phone&&<Button asChild variant="outline" size="sm" className="h-10 bg-background"><Link to={`/admin/customer?phone=${encodeURIComponent(edit.customer_phone)}`}><History className="mr-1.5 h-4 w-4"/>History</Link></Button>}
            <Button asChild variant="outline" size="sm" className="h-10 bg-background"><Link to={catalogueLink(edit)}><BookOpen className="mr-1.5 h-4 w-4"/>Catalogue</Link></Button>
          </div>}
          {!isNew&&<div className="mt-3"><LeadActions r={edit} big onConfirm={()=>setConfirmLead(edit)} onMeasure={()=>setMeasureLead(edit)} measureOn={pipeRoutes.isOn("lead_measurement")}/></div>}
        </div>
        <div className="space-y-3 bg-muted/20 p-4">
          <DetailSection icon={UserRound} title="Customer">
            <div className="grid gap-3 sm:grid-cols-2">
              {([['customer_name','Customer name'],['customer_phone','Phone'],['customer_place','Place']] as const).map(([key,label])=><label key={key} className="block"><span className={fieldLabel}>{label}</span><Input value={edit[key]??""} inputMode={key==="customer_phone"?"tel":"text"} autoComplete={key==="customer_phone"?"tel":"off"} autoCapitalize={key==="customer_phone"?"off":"words"} onChange={e=>setEdit({...edit,[key]:e.target.value})}/></label>)}
              {isNew&&<label className="block"><span className={fieldLabel}>Source</span><select className={`${selectClass} w-full`} value={edit.source} onChange={e=>setEdit({...edit,source:e.target.value})}>{LEAD_SOURCES.map(x=><option key={x} value={x}>{leadSourceLabel(x)}</option>)}</select></label>}
              <label className="block"><span className={fieldLabel}>Ad source</span><select className={`${selectClass} w-full`} value={edit.ad_source??""} onChange={e=>setEdit({...edit,ad_source:e.target.value||null})}>{AD_SOURCES.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
            </div>
          </DetailSection>
          <DetailSection icon={ClipboardList} title="ആവശ്യം · Requirement">
            <Textarea aria-label="Requirement" placeholder="എന്താണ് വേണ്ടത്? Size, colour, budget…" value={edit.requirement??""} onChange={e=>setEdit({...edit,requirement:e.target.value})}/>
            {firstUrl(edit.item_image_url)&&<img src={firstUrl(edit.item_image_url)!} alt="Customer reference" className="mt-3 max-h-44 rounded-lg border object-contain"/>}
          </DetailSection>
          <DetailSection icon={CalendarClock} title="Follow-up">
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block"><span className={fieldLabel}>Follow-up salesman</span><select className={`${selectClass} w-full`} value={edit.assigned_to??""} onChange={e=>setEdit({...edit,assigned_to:e.target.value||null})}><option value="">Not assigned</option>{staff.map(s=><option key={s.user_id} value={s.user_id}>{s.display_name||"Staff"}</option>)}</select></label>
                {isNew?<label className="block"><span className={fieldLabel}>Next call / meeting</span><Input type="datetime-local" value={followDate} onChange={e=>setFollowDate(e.target.value)}/></label>
                :<InfoGrid><InfoItem label="Entered by">{leadCreatorLabel(edit.source,edit.created_by,names)}</InfoItem><InfoItem label="Next call">{shortWhen(edit.next_follow_up_at)}</InfoItem></InfoGrid>}
              </div>
              {isNew?<label className="block"><span className={fieldLabel}>First note</span><Textarea value={edit.follow_up_notes??""} onChange={e=>setEdit({...edit,follow_up_notes:e.target.value})}/></label>
              :<LeadFollowupPanel leadId={edit.id} quotationId={edit.converted_quotation_id} open={isOpenLead(edit.status)} names={names} onLogged={async()=>{const r=await (supabase as any).from("sales_leads").select("*").eq("id",edit.id).single();if(!r.error)setEdit(e=>e&&e.id===r.data.id?{...e,status:r.data.status,next_follow_up_at:r.data.next_follow_up_at,follow_up_notes:r.data.follow_up_notes}:e);void load();}}/>}
            </div>
          </DetailSection>
          {!isNew&&edit.status!=="converted"&&<DetailSection icon={Flag} title="Status">
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Lead status">{["pending","contacted","lost","cancelled"].map(s=><Button key={s} type="button" role="radio" aria-checked={edit.status===s} size="sm" className="h-9 capitalize" variant={edit.status===s?(["lost","cancelled"].includes(s)?"destructive":"default"):"outline"} onClick={()=>setEdit({...edit,status:s})}>{s}</Button>)}</div>
            {["lost","cancelled"].includes(edit.status)&&<label className="mt-3 block"><span className={fieldLabel}>Lost ആയതിന്റെ കാരണം *</span><select aria-label="Lost reason" className={`${selectClass} w-full`} value={edit.lost_reason??""} onChange={e=>setEdit({...edit,lost_reason:e.target.value||null})}><option value="">കാരണം തിരഞ്ഞെടുക്കുക…</option>{LOST_REASONS.map(r=><option key={r} value={r}>{r}</option>)}</select></label>}
          </DetailSection>}
        </div>
        <div className="sticky bottom-0 border-t bg-background/95 p-3 backdrop-blur"><Button disabled={busy} onClick={save} className="h-11 w-full" variant={isNew?"default":"outline"}>{busy?"Saving…":isNew?"Save lead":"Save changes"}</Button></div>
      </>}
    </DialogContent>
  </Dialog>
  <Dialog open={!!confirmLead} onOpenChange={o=>!o&&!busy&&setConfirmLead(null)}>
    <DialogContent className="max-w-lg">
      <DialogHeader className="text-left"><DialogTitle>Quotation-ലേക്ക് മാറ്റട്ടെ?</DialogTitle><p className="text-sm text-muted-foreground">Customer confirm ചെയ്തെങ്കിലോ advance തന്നെങ്കിലോ മാത്രം. {confirmLead?.converted_quotation_id?"ഈ lead-ന്റെ quotation (Output Books / measurement) Quotations & Orders-ലേക്ക് പോകും.":"പുതിയ quotation ഉണ്ടാകും; lead അതുമായി link ആയി നിൽക്കും."}</p></DialogHeader>
      {confirmLead&&<DetailSection icon={UserRound} title={confirmLead.customer_name} hint={confirmLead.lead_code}><InfoGrid><InfoItem label="Phone">{confirmLead.customer_phone||"—"}</InfoItem><InfoItem label="Place">{confirmLead.customer_place||"—"}</InfoItem><InfoItem label="Source">{leadSourceLabel(confirmLead.source)}</InfoItem><InfoItem label="Salesman">{confirmLead.assigned_to?names[confirmLead.assigned_to]||"Staff":"Not assigned"}</InfoItem>{confirmLead.requirement&&<InfoItem label="Requirement" wide><span className="line-clamp-4 whitespace-pre-wrap font-normal">{confirmLead.requirement}</span></InfoItem>}</InfoGrid></DetailSection>}
      {needCheck&&<div className="space-y-2 rounded-xl border border-emerald-300 bg-emerald-50/60 p-3"><p className="text-sm font-semibold">Customer confirm ചെയ്തോ?</p><p className="text-xs text-muted-foreground">ഇല്ലെങ്കിൽ Cancel അമർത്തി lead-ൽ തന്നെ follow-up തുടരുക. ഇത് call history-യിൽ save ആകും.</p><div className="grid gap-2 sm:grid-cols-2">{CONFIRM_OUTCOMES.map(([v,l])=><button key={v} type="button" onClick={()=>setCheckOutcome(v)} className={`min-h-11 rounded-lg border px-2 text-sm ${checkOutcome===v?"border-emerald-600 bg-emerald-50 font-semibold text-emerald-800":"bg-background"}`}>{l}</button>)}</div><Textarea aria-label="Confirm note" placeholder="Advance തുക, delivery എപ്പോൾ (optional)" value={checkNote} onChange={e=>setCheckNote(e.target.value)} className="min-h-16"/></div>}
      <ol className="space-y-1 rounded-xl bg-muted/40 p-3 text-xs text-muted-foreground"><li><b className="text-foreground">അടുത്തത്:</b> Quotation-ൽ items, വില ശരിയാണോ നോക്കുക</li><li>Advance ഉണ്ടെങ്കിൽ ചേർത്ത് <b className="text-foreground">Confirm &amp; Convert to Order</b></li></ol>
      <div className="flex gap-2"><Button variant="outline" className="h-11" disabled={busy} onClick={()=>setConfirmLead(null)}>Cancel</Button><Button className="h-11 flex-1 bg-emerald-600 text-white hover:bg-emerald-700" disabled={busy} onClick={convert}>{busy?"Opening…":"Confirm · Quotation-ലേക്ക്"}</Button></div>
    </DialogContent>
  </Dialog>
  <LeadMeasurementDialog lead={measureLead} onClose={()=>setMeasureLead(null)} onDone={()=>{setMeasureLead(null);void load();}}/>
  </AdminShell>;
}

/** Buttons at the foot of a lead: see its quotation draft, send for measurement, or confirm it into Quotations. */
function LeadActions({r,onConfirm,onMeasure,measureOn,big}:{r:Lead;onConfirm:()=>void;onMeasure:()=>void;measureOn:boolean;big?:boolean}){
  const h=big?"h-11":"h-9"; const open=isOpenLead(r.status);
  if(!open)return r.converted_quotation_id&&r.status==="converted"?<div className={big?"":"ml-auto"}><Button asChild size="sm" className={`${h} ${big?"w-full":""}`}><Link to={`/admin/quotations/${r.converted_quotation_id}`}><FileText className="mr-1 h-4 w-4"/>Open quotation</Link></Button></div>:null;
  return <div className={`flex flex-wrap gap-1.5 ${big?"":"ml-auto"}`}>
    {r.converted_quotation_id&&<Button asChild variant="outline" size="sm" className={h}><Link to={`/admin/quotations/${r.converted_quotation_id}`}><FileText className="mr-1 h-4 w-4"/>Quotation കാണുക</Link></Button>}
    {measureOn&&<Button variant="outline" size="sm" className={h} onClick={onMeasure}><Ruler className="mr-1 h-4 w-4"/>Measurement</Button>}
    <Button size="sm" className={`${h} bg-emerald-600 text-white hover:bg-emerald-700 ${big?"flex-1":""}`} onClick={onConfirm}><ArrowRightCircle className="mr-1 h-4 w-4"/>Confirm · Quotation-ലേക്ക്</Button>
  </div>;
}

/** Leads by source for the selected month: how many came, converted, lost; and why they were lost. */
function SourceReport({rows}:{rows:Lead[]}){
  const bySource=LEAD_SOURCES.map(s=>{const r=rows.filter(x=>x.source===s);const conv=r.filter(x=>x.status==="converted").length;const lost=r.filter(x=>["lost","cancelled"].includes(x.status)).length;return{s,total:r.length,conv,lost,open:r.length-conv-lost};}).filter(x=>x.total>0).sort((a,b)=>b.total-a.total);
  const reasons=Object.entries(rows.filter(x=>["lost","cancelled"].includes(x.status)).reduce<Record<string,number>>((m,x)=>{const k=x.lost_reason||"കാരണം രേഖപ്പെടുത്തിയില്ല · Not recorded";m[k]=(m[k]??0)+1;return m;},{})).sort((a,b)=>b[1]-a[1]);
  if(!rows.length)return null;
  return <details className="rounded-xl border bg-card p-3"><summary className="cursor-pointer font-semibold">Source report · ഏത് വഴി വന്ന leads ആണ് order ആകുന്നത്?</summary>
    <div className="mt-3 overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1 pr-2">Source</th><th className="pr-2 text-right">Leads</th><th className="pr-2 text-right">Converted</th><th className="pr-2 text-right">Lost</th><th className="pr-2 text-right">Open</th><th className="text-right">Conversion</th></tr></thead>
    <tbody>{bySource.map(x=><tr key={x.s} className="border-t"><td className="py-1 pr-2">{leadSourceLabel(x.s)}</td><td className="pr-2 text-right">{x.total}</td><td className="pr-2 text-right">{x.conv}</td><td className="pr-2 text-right">{x.lost}</td><td className="pr-2 text-right">{x.open}</td><td className="text-right font-semibold">{x.total?Math.round(x.conv*100/x.total):0}%</td></tr>)}</tbody></table></div>
    {reasons.length>0&&<div className="mt-3"><p className="text-sm font-semibold">Lost ആയതിന്റെ കാരണങ്ങൾ</p><ul className="mt-1 space-y-1 text-sm">{reasons.map(([k,n])=><li key={k} className="flex justify-between gap-2 border-b py-1"><span>{k}</span><b>{n}</b></li>)}</ul></div>}
    <p className="mt-2 text-xs text-muted-foreground">മുകളിലെ month filter അനുസരിച്ചാണ് കണക്ക്. Conversion = Quotation ആക്കിയ leads.</p>
  </details>;
}
export default function AdminLeads(){return <OfficeStaffOnly><LeadsPage/></OfficeStaffOnly>;}
