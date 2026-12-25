import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { ArrowRight, Bell, Building2, Clock3, Compass, Filter, HeartPulse, Landmark, LocateFixed, LogOut, MapPin, Navigation, Search, Scissors, ShieldCheck, Store, TicketCheck, Utensils, Wrench, X } from "lucide-react";
import { useAuth } from "./context/AuthContext";
import { AuthDialog, type AuthRole } from "./components/AuthDialog";
import { BusinessDetailDialog } from "./components/BusinessDetailDialog";
import { Button } from "./components/ui/button";
import { Card } from "./components/ui/card";
import { supabase, backendConfigured, backendSetupMessage, mapsApiKey } from "./lib/supabase";
import { categoryLabel, distanceKm, formatDistance } from "./lib/utils";
import type { AppNotification, Business, Category, QueueToken } from "./types";
import { CATEGORIES } from "./types";

type Page = "discover" | "tokens" | "owner";
type DirectoryRow = Omit<Business,"queue"> & {is_open:boolean;is_paused:boolean;capacity:number;average_service_minutes:number;waiting_count:number;current_token:number|null;estimated_wait_minutes:number};
const CustomerDashboard=lazy(()=>import("./components/CustomerDashboard").then(module=>({default:module.CustomerDashboard})));
const OwnerDashboard=lazy(()=>import("./components/OwnerDashboard").then(module=>({default:module.OwnerDashboard})));
const BusinessMap=lazy(()=>import("./components/BusinessMap").then(module=>({default:module.BusinessMap})));
const categoryIcons:Record<Category,typeof Store>={bank:Landmark,hotel_restaurant:Utensils,hospital_clinic:HeartPulse,salon:Scissors,government_office:Building2,service_centre:Wrench,other:Store};

export default function App(){
  const{user,profile,refreshProfile}=useAuth();
  const[page,setPage]=useState<Page>("discover");
  const[businesses,setBusinesses]=useState<Business[]>([]);
  const[loading,setLoading]=useState(true);
  const[loadError,setLoadError]=useState("");
  const[query,setQuery]=useState("");
  const[category,setCategory]=useState<Category|"all">("all");
  const[sort,setSort]=useState<"nearby"|"popular">("popular");
  const[mapMode,setMapMode]=useState<"map"|"list">("map");
  const[location,setLocation]=useState<{lat:number;lng:number;label:string}|null>(null);
  const[locationBusy,setLocationBusy]=useState(false);
  const[selected,setSelected]=useState<Business|null>(null);
  const[authOpen,setAuthOpen]=useState(false);
  const[authRole,setAuthRole]=useState<AuthRole>("customer");
  const[authMode,setAuthMode]=useState<"signup"|"signin">("signup");
  const[pendingBusinessId,setPendingBusinessId]=useState<string|null>(null);
  const[notifications,setNotifications]=useState<AppNotification[]>([]);
  const[notificationsOpen,setNotificationsOpen]=useState(false);
  const[toast,setToast]=useState("");
  const[ownerUpgradeBusy,setOwnerUpgradeBusy]=useState(false);

  const notify=useCallback((message:string)=>{setToast(message);window.setTimeout(()=>setToast(current=>current===message?"":current),3500);},[]);

  const loadDirectory=useCallback(async()=>{
    if(!supabase){setBusinesses([]);setLoadError("");setLoading(false);return;}
    const client=supabase;
    const{data,error}=await client.rpc("get_public_business_directory");
    if(error){setLoadError(error.message);setLoading(false);return;}
    const rows=(data||[]) as DirectoryRow[];
    const ids=rows.map(row=>row.id);
    const{data:todayHours}=ids.length?await client.from("business_hours").select("business_id,opens_at,closes_at,is_closed").eq("weekday",new Date().getDay()).in("business_id",ids):{data:[]};
    const hoursByBusiness=new Map((todayHours||[]).map(row=>[row.business_id,row]));
    setBusinesses(rows.map(({is_open,is_paused,capacity,average_service_minutes,waiting_count,current_token,estimated_wait_minutes,...business})=>({...business,today_hours:hoursByBusiness.get(business.id)||null,queue:{is_open,is_paused,capacity,average_service_minutes,waiting_count,current_token,estimated_wait_minutes}} as Business)));
    setLoadError("");setLoading(false);
  },[]);

  const loadNotifications=useCallback(async()=>{
    if(!supabase||!user){setNotifications([]);return;}
    const{data,error}=await supabase.from("notifications").select("*").eq("user_id",user.id).order("created_at",{ascending:false}).limit(15);
    if(error){console.error("Notification load failed",error);return;}
    setNotifications((data||[]) as AppNotification[]);
  },[user]);

  useEffect(()=>{void loadDirectory();},[loadDirectory]);
  useEffect(()=>{
    if(!supabase)return;
    const channel=supabase.channel("digiqueue-live")
      .on("postgres_changes",{event:"*",schema:"public",table:"queue_tokens"},()=>{void loadDirectory();})
      .on("postgres_changes",{event:"*",schema:"public",table:"queue_settings"},()=>{void loadDirectory();})
      .on("postgres_changes",{event:"*",schema:"public",table:"business_hours"},()=>{void loadDirectory();})
      .subscribe();
    return()=>{void supabase?.removeChannel(channel);};
  },[loadDirectory]);
  useEffect(()=>{void loadNotifications();},[loadNotifications]);
  useEffect(()=>{
    if(!supabase||!user)return;
    const channel=supabase.channel(`notifications-${user.id}`).on("postgres_changes",{event:"INSERT",schema:"public",table:"notifications",filter:`user_id=eq.${user.id}`},payload=>{
      const notification=payload.new as AppNotification;
      setNotifications(old=>[notification,...old.filter(row=>row.id!==notification.id)].slice(0,15));
      if(notification.kind!=="joined") notify(notification.title);
    }).subscribe();
    return()=>{void supabase?.removeChannel(channel);};
  },[user,notify]);

  useEffect(()=>{
    if(profile?.role!=="customer"||!user||localStorage.getItem("digiqueue-owner-intent")!=="true"||ownerUpgradeBusy||!supabase)return;
    setOwnerUpgradeBusy(true);
    void supabase.rpc("become_business_owner").then(async({error})=>{
      localStorage.removeItem("digiqueue-owner-intent");
      if(error)notify(error.message);else{await refreshProfile();notify("Business owner workspace unlocked.");}
      setOwnerUpgradeBusy(false);
    });
  },[profile?.role,user,ownerUpgradeBusy,refreshProfile,notify]);

  useEffect(()=>{
    if(!user||!pendingBusinessId)return;
    const target=businesses.find(row=>row.id===pendingBusinessId);
    if(target){setSelected(target);setPendingBusinessId(null);}
  },[user,pendingBusinessId,businesses]);

  const visibleBusinesses=useMemo(()=>{
    const needle=query.trim().toLocaleLowerCase();
    const result=businesses.filter(business=>{
      const matchCategory=category==="all"||business.category===category;
      const nearby=!location||distanceKm(location,{lat:business.latitude,lng:business.longitude})<=50;
      const haystack=[business.name,business.category,categoryLabel(business.category),business.description,business.address,business.locality].join(" ").toLocaleLowerCase();
      return matchCategory&&nearby&&(!needle||haystack.includes(needle));
    });
    result.sort((a,b)=>{
      if(location&&sort==="nearby")return distanceKm(location,{lat:a.latitude,lng:a.longitude})-distanceKm(location,{lat:b.latitude,lng:b.longitude});
      return (b.queue?.waiting_count||0)-(a.queue?.waiting_count||0);
    });
    return result;
  },[businesses,query,category,location,sort]);

  const activeCount=notifications.filter(item=>!item.read_at).length;
  function requireAuth(role:AuthRole="customer",mode:"signup"|"signin"="signup"){setAuthRole(role);setAuthMode(mode);setAuthOpen(true);}
  function requestLocation(){
    if(!navigator.geolocation){notify("This browser does not support location sharing.");return;}
    setLocationBusy(true);
    navigator.geolocation.getCurrentPosition(position=>{const next={lat:position.coords.latitude,lng:position.coords.longitude,label:"Your current location"};setLocation(next);setSort("nearby");setLocationBusy(false);notify("Nearby businesses are sorted by distance.");},()=>{setLocationBusy(false);notify("Location access was denied or unavailable.");},{enableHighAccuracy:true,timeout:12000,maximumAge:60000});
  }
  async function markNotificationsRead(){
    if(!supabase||!user)return;
    const client=supabase;
    const unread=notifications.filter(row=>!row.read_at).map(row=>row.id);
    if(unread.length){await Promise.all(unread.map(id=>client.rpc("mark_notification_read",{_notification_id:id})));setNotifications(old=>old.map(row=>({...row,read_at:row.read_at||new Date().toISOString()})));}
  }
  async function signOut(){if(!supabase)return;await supabase.auth.signOut();setPage("discover");notify("You are signed out.");}
  function joined(_token:QueueToken){setSelected(null);setPage("tokens");void loadDirectory();}

  return <div className="app-shell">
    <header className="topbar"><div className="topbar-inner">
      <button className="brand" onClick={()=>setPage("discover")} aria-label="DigiQueue home"><span className="brand-mark"><TicketCheck size={19}/></span><span>Digi<span>Queue</span></span></button>
      <nav className="nav-links" aria-label="Main navigation"><button className={page==="discover"?"active":""} onClick={()=>setPage("discover")}><Compass className="mr-1 inline" size={14}/> Discover</button><button className={page==="tokens"?"active":""} onClick={()=>setPage("tokens")}><TicketCheck className="mr-1 inline" size={14}/> My tokens</button><button className={page==="owner"?"active":""} onClick={()=>setPage("owner")}><Store className="mr-1 inline" size={14}/> Owner studio</button></nav>
      <div className="top-actions relative"><button className="relative grid h-9 w-9 place-items-center rounded-xl text-slate-500 hover:bg-slate-100" aria-label="Notifications" onClick={()=>{setNotificationsOpen(value=>!value);if(!notificationsOpen)void markNotificationsRead();}}><Bell size={17}/>{activeCount>0&&<span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-blue-600 ring-2 ring-white"/>}</button>{notificationsOpen&&<div className="notification-menu"><div className="flex items-center justify-between px-3 py-2"><b className="text-xs text-slate-800">Notifications</b><button className="text-[10px] font-bold text-blue-700" onClick={()=>void loadNotifications()}>Refresh</button></div>{notifications.length===0?<p className="p-4 text-center text-xs text-slate-500">Queue updates will show here.</p>:notifications.slice(0,8).map(item=><div className="notification-row" key={item.id}><b>{item.title}</b><p>{item.message}</p><span className="text-[9px] text-slate-400">{new Date(item.created_at).toLocaleString([], {dateStyle:"medium",timeStyle:"short"})}</span></div>)}</div>}
        {user?<><button className="user-chip" title={user.email||"Account"} onClick={()=>setPage(profile?.role==="owner"?"owner":"tokens")}><span className="avatar">{(profile?.full_name||user.email||"D").slice(0,1).toUpperCase()}</span><span>{profile?.full_name?.split(" ")[0]||"Account"}</span></button><Button variant="ghost" size="icon" aria-label="Sign out" title="Sign out" onClick={()=>void signOut()}><LogOut size={16}/></Button></>:<><Button variant="ghost" size="sm" onClick={()=>requireAuth("customer","signin")}>Sign in</Button><Button variant="accent" size="sm" onClick={()=>requireAuth("customer","signup")}>Get started <ArrowRight size={14}/></Button></>}
      </div>
    </div></header>

    <main className="main-wrap">
      {page==="discover"&&<>
        <section className="hero"><div className="hero-content"><p className="eyebrow"><span className="eyebrow-dot"/> THE SMARTER WAY TO WAIT</p><h1>Skip the line.<br/><span>Keep your day.</span></h1><p className="hero-copy">Find a place that fits your plans, join its queue before you arrive, and get on with what matters.</p><div className="search-box"><div className="search-input-wrap"><Search size={19}/><input aria-label="Search business or location" value={query} onChange={event=>setQuery(event.target.value)} onKeyDown={event=>{if(event.key==="Enter")document.getElementById("directory")?.scrollIntoView({behavior:"smooth"});}} placeholder="Business, service, or neighbourhood"/><button type="button" className="text-slate-400 hover:text-blue-700" aria-label="Clear search" onClick={()=>setQuery("")} hidden={!query}><X size={15}/></button></div><div className="search-separator"/><Button variant="accent" size="lg" onClick={()=>document.getElementById("directory")?.scrollIntoView({behavior:"smooth"})}>Find a business <ArrowRight size={16}/></Button></div><div className="mt-3 flex flex-wrap items-center gap-2 text-[10px] text-slate-500"><button className="inline-flex items-center gap-1.5 font-semibold text-blue-700 hover:underline" onClick={requestLocation} disabled={locationBusy}><LocateFixed size={13}/>{locationBusy?"Finding you…":location?.label||"Use my location"}</button><span>·</span><span>Live waits from DigiQueue businesses</span></div></div></section>

        <section id="directory" className="scroll-mt-24"><div className="section-row"><div><p className="eyebrow"><span className="eyebrow-dot"/> LOCAL DISCOVERY</p><h2 className="mt-2">Good things nearby</h2><p>Search, compare the wait, and save your place.</p></div><div className="hidden items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 sm:flex"><button onClick={()=>setMapMode("list")} className={`rounded-lg px-3 py-2 text-[10px] font-bold ${mapMode==="list"?"bg-blue-50 text-blue-700":"text-slate-500"}`}>List</button><button onClick={()=>setMapMode("map")} className={`rounded-lg px-3 py-2 text-[10px] font-bold ${mapMode==="map"?"bg-blue-50 text-blue-700":"text-slate-500"}`}>Map & list</button></div></div>
          <div className="category-row" aria-label="Filter businesses by category"><button className={`category-pill ${category==="all"?"selected":""}`} onClick={()=>setCategory("all")}><Filter size={14}/> All places</button>{CATEGORIES.map(item=>{const Icon=categoryIcons[item.id];return <button className={`category-pill ${category===item.id?"selected":""}`} key={item.id} onClick={()=>setCategory(item.id)}><Icon size={14}/>{item.label}</button>;})}</div>
          {!backendConfigured&&<Card className="mb-4 flex flex-wrap items-center justify-between gap-3 border-blue-100 bg-blue-50/70 p-4"><div><b className="text-xs text-slate-800">Connect your Supabase project</b><p className="mt-1 text-[10px] text-slate-600">{backendSetupMessage()}</p></div><span className="rounded-full bg-white px-2.5 py-1 text-[9px] font-bold text-blue-700">SETUP REQUIRED</span></Card>}
          {loadError&&<Card className="mb-4 flex flex-wrap items-center justify-between gap-3 border-red-200 bg-red-50 p-4"><div><b className="text-xs text-red-800">The directory could not load</b><p className="mt-1 text-[10px] text-red-700">{loadError}</p></div><Button variant="outline" size="sm" onClick={()=>{setLoading(true);void loadDirectory();}}>Try again</Button></Card>}
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><span className="text-[10px] font-bold uppercase tracking-widest text-slate-400">{loading?"Loading businesses…":`${visibleBusinesses.length} ${visibleBusinesses.length===1?"business":"businesses"} ${location?"near you":"on DigiQueue"}`}</span><div className="flex items-center gap-2"><select aria-label="Sort businesses" className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-[10px] font-semibold text-slate-600" value={sort} onChange={e=>setSort(e.target.value as "popular"|"nearby")}><option value="popular">Most active</option><option value="nearby" disabled={!location}>Nearest</option></select><button className="grid h-8 w-8 place-items-center rounded-lg border border-slate-200 bg-white text-slate-500 sm:hidden" aria-label="Toggle map" onClick={()=>setMapMode(mapMode==="map"?"list":"map")}><MapPin size={14}/></button></div></div>
          <div className="discover-layout" style={mapMode==="list"?{gridTemplateColumns:"1fr"}:undefined}>
            <div className="business-list">{loading?Array.from({length:3},(_,i)=><Card key={i} className="p-4"><div className="flex gap-3"><div className="loading-bar h-[74px] w-[74px] rounded-2xl"/><div className="flex-1"><div className="loading-bar w-1/2"/><div className="mt-3 loading-bar w-3/4"/><div className="mt-3 loading-bar w-1/3"/></div></div></Card>):visibleBusinesses.length?visibleBusinesses.map(business=><BusinessCard key={business.id} business={business} distance={location?formatDistance(distanceKm(location,{lat:business.latitude,lng:business.longitude})):null} onOpen={()=>setSelected(business)}/>):<Card className="empty-state"><div className="grid h-12 w-12 place-items-center rounded-2xl bg-blue-50 text-blue-600"><Search size={20}/></div><h3>{businesses.length?"No matching places":"DigiQueue is ready for your neighborhood"}</h3><p>{businesses.length?"Try a different business name, service, category, or location.":"Published businesses with active profiles will appear here. Business owners can add the first listing."}</p>{businesses.length>0?<Button variant="outline" size="sm" onClick={()=>{setQuery("");setCategory("all");}}>Clear filters</Button>:<Button variant="accent" size="sm" onClick={()=>setPage("owner")}>List a business <ArrowRight size={14}/></Button>}</Card>}</div>
            {mapMode==="map"&&<Card className="map-card"><div className="map-frame">{mapsApiKey&&visibleBusinesses.length>0?<Suspense fallback={<MapFallback hasKey count={visibleBusinesses.length} onLocation={requestLocation}/>}><BusinessMap apiKey={mapsApiKey} businesses={visibleBusinesses} center={location?{lat:location.lat,lng:location.lng}:{lat:visibleBusinesses[0]?.latitude||20.5937,lng:visibleBusinesses[0]?.longitude||78.9629}} onSelect={setSelected}/></Suspense>:<MapFallback hasKey={!!mapsApiKey} count={visibleBusinesses.length} onLocation={requestLocation}/>}</div><div className="map-legend"><span><i/> DigiQueue business</span><span><i style={{background:"#22c55e"}}/> Open queue</span><span><Navigation size={12}/> Select a pin to see the queue</span></div></Card>}
          </div>
        </section>

        <section className="mt-11"><div className="section-row"><div><p className="eyebrow"><span className="eyebrow-dot"/> HOW IT WORKS</p><h2 className="mt-2">A little less waiting. A lot more day.</h2></div></div><div className="grid gap-3 md:grid-cols-3">{[[Search,"Find your place","Search nearby businesses by name, service, or category."],[TicketCheck,"Join the queue","Choose a service and get a live token in seconds."],[Clock3,"Arrive at the right time","Follow your place and head over as your turn gets close."]].map(([Icon,title,copy],index)=>{const StepIcon=Icon as typeof Search;return <Card className="p-5" key={String(title)}><div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600"><StepIcon size={18}/></div><div className="mt-4 text-[9px] font-extrabold uppercase tracking-widest text-blue-600">STEP 0{index+1}</div><h3 className="mt-1 font-display text-sm font-extrabold">{String(title)}</h3><p className="mt-1.5 text-xs leading-5 text-slate-500">{String(copy)}</p></Card>;})}</div></section>
        <section className="mt-12 grid gap-5 rounded-3xl bg-[#14233c] p-6 text-white md:grid-cols-2 md:p-9"><div><p className="text-[10px] font-bold uppercase tracking-[1.5px] text-blue-300">FOR CUSTOMERS</p><h2 className="mt-3 font-display text-2xl font-extrabold">Make time for the good parts.</h2><p className="mt-2 max-w-md text-xs leading-6 text-slate-300">See live queue conditions, keep your token in your pocket, and let the day happen while your place is saved.</p><Button className="mt-5 bg-white text-blue-800 hover:bg-blue-50" onClick={()=>setPage("tokens")}>View my tokens <ArrowRight size={14}/></Button></div><div className="border-t border-white/15 pt-5 md:border-l md:border-t-0 md:pl-8 md:pt-0"><p className="text-[10px] font-bold uppercase tracking-[1.5px] text-blue-300">FOR BUSINESS OWNERS</p><h2 className="mt-3 font-display text-2xl font-extrabold">Welcome customers on your terms.</h2><p className="mt-2 max-w-md text-xs leading-6 text-slate-300">Publish services and hours, pause a busy line, and call each customer when it is time.</p><Button variant="outline" className="mt-5 border-white/30 bg-transparent text-white hover:bg-white/10" onClick={()=>setPage("owner")}>Open owner studio <ArrowRight size={14}/></Button></div></section>
      </>}
      <Suspense fallback={<Card className="mt-8 p-6"><div className="loading-bar w-1/3"/><div className="mt-4 loading-bar w-full"/></Card>}>
        {page==="tokens"&&<CustomerDashboard user={user} onSignIn={()=>requireAuth("customer","signin")} onToast={notify}/>}
        {page==="owner"&&<OwnerDashboard user={user} onSignIn={()=>requireAuth("owner","signup")} onToast={notify}/>}
      </Suspense>
      <footer className="footer"><span>Skip the line. Save your time.</span><span className="flex items-center gap-1.5"><ShieldCheck size={12}/> Your queue data stays protected by Supabase policies.</span><span>© {new Date().getFullYear()} DigiQueue</span></footer>
    </main>

    {selected&&<BusinessDetailDialog business={businesses.find(row=>row.id===selected.id)||selected} authenticated={!!user} onClose={()=>setSelected(null)} onRequireLogin={()=>{setPendingBusinessId(selected.id);setSelected(null);requireAuth("customer","signin");}} onJoined={joined} onNotice={notify}/>}
    {authOpen&&<AuthDialog initialRole={authRole} initialMode={authMode} onClose={()=>setAuthOpen(false)} onNotice={notify}/>}
    {toast&&<div role="status" className="toast">{toast}</div>}
  </div>;
}

function BusinessCard({business,distance,onOpen}:{business:Business;distance:string|null;onOpen:()=>void}){
  const Icon=categoryIcons[business.category]||Store;const queue=business.queue;const open=!!queue?.is_open&&!queue.is_paused;
  const todayHours=business.today_hours?.is_closed?"Closed today":business.today_hours?.opens_at&&business.today_hours.closes_at?`Today ${business.today_hours.opens_at.slice(0,5)}–${business.today_hours.closes_at.slice(0,5)}`:"Hours not listed";
  return <Card className="business-card"><button className="business-card-body w-full text-left" onClick={onOpen} aria-label={`Open ${business.name} details`}><span className="business-art"><Icon/></span><span className="business-info"><h3>{business.name}</h3><span className="business-meta"><span>{categoryLabel(business.category)}</span><span>·</span><span className="inline-flex items-center gap-1"><MapPin size={11}/>{business.locality}</span>{distance&&<><span>·</span><span>{distance}</span></>}</span><p>{business.description||business.address}</p></span></button><div className="business-bottom"><div className="queue-summary"><i className={`status-dot ${open?"":"closed"}`}/><span className={open?"open-status":"closed-status"}>{queue?.is_paused?"Paused":queue?.is_open?open?"Open now":"Queue closed":"Closed"}</span><span>·</span><span>{queue?.waiting_count||0} waiting</span><span>·</span><span>{queue?.estimated_wait_minutes||0} min</span><span>·</span><span>{todayHours}</span></div><Button size="sm" variant="ghost" onClick={onOpen}>View queue <ArrowRight size={13}/></Button></div></Card>;
}

function MapFallback({hasKey,count,onLocation}:{hasKey:boolean;count:number;onLocation:()=>void}){return <div className="map-fallback"><span className="map-fallback-icon"><MapPin size={22}/></span><strong>{hasKey?"Businesses on the map":"See your neighborhood"}</strong><p>{hasKey?`${count} published businesses are ready to explore. Select a location pin when the map is available.`:"Add a Google Maps JavaScript API key to show interactive business pins. You can still open directions from every business profile."}</p>{!hasKey&&<a href="https://console.cloud.google.com/google/maps-apis" target="_blank" rel="noreferrer" className="mb-3 text-[10px] font-bold text-blue-700 hover:underline">Google Maps setup ↗</a>}<button className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[10px] font-bold text-slate-600 hover:border-blue-300 hover:text-blue-700" onClick={onLocation}><LocateFixed size={13}/> Use my location</button></div>;}
