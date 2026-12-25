import { useEffect, useState } from "react";
import { ArrowRight, Clock3, MapPin, Navigation, Phone, Users, X } from "lucide-react";
import { supabase } from "../lib/supabase";
import { categoryLabel, mapsSearchUrl, money } from "../lib/utils";
import type { Business, BusinessHour, BusinessImage, BusinessService, QueueToken } from "../types";
import { Button } from "./ui/button";
import { Card } from "./ui/card";

export function BusinessDetailDialog({ business, authenticated, onClose, onRequireLogin, onJoined, onNotice }: {
  business: Business; authenticated: boolean; onClose: () => void; onRequireLogin: () => void;
  onJoined: (token: QueueToken) => void; onNotice: (message: string) => void;
}) {
  const [services, setServices] = useState<BusinessService[]>([]);
  const [hours, setHours] = useState<BusinessHour[]>([]);
  const [images, setImages] = useState<BusinessImage[]>([]);
  const [serviceId, setServiceId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!supabase) return;
    let alive = true;
    void Promise.all([
      supabase.from("business_services").select("*").eq("business_id", business.id).eq("is_active", true).order("name"),
      supabase.from("business_hours").select("*").eq("business_id", business.id).order("weekday"),
      supabase.from("business_images").select("*").eq("business_id", business.id).order("sort_order"),
    ]).then(([serviceResult, hourResult, imageResult]) => {
      if (!alive) return;
      if (serviceResult.data) setServices(serviceResult.data as BusinessService[]);
      if (hourResult.data) setHours(hourResult.data as BusinessHour[]);
      if (imageResult.data) setImages(imageResult.data as BusinessImage[]);
    });
    return () => { alive = false; };
  }, [business.id]);

  async function join() {
    if (!authenticated) { onRequireLogin(); return; }
    if (!supabase) return;
    setBusy(true); setError("");
    const { data, error: joinError } = await supabase.rpc("join_queue", {
      _business_id: business.id, _service_id: serviceId || null, _display_name: null,
    });
    setBusy(false);
    if (joinError) { setError(joinError.message); return; }
    onNotice(`Token #${(data as QueueToken).token_number} confirmed at ${business.name}.`);
    onJoined(data as QueueToken);
  }

  const currentHours = hours.find(row => row.weekday === new Date().getDay());
  const queue = business.queue;
  const canJoin = !!queue?.is_open && !queue.is_paused && (queue.waiting_count ?? 0) < (queue.capacity ?? 0);

  return <div className="modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="modal-panel modal-wide" role="dialog" aria-modal="true" aria-labelledby="business-title">
      <div className="modal-header"><span className="eyebrow"><span className="eyebrow-dot"/> BUSINESS PROFILE</span><button aria-label="Close" className="grid h-9 w-9 place-items-center rounded-full bg-slate-100 text-slate-600 hover:bg-slate-200" onClick={onClose}><X size={17}/></button></div>
      <div className="modal-body">
        <div className="grid gap-5 md:grid-cols-[1fr_255px]">
          <div>
            <div className="flex flex-wrap items-start justify-between gap-3"><div><div className="mb-2 inline-flex rounded-full bg-blue-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-blue-700">{categoryLabel(business.category)}</div><h2 id="business-title" className="font-display text-2xl font-extrabold tracking-tight text-slate-900">{business.name}</h2><p className="mt-1.5 flex items-center gap-1.5 text-xs text-slate-500"><MapPin size={14}/>{business.address}, {business.locality}</p></div></div>
            <p className="mt-4 text-sm leading-6 text-slate-600">{business.description || "Join this business’s digital line and track your place from anywhere."}</p>
            {images.length > 0 && <div className="mt-4 grid grid-cols-3 gap-2">{images.map(image => <img key={image.id} src={image.image_url} alt={image.alt_text || business.name} className="h-24 w-full rounded-xl object-cover" loading="lazy"/>)}</div>}
            <div className="mt-5 grid gap-2 sm:grid-cols-2">
              <Card className="p-3.5"><div className="flex items-center gap-2 text-xs font-bold text-slate-700"><Clock3 size={15} className="text-blue-600"/> Today’s hours</div><p className="mt-1.5 text-xs text-slate-500">{!currentHours ? "Hours not listed" : currentHours.is_closed ? "Closed today" : `${currentHours.opens_at?.slice(0,5)} – ${currentHours.closes_at?.slice(0,5)}`}</p></Card>
              <Card className="p-3.5"><div className="flex items-center gap-2 text-xs font-bold text-slate-700"><Phone size={15} className="text-blue-600"/> Contact</div><p className="mt-1.5 text-xs text-slate-500">{business.phone || "Phone not listed"}</p></Card>
            </div>
            <div className="mt-5 flex flex-wrap items-center justify-between gap-2"><h3 className="font-display text-sm font-extrabold text-slate-900">Services</h3><a href={mapsSearchUrl(business)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-700 hover:underline"><Navigation size={14}/> Directions</a></div>
            {services.length ? <div className="mt-2 grid gap-2">{services.map(service => <button type="button" key={service.id} onClick={() => setServiceId(serviceId === service.id ? "" : service.id)} className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-3 text-left transition ${serviceId === service.id ? "border-blue-300 bg-blue-50" : "border-slate-200 hover:border-slate-300"}`}><span><b className="block text-xs text-slate-800">{service.name}</b><span className="mt-1 block text-[10px] text-slate-500">{service.description || `${service.estimated_minutes} min estimated service`}</span></span><span className="whitespace-nowrap text-xs font-bold text-slate-700">{money(service.price)}</span></button>)}</div> : <p className="mt-2 rounded-xl bg-slate-50 p-3 text-xs text-slate-500">No services listed. You can still join the general queue.</p>}
          </div>
          <Card className="h-fit overflow-hidden border-blue-100 bg-gradient-to-b from-blue-50 to-white">
            <div className="border-b border-blue-100/70 p-4"><div className="flex items-center gap-2 text-xs font-bold text-slate-600"><Users size={15} className="text-blue-600"/> LIVE QUEUE</div><div className="mt-4 flex items-end justify-between"><strong className="font-display text-4xl font-extrabold tracking-tight text-slate-900">{queue?.waiting_count ?? 0}</strong><span className="pb-1 text-[11px] text-slate-500">waiting now</span></div><div className="mt-1 text-[11px] text-slate-500">{queue?.current_token ? `Now serving #${queue.current_token}` : "No token being served"}</div></div>
            <div className="grid grid-cols-2 gap-2 p-4"><div className="rounded-xl bg-white p-3"><b className="block font-display text-lg text-slate-800">{queue?.estimated_wait_minutes ?? 0} min</b><span className="text-[9px] font-semibold uppercase tracking-wide text-slate-400">Estimated wait</span></div><div className="rounded-xl bg-white p-3"><b className="block font-display text-lg text-slate-800">{queue?.capacity ?? 0}</b><span className="text-[9px] font-semibold uppercase tracking-wide text-slate-400">Queue capacity</span></div></div>
            <div className="px-4 pb-4"><p className={`mb-3 flex items-center gap-2 text-[11px] font-semibold ${canJoin ? "text-emerald-700" : "text-amber-700"}`}><i className={`status-dot ${canJoin ? "" : "closed"}`}/>{queue?.is_paused ? "Queue paused" : queue?.is_open ? canJoin ? "Accepting customers" : "Queue at capacity" : "Queue currently closed"}</p>
              {error && <p role="alert" className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-[10px] text-red-700">{error}</p>}
              <Button variant="accent" className="w-full" disabled={!canJoin || busy} onClick={join}>{busy ? "Joining…" : authenticated ? "Join this queue" : "Sign in to join"}<ArrowRight size={15}/></Button>
              <p className="mt-2 text-center text-[9px] leading-4 text-slate-400">Your token is reserved securely and appears in your customer dashboard.</p>
            </div>
          </Card>
        </div>
      </div>
    </section>
  </div>;
}
