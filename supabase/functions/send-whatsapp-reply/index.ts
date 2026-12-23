import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

// n8n workflow "[WA] Website Inbox Send". It only receives an outbox id and
// sends the message stored under that id, once.
const SEND_WEBHOOK = "https://n8n.hitechfurniture.online/webhook/wa-inbox-send";
const REPLY_WINDOW_MS = 24 * 3600 * 1000;

const cleanPhone = (value: string) => value.replace(/\D/g, "");

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const anonKey = Deno.env.get("SUPABASE_PUBLISHABLE_KEY") || Deno.env.get("SUPABASE_ANON_KEY");
    if (!url || !serviceKey || !anonKey) return json({ error: "Server not configured" }, 500);

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "Missing auth" }, 401);

    const caller = createClient(url, anonKey, { global: { headers: { Authorization: authHeader } } });
    const { data: userData, error: userErr } = await caller.auth.getUser();
    if (userErr || !userData.user) return json({ error: "Invalid session" }, 401);

    const admin = createClient(url, serviceKey);
    const userId = userData.user.id;
    const [{ data: isAdmin }, { data: isStaff }] = await Promise.all([
      admin.rpc("has_role", { _user_id: userId, _role: "admin" }),
      admin.rpc("has_role", { _user_id: userId, _role: "staff" }),
    ]);
    if (!isAdmin && !isStaff) return json({ error: "Office staff only" }, 403);

    const body = await req.json().catch(() => ({}));
    const phone = cleanPhone(String(body?.phone ?? ""));
    const message = String(body?.message ?? "").trim();
    const customerName = body?.customer_name ? String(body.customer_name).trim() : null;

    if (phone.length < 8 || phone.length > 15) return json({ error: "Invalid phone number" }, 400);
    if (!message) return json({ error: "Message is required" }, 400);
    if (message.length > 4096) return json({ error: "Message is too long" }, 400);

    // WhatsApp delivers free text only within 24 hours of the customer's last message.
    const { data: lastIn, error: lastInErr } = await admin
      .from("whatsapp_messages")
      .select("created_at")
      .eq("phone", phone)
      .eq("direction", "incoming")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (lastInErr) return json({ ok: false, error: "Could not check the chat. Please try again." });
    if (!lastIn || Date.now() - new Date(lastIn.created_at).getTime() > REPLY_WINDOW_MS) {
      return json({
        ok: false,
        reason: "window_closed",
        error: "Customer-ന്റെ അവസാന message കഴിഞ്ഞ് 24 മണിക്കൂർ കഴിഞ്ഞു. WhatsApp ഇനി ഇത് അനുവദിക്കില്ല, customer-നെ വിളിക്കുക.",
      });
    }

    const { data: queued, error: queueErr } = await admin
      .from("whatsapp_outbox")
      .insert({ phone, message, staff_user_id: userId })
      .select("id")
      .single();
    if (queueErr || !queued) return json({ ok: false, error: "Could not queue the message. Please try again." });

    let ok = false;
    let providerMessageId: string | null = null;
    let failure: string | null = null;
    try {
      const r = await fetch(SEND_WEBHOOK, {
        method: "POST",
        signal: AbortSignal.timeout(20000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: queued.id }),
      });
      const payload = await r.json().catch(() => null);
      ok = r.ok && payload?.ok === true;
      providerMessageId = payload?.message_id ?? null;
      if (!ok) failure = payload?.error || `HTTP ${r.status}`;
    } catch (e) {
      failure = e instanceof Error ? e.message : "Send request failed";
    }

    await Promise.all([
      admin.from("whatsapp_outbox").update({ status: ok ? "sent" : "failed" }).eq("id", queued.id),
      admin.from("whatsapp_send_logs").insert({
        phone,
        gateway: "n8n",
        status: ok ? "success" : "failed",
        error_message: failure,
        provider_message_id: providerMessageId,
        staff_user_id: userId,
      }),
    ]);

    if (!ok) return json({ ok: false, error: `WhatsApp send failed: ${failure}` });

    // sender_type "staff" also pauses the AI in this chat for 2 hours (database trigger).
    const { data: inserted, error: insertErr } = await admin
      .from("whatsapp_messages")
      .insert({
        phone,
        customer_name: customerName,
        direction: "outgoing",
        message_text: message,
        sender_type: "staff",
        sent_by: userId,
      })
      .select("id,phone,customer_name,direction,message_text,created_at")
      .single();

    return json({
      ok: true,
      gateway: "n8n",
      message: insertErr ? null : inserted,
      warning: insertErr ? "Message sent but local chat history update failed" : undefined,
      provider_message_id: providerMessageId,
    });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Unknown error" }, 500);
  }
});
