import { useCallback, useEffect, useState } from "react";
import { ArrowUpRight, BellRing, CalendarDays, Clock3, MapPin, TicketCheck, XCircle } from "lucide-react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import { categoryLabel } from "../lib/utils";
import type { QueueToken, TokenPosition } from "../types";
import { Button } from "./ui/button";
import { Card } from "./ui/card";

type ViewToken = QueueToken & { position?: TokenPosition | null };
const activeStatuses = ["waiting", "called"];

export function CustomerDashboard({ user, onSignIn, onToast }: { user: User | null; onSignIn: () => void; onToast: (message: string) => void }) {
  const [tokens, setTokens] = useState<ViewToken[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!supabase || !user) { setTokens([]); return; }
    const client = supabase;
    setLoading(true); setError("");
    const { data, error: queryError } = await client.from("queue_tokens").select("*, businesses(id,name,category,address,locality), business_services(name)").eq("user_id", user.id).order("created_at", { ascending: false }).limit(50);
    if (queryError) { setError(queryError.message); setLoading(false); return; }
    const rows = (data || []) as ViewToken[];
    const positioned = await Promise.all(rows.filter(t => activeStatuses.includes(t.status)).map(async token => {
      const { data: position } = await client.rpc("get_token_position", { _token_id: token.id });
      return { tokenId: token.id, position: (position as TokenPosition[] | null)?.[0] || null };
    }));
    const positionById = new Map(positioned.map(p => [p.tokenId,p.position]));
    setTokens(rows.map(token => ({ ...token, position: positionById.get(token.id) })));
    setLoading(false);
  }, [user]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!supabase || !user) return;
    const channel = supabase.channel(`customer-tokens-${user.id}`).on("postgres_changes", { event: "*", schema: "public", table: "queue_tokens", filter: `user_id=eq.${user.id}` }, () => { void load(); }).subscribe();
    return () => { void supabase?.removeChannel(channel); };
  }, [user, load]);

  async function cancel(token: ViewToken) {
    if (!supabase) return;
    setBusyId(token.id);
    const { error: actionError } = await supabase.rpc("advance_queue_token", { _token_id: token.id, _action: "cancelled" });
    setBusyId(null);
    if (actionError) { setError(actionError.message); return; }
    onToast(`Token #${token.token_number} cancelled.`);
    await load();
  }

  if (!user) return <Card className="mx-auto mt-10 max-w-xl p-8 text-center"><div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-blue-50 text-blue-600"><TicketCheck size={22}/></div><h2 className="mt-4 font-display text-xl font-extrabold">Your queues stay in one place</h2><p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-slate-500">Sign in to follow active tokens, cancel a visit, and revisit previous bookings.</p><Button variant="accent" className="mt-5" onClick={onSignIn}>Sign in to view tokens <ArrowUpRight size={15}/></Button></Card>;

  const active = tokens.filter(token => activeStatuses.includes(token.status));
  const history = tokens.filter(token => !activeStatuses.includes(token.status));
  return <div className="animate-fade-in">
    <div className="view-head"><div><p className="eyebrow"><span className="eyebrow-dot"/> CUSTOMER DASHBOARD</p><h1>Your queue, your time.</h1><p>See your live place and know when it’s time to head over.</p></div><Button variant="outline" onClick={() => void load()}><Clock3 size={15}/> Refresh</Button></div>
    {error && <p role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">{error}</p>}
    {loading && !tokens.length ? <div className="grid gap-3"><Card className="p-5"><div className="loading-bar w-1/3"/><div className="mt-4 loading-bar w-2/3"/><div className="mt-4 loading-bar w-full"/></Card></div> : null}
    {!loading && active.length === 0 && <Card className="empty-state"><div className="grid h-12 w-12 place-items-center rounded-2xl bg-blue-50 text-blue-600"><TicketCheck size={22}/></div><h3>No active tokens yet</h3><p>Choose a business nearby and join its open queue. Your token will appear here instantly.</p></Card>}
    <div className="grid gap-3">{active.map(token => {
      const venue = token.businesses;
      const ahead = token.position?.parties_ahead ?? (token.status === "called" ? 0 : 0);
      const progress = token.status === "called" ? 100 : Math.max(8, Math.min(93, 100 / (ahead + 2)));
      return <Card key={token.id} className="token-card mt-3">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-[10px] font-bold uppercase tracking-widest text-blue-600">{token.status === "called" ? "You’re up" : "Active queue token"}</p><h2 className="mt-1 font-display text-lg font-extrabold text-slate-900">{venue?.name || "DigiQueue business"}</h2><p className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-500"><MapPin size={13}/>{venue?.address}{venue?.locality ? ` · ${venue.locality}` : ""}</p></div><span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${token.status === "called" ? "bg-emerald-50 text-emerald-700" : "bg-blue-50 text-blue-700"}`}>{token.status === "called" ? "Your turn" : "In line"}</span></div>
        <div className="mt-5 grid gap-5 sm:grid-cols-[1fr_170px] sm:items-center"><div><div className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Your token</div><div className="token-number">#{token.token_number}</div><div className="token-progress"><span style={{ width: `${progress}%` }}/></div><div className="flex justify-between text-[9px] text-slate-400"><span>Joined {new Date(token.created_at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</span><span>{token.service_id ? token.business_services?.name || "Selected service" : "General queue"}</span></div></div><div className="grid grid-cols-2 gap-2"><div className="token-fact"><b>{token.status === "called" ? "Now" : ahead + 1}</b><span>queue position</span></div><div className="token-fact"><b>{ahead}</b><span>people ahead</span></div><div className="token-fact"><b>{token.position?.current_token ? `#${token.position.current_token}` : "—"}</b><span>now serving</span></div><div className="token-fact"><b>{token.status === "called" ? "Please go" : `${token.position?.estimated_wait_minutes ?? token.estimated_minutes} min`}</b><span>estimated wait</span></div></div></div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4"><span className="inline-flex items-center gap-1.5 text-[10px] text-slate-500"><BellRing size={13} className="text-blue-600"/> Live queue updates are on</span><div className="flex gap-2">{venue && <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${venue.name}, ${venue.address}, ${venue.locality}`)}`} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-200 px-3 text-[10px] font-bold text-slate-600"><MapPin size={13}/> Directions</a>}<Button variant="outline" size="sm" disabled={busyId === token.id} onClick={() => void cancel(token)}><XCircle size={14}/> {busyId === token.id ? "Cancelling…" : "Cancel token"}</Button></div></div>
      </Card>;
    })}</div>
    <div className="mt-8"><div className="section-row"><div><h2>Booking history</h2><p>Previous visits and queue outcomes.</p></div><CalendarDays size={18} className="text-slate-400"/></div>
      {history.length === 0 && !loading ? <p className="rounded-xl border border-dashed border-slate-300 p-5 text-center text-xs text-slate-500">Completed and cancelled tokens will show here.</p> : <div className="grid gap-2">{history.map(token => <Card key={token.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"><div><b className="text-xs text-slate-800">{token.businesses?.name || "Business"}</b><p className="mt-1 text-[10px] text-slate-500">#{token.token_number} · {new Date(token.created_at).toLocaleDateString()} · {token.business_services?.name || categoryLabel(token.businesses?.category || "other")}</p></div><span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${token.status === "served" ? "bg-emerald-50 text-emerald-700" : token.status === "cancelled" ? "bg-slate-100 text-slate-600" : "bg-amber-50 text-amber-700"}`}>{token.status}</span></Card>)}</div>}
    </div>
  </div>;
}
