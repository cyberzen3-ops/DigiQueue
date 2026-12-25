import { useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, CheckCircle2, LoaderCircle, LockKeyhole, Mail, Store, UserRound } from "lucide-react";
import { supabase } from "../lib/supabase";
import { friendlyError } from "../lib/utils";
import { useAuth } from "../context/AuthContext";
import { Button } from "./ui/button";
import { Input, Label } from "./ui/input";

export type AuthRole = "customer" | "owner";
export function AuthDialog({ initialRole = "customer", initialMode = "signup", onClose, onNotice }: { initialRole?: AuthRole; initialMode?: "signup" | "signin"; onClose: () => void; onNotice: (message: string) => void }) {
  const { refreshProfile } = useAuth();
  const [mode, setMode] = useState(initialMode);
  const [role, setRole] = useState<AuthRole>(initialRole);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setLocalNotice] = useState("");

  async function makeOwner() {
    if (!supabase) throw new Error("Supabase is not configured.");
    const { error: ownerError } = await supabase.rpc("become_business_owner");
    if (ownerError) throw ownerError;
    localStorage.removeItem("digiqueue-owner-intent");
    await refreshProfile();
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!supabase) { setError("Add your Supabase settings to .env.local to enable accounts."); return; }
    setBusy(true); setError(""); setLocalNotice("");
    try {
      if (role === "owner") localStorage.setItem("digiqueue-owner-intent", "true");
      if (mode === "signup") {
        const { data, error: authError } = await supabase.auth.signUp({
          email: email.trim(), password,
          options: { data: { full_name: name.trim() }, emailRedirectTo: window.location.origin },
        });
        if (authError) throw authError;
        if (data.session) {
          if (role === "owner") await makeOwner(); else await refreshProfile();
          onNotice(role === "owner" ? "Owner account ready. Add your business to get started." : "Your DigiQueue account is ready.");
          onClose();
        } else {
          setLocalNotice("Check your inbox for the confirmation link. After confirming, sign in here to continue.");
        }
      } else {
        const { error: authError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (authError) throw authError;
        if (role === "owner") await makeOwner(); else await refreshProfile();
        onNotice(`Welcome back${name ? `, ${name.trim().split(" ")[0]}` : ""}.`);
        onClose();
      }
    } catch (caught) { setError(friendlyError(caught)); }
    finally { setBusy(false); }
  }

  async function continueGoogle() {
    if (!supabase) { setError("Add your Supabase settings to .env.local to enable accounts."); return; }
    setBusy(true); setError("");
    if (role === "owner") localStorage.setItem("digiqueue-owner-intent", "true");
    try {
      const { error: authError } = await supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo: window.location.origin } });
      if (authError) throw authError;
    } catch (caught) { if (role === "owner") localStorage.removeItem("digiqueue-owner-intent"); setError(friendlyError(caught)); setBusy(false); }
  }

  return <div className="modal-backdrop" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <section className="modal-panel" role="dialog" aria-modal="true" aria-labelledby="auth-heading">
      <div className="modal-header"><button className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-900" onClick={onClose}><ArrowLeft size={15}/> Back</button><button aria-label="Close" className="grid h-8 w-8 place-items-center rounded-full bg-slate-100 text-slate-500 hover:bg-slate-200" onClick={onClose}>×</button></div>
      <div className="modal-body">
        <div className="mb-5 grid h-12 w-12 place-items-center rounded-2xl bg-blue-50 text-blue-600"><LockKeyhole size={21}/></div>
        <p className="eyebrow"><span className="eyebrow-dot"/> YOUR TIME, YOUR WAY</p>
        <h2 id="auth-heading" className="mt-2 font-display text-2xl font-extrabold tracking-tight text-slate-900">{mode === "signup" ? "Create your account" : "Welcome back"}</h2>
        <p className="mt-2 text-sm leading-6 text-slate-500">{role === "owner" ? "Manage your business and keep your queue moving." : "Join queues from anywhere and spend less time waiting."}</p>

        <div className="my-5 grid grid-cols-2 gap-2 rounded-2xl bg-slate-100 p-1">
          <button type="button" onClick={() => setRole("customer")} className={`flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs font-bold ${role === "customer" ? "bg-white text-blue-700 shadow-sm" : "text-slate-500"}`}><UserRound size={15}/> Customer</button>
          <button type="button" onClick={() => setRole("owner")} className={`flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs font-bold ${role === "owner" ? "bg-white text-blue-700 shadow-sm" : "text-slate-500"}`}><Store size={15}/> Business owner</button>
        </div>

        <form className="grid gap-3.5" onSubmit={submit}>
          {mode === "signup" && <div><Label htmlFor="auth-name">Your name</Label><div className="relative"><UserRound className="absolute left-3 top-3 text-slate-400" size={17}/><Input id="auth-name" className="pl-10" autoComplete="name" required maxLength={100} value={name} onChange={e => setName(e.target.value)} placeholder="Alex Morgan"/></div></div>}
          <div><Label htmlFor="auth-email">Email address</Label><div className="relative"><Mail className="absolute left-3 top-3 text-slate-400" size={17}/><Input id="auth-email" className="pl-10" type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com"/></div></div>
          <div><Label htmlFor="auth-password">Password</Label><div className="relative"><LockKeyhole className="absolute left-3 top-3 text-slate-400" size={16}/><Input id="auth-password" className="pl-10" type="password" autoComplete={mode === "signup" ? "new-password" : "current-password"} minLength={8} required value={password} onChange={e => setPassword(e.target.value)} placeholder="At least 8 characters"/></div></div>
          {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs leading-5 text-red-700">{error}</p>}
          {notice && <p role="status" className="flex gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs leading-5 text-emerald-800"><CheckCircle2 size={16} className="mt-0.5 flex-none"/>{notice}</p>}
          <Button type="submit" variant="accent" size="lg" disabled={busy} className="mt-1 w-full">{busy ? <LoaderCircle size={17} className="animate-spin"/> : null}{mode === "signup" ? "Create account" : "Sign in"}<ArrowRight size={16}/></Button>
        </form>
        <div className="my-4 flex items-center gap-3 text-[10px] font-bold tracking-wider text-slate-400"><span className="h-px flex-1 bg-slate-200"/> OR CONTINUE WITH <span className="h-px flex-1 bg-slate-200"/></div>
        <Button type="button" variant="outline" className="w-full" disabled={busy} onClick={continueGoogle}><span className="font-display text-base font-extrabold text-blue-600">G</span> Continue with Google</Button>
        <p className="mt-5 text-center text-xs text-slate-500">{mode === "signup" ? "Already have an account?" : "New to DigiQueue?"} <button className="font-bold text-blue-700 hover:underline" onClick={() => { setMode(mode === "signup" ? "signin" : "signup"); setError(""); setLocalNotice(""); }}>{mode === "signup" ? "Sign in" : "Create an account"}</button></p>
      </div>
    </section>
  </div>;
}
