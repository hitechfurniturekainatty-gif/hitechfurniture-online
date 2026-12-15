import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { Loader2, Star } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useSocialLinks } from "@/hooks/useSocialLinks";
import { DEFAULT_GOOGLE_REVIEW_URL } from "@/lib/socialLinks";
import { COMPANY } from "@/lib/companyInfo";
import logo from "@/assets/hitech-logo.jpeg";

type Ctx = { first_name: string | null; order_no: string | null; rating: number | null; comment: string | null };

const LABELS = ["", "മോശം", "തൃപ്തിയില്ല", "കുഴപ്പമില്ല", "നല്ലത്", "വളരെ നല്ലത്"];

/**
 * Customer feedback page (/s/f/:token, same token as the shared quotation).
 * 4–5 stars: offer the Google review link. 1–3 stars: tell them the office will call.
 * Nothing is sent from here; the answer shows on Admin → Feedback.
 */
const SharedFeedback = () => {
  const { token } = useParams<{ token: string }>();
  const { links } = useSocialLinks();
  const googleUrl = links.find(l => l.key === "google")?.url || DEFAULT_GOOGLE_REVIEW_URL;
  const [ctx, setCtx] = useState<Ctx | null>(null);
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    void (async () => {
      const { data, error } = await (supabase as any).rpc("get_feedback_context", { p_token: token });
      if (error || !data) setMissing(true);
      else {
        setCtx(data);
        if (data.rating) { setRating(data.rating); setComment(data.comment ?? ""); setDone(true); }
      }
      setLoading(false);
    })();
  }, [token]);

  const submit = async () => {
    if (!rating || busy) return;
    setBusy(true); setErr(null);
    const { data, error } = await (supabase as any).rpc("submit_customer_feedback", { p_token: token, p_rating: rating, p_comment: comment.trim() || null });
    setBusy(false);
    if (error || !data?.ok) { setErr("Save ആയില്ല. ഒന്നുകൂടി ശ്രമിക്കൂ."); return; }
    setDone(true);
  };

  const openGoogle = () => {
    void (supabase as any).rpc("mark_feedback_google_click", { p_token: token });
    window.open(googleUrl, "_blank", "noopener");
  };

  return <main className="min-h-screen bg-[#f8f5f0] px-4 py-8 text-[#3b2a1e]">
    <div className="mx-auto max-w-md space-y-5 rounded-2xl border bg-white p-6 shadow-sm">
      <div className="flex items-center gap-3">
        <img src={logo} alt="Hitech Furniture" className="h-12 w-auto" />
        <div><p className="font-semibold">{COMPANY.name}</p><p className="text-xs text-muted-foreground">Kalpetta · Wayanad</p></div>
      </div>
      {loading ? <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin" /></div>
        : missing ? <p className="py-6 text-center text-sm">ഈ ലിങ്ക് തുറക്കാൻ കഴിഞ്ഞില്ല. ഷോറൂമിൽ വിളിക്കൂ: {COMPANY.phone}</p>
        : <>
          <div>
            <h1 className="font-display text-2xl">{ctx?.first_name ? `${ctx.first_name}, ` : ""}ഫർണിച്ചർ എങ്ങനെയുണ്ട്?</h1>
            <p className="mt-1 text-sm text-muted-foreground">How was your Hitech order{ctx?.order_no ? ` (${ctx.order_no.split(" / ")[0]})` : ""}? Tap the stars.</p>
          </div>
          <div className="flex justify-center gap-2" role="radiogroup" aria-label="Rating">
            {[1, 2, 3, 4, 5].map(n => <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} star`}
              onClick={() => { setRating(n); setDone(false); }} className="p-1">
              <Star className={`h-10 w-10 ${n <= rating ? "fill-amber-400 text-amber-400" : "text-gray-300"}`} />
            </button>)}
          </div>
          {rating > 0 && <p className="text-center text-sm font-medium">{LABELS[rating]}</p>}
          {!done && rating > 0 && <>
            <Textarea aria-label="Comment" placeholder={rating <= 3 ? "എന്താണ് പ്രശ്നം? ഞങ്ങൾ ശരിയാക്കാം." : "എന്തെങ്കിലും പറയാനുണ്ടോ? (optional)"} value={comment} onChange={e => setComment(e.target.value)} maxLength={1000} />
            <Button className="w-full" disabled={busy} onClick={submit}>{busy ? "Saving…" : "Submit"}</Button>
            {err && <p className="text-center text-sm text-red-600">{err}</p>}
          </>}
          {done && rating >= 4 && <div className="space-y-3 rounded-xl bg-amber-50 p-4 text-center">
            <p className="font-medium">നന്ദി! 🙏</p>
            <p className="text-sm">Google-ൽ ഒരു ചെറിയ review ഇട്ടാൽ വയനാട്ടിലെ മറ്റുള്ളവർക്കും ഞങ്ങളെ കണ്ടെത്താൻ സഹായമാകും.</p>
            <Button className="w-full" onClick={openGoogle}>Google-ൽ review ഇടുക</Button>
          </div>}
          {done && rating <= 3 && <div className="space-y-2 rounded-xl bg-sky-50 p-4 text-center">
            <p className="font-medium">അറിയിച്ചതിന് നന്ദി.</p>
            <p className="text-sm">ഞങ്ങളുടെ ടീം ഉടനെ നിങ്ങളെ വിളിക്കും. അത്യാവശ്യമാണെങ്കിൽ വിളിക്കൂ: {COMPANY.phone}</p>
          </div>}
        </>}
    </div>
  </main>;
};

export default SharedFeedback;
