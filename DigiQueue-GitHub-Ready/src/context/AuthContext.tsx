import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { supabase, backendSetupMessage } from "../lib/supabase";
import type { Profile } from "../types";

interface AuthValue { session: Session | null; user: User | null; profile: Profile | null; loading: boolean; refreshProfile: () => Promise<void> }
const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshProfile = useCallback(async () => {
    if (!supabase) return;
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setProfile(null); return; }
    const { data, error } = await supabase.from("profiles").select("id, full_name, role, phone, created_at").eq("id", user.id).maybeSingle();
    if (error) throw error;
    setProfile(data as Profile | null);
  }, []);

  useEffect(() => {
    if (!supabase) { setLoading(false); return; }
    let mounted = true;
    void supabase.auth.getSession().then(async ({ data }) => {
      if (!mounted) return;
      setSession(data.session);
      if (data.session) { try { await refreshProfile(); } catch (e) { console.error(e); } }
      if (mounted) setLoading(false);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      if (next) queueMicrotask(() => void refreshProfile().catch(console.error));
      else setProfile(null);
      setLoading(false);
    });
    return () => { mounted = false; subscription.unsubscribe(); };
  }, [refreshProfile]);

  const value = useMemo(() => ({ session, user: session?.user ?? null, profile, loading, refreshProfile }), [session, profile, loading, refreshProfile]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() { const context = useContext(AuthContext); if (!context) throw new Error("useAuth must be used inside AuthProvider"); return context; }
export { backendSetupMessage };
