import { createContext, useCallback, useContext, useEffect, useState, ReactNode } from 'react';
import { supabase } from '@/integrations/supabase/client';
import type { User, Session } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { isSupabaseNetworkError, isSupabaseUnavailable, markSupabaseAvailable, markSupabaseUnavailable } from '@/integrationssupabase/runtime';
import { useSupabaseRealtimeRefresh } from '@/hooks/useSupabaseRealtimeRefresh';
import { resetOrdersSummaryMetrics } from '@/lib/ordersSummaryStore';

type AppRole = string;
type AuthMode = 'session' | 'demo';

const LOCAL_DEMO_AUTH_KEY = 'cloud_kitchen_demo_session';
const AUTH_CACHE_KEY = 'cloud_kitchen_auth_cache';
const SESSION_BOOTSTRAP_TIMEOUT_MS = 1500;
const AUTH_HYDRATION_TIMEOUT_MS = 2500;

type LocalDemoAuthState = {
  role: AppRole;
  displayName: string;
  email: string;
};

type CachedSessionAuthState = {
  userId: string;
  role: AppRole | null;
  displayName: string;
  pagePermissions: string[];
  brandIds: string[];
};

function readLocalDemoAuthState(): LocalDemoAuthState | null {
  try {
    const rawValue = sessionStorage.getItem(LOCAL_DEMO_AUTH_KEY);
    if (!rawValue) {
      return null;
    }

    const parsed = JSON.parse(rawValue) as Partial<LocalDemoAuthState>;
    if (!parsed || typeof parsed.role !== 'string' || typeof parsed.displayName !== 'string' || typeof parsed.email !== 'string') {
      return null;
    }

    return {
      role: parsed.role,
      displayName: parsed.displayName,
      email: parsed.email,
    };
  } catch {
    return null;
  }
}

function readCachedSessionAuthState(userId: string): CachedSessionAuthState | null {
  try {
    const rawValue = sessionStorage.getItem(AUTH_CACHE_KEY);
    if (!rawValue) {
      return null;
    }

    const parsed = JSON.parse(rawValue) as Partial<CachedSessionAuthState>;
    if (
      !parsed ||
      parsed.userId !== userId ||
      typeof parsed.displayName !== 'string' ||
      !Array.isArray(parsed.pagePermissions)
    ) {
      return null;
    }

    return {
      userId,
      role: typeof parsed.role === 'string' ? parsed.role : null,
      displayName: parsed.displayName,
      pagePermissions: parsed.pagePermissions.filter((page): page is string => typeof page === 'string'),
      brandIds: Array.isArray(parsed.brandIds)
        ? parsed.brandIds.filter((brandId): brandId is string => typeof brandId === 'string')
        : [],
    };
  } catch {
    return null;
  }
}

function writeCachedSessionAuthState(state: CachedSessionAuthState) {
  sessionStorage.setItem(AUTH_CACHE_KEY, JSON.stringify(state));
}

function clearCachedSessionAuthState() {
  sessionStorage.removeItem(AUTH_CACHE_KEY);
}

function buildLocalDemoUser(email: string) {
  return {
    id: 'local-demo-owner',
    app_metadata: {},
    user_metadata: { display_name: 'مالك تجريبي' },
    aud: 'authenticated',
    created_at: new Date(0).toISOString(),
    email,
  } as User;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string) {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(message)), timeoutMs);

    promise.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        window.clearTimeout(timer);
        reject(error);
      },
    );
  });
}

interface AuthState {
  user: User | null;
  session: Session | null;
  role: AppRole | null;
  displayName: string;
  pagePermissions: string[];
  brandIds: string[];
  authMode: AuthMode;
  isDemoMode: boolean;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signInAsLocalDemo: () => boolean;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthState | undefined>(undefined);

export function isBrandScopedUser(
  auth: { role?: string | null; isDemoMode?: boolean } | null | undefined,
): boolean {
  return Boolean(auth && !auth.isDemoMode && auth.role && auth.role !== 'owner');
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [role, setRole] = useState<AppRole | null>(null);
  const [displayName, setDisplayName] = useState('');
  const [pagePermissions, setPagePermissions] = useState<string[]>([]);
  const [brandIds, setBrandIds] = useState<string[]>([]);
  const [authMode, setAuthMode] = useState<AuthMode>('session');
  const [loading, setLoading] = useState(true);

  const applyLocalDemoAuth = (demoState: LocalDemoAuthState | null) => {
    if (!demoState) {
      return false;
    }

    markSupabaseUnavailable();
    clearCachedSessionAuthState();
    setUser(buildLocalDemoUser(demoState.email));
    setSession(null);
    setRole(demoState.role);
    setDisplayName(demoState.displayName);
    setPagePermissions([]);
    setBrandIds([]);
    setAuthMode('demo');
    return true;
  };

  const applyCachedSessionAuth = (cachedState: CachedSessionAuthState) => {
    setRole(cachedState.role);
    setDisplayName(cachedState.displayName);
    setPagePermissions(cachedState.pagePermissions);
    setBrandIds(cachedState.brandIds);
    setAuthMode('session');
  };

  const fetchUserData = useCallback(async (userId: string) => {
    try {
      const [roleRes, profileRes, pagePermissionsRes, brandAccessRes] = await withTimeout(
        Promise.all([
          supabase.rpc('get_user_role', { _user_id: userId }),
          supabase.from('profiles').select('display_name').eq('id', userId).single(),
          supabase.from('user_page_permissions').select('page').eq('user_id', userId),
          supabase.from('user_brand_access').select('brand_id').eq('user_id', userId),
        ]),
        AUTH_HYDRATION_TIMEOUT_MS,
        'Auth user data hydration timed out',
      );

      if (
        isSupabaseNetworkError(roleRes.error) ||
        isSupabaseNetworkError(profileRes.error) ||
        isSupabaseNetworkError(pagePermissionsRes.error) ||
        isSupabaseNetworkError(brandAccessRes.error)
      ) {
        markSupabaseUnavailable();
        setRole(null);
        setDisplayName('');
        setPagePermissions([]);
        setBrandIds([]);
        return;
      }

      if (!roleRes.error && !profileRes.error && !pagePermissionsRes.error && !brandAccessRes.error) {
        markSupabaseAvailable();
        setAuthMode('session');
      }

      const nextRole = roleRes.data ?? null;
      const nextDisplayName = profileRes.data?.display_name ?? '';
      const nextPagePermissions = (pagePermissionsRes.data ?? []).map((item) => item.page);
      const nextBrandIds = (brandAccessRes.data ?? [])
        .map((item) => item.brand_id)
        .filter((brandId): brandId is string => typeof brandId === 'string');

      setRole(nextRole);
      setDisplayName(nextDisplayName);
      setPagePermissions(nextPagePermissions);
      setBrandIds(nextBrandIds);
      writeCachedSessionAuthState({
        userId,
        role: nextRole,
        displayName: nextDisplayName,
        pagePermissions: nextPagePermissions,
        brandIds: nextBrandIds,
      });
    } catch (error) {
      if (isSupabaseNetworkError(error as { message?: string })) {
        markSupabaseUnavailable();
      }

      markSupabaseUnavailable();
      console.error('Failed to hydrate auth user data', error);
    }
  }, []);

  const hydrateSessionUser = useCallback(async (session: Session) => {
    sessionStorage.removeItem(LOCAL_DEMO_AUTH_KEY);
    setAuthMode('session');

    const cachedState = readCachedSessionAuthState(session.user.id);
    if (cachedState) {
      applyCachedSessionAuth(cachedState);
      return fetchUserData(session.user.id);
    }

    return fetchUserData(session.user.id);
  }, [fetchUserData]);

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      async (_event, session) => {
        setLoading(true);
        try {
          setSession(session);
          setUser(session?.user ?? null);
          if (session?.user) {
            const pendingRefresh = hydrateSessionUser(session);
            if (!readCachedSessionAuthState(session.user.id)) {
              await pendingRefresh;
            }
          } else {
            clearCachedSessionAuthState();
            resetOrdersSummaryMetrics();
            setRole(null);
            setDisplayName('');
            setPagePermissions([]);
            setBrandIds([]);
            setAuthMode('session');
          }
        } finally {
          setLoading(false);
        }
      }
    );

    withTimeout(
      supabase.auth.getSession(),
      SESSION_BOOTSTRAP_TIMEOUT_MS,
      'Supabase session bootstrap timed out',
    ).then(async ({ data: { session } }) => {
      setLoading(true);
      try {
        setSession(session);
        setUser(session?.user ?? null);
        if (session?.user) {
          const pendingRefresh = hydrateSessionUser(session);
          if (!readCachedSessionAuthState(session.user.id)) {
            await pendingRefresh;
          }
        } else if (import.meta.env.DEV && applyLocalDemoAuth(readLocalDemoAuthState())) {
          return;
        } else {
          clearCachedSessionAuthState();
          setAuthMode('session');
        }
      } finally {
        setLoading(false);
      }
    }).catch((error) => {
      console.error('Failed to restore Supabase session', error);
      markSupabaseUnavailable();
      setUser(null);
      setSession(null);
      setRole(null);
      setDisplayName('');
      setPagePermissions([]);
      setBrandIds([]);
      clearCachedSessionAuthState();
      setAuthMode('session');
      setLoading(false);
    });

    return () => subscription.unsubscribe();
  }, [hydrateSessionUser]);

  useSupabaseRealtimeRefresh({
    enabled: Boolean(user?.id && authMode === 'session'),
    channelName: `auth-context-${user?.id ?? 'guest'}`,
    tables: user?.id ? [
      { table: 'profiles', filter: `id=eq.${user.id}` },
      { table: 'user_roles', filter: `user_id=eq.${user.id}` },
      { table: 'user_page_permissions', filter: `user_id=eq.${user.id}` },
      { table: 'user_brand_access', filter: `user_id=eq.${user.id}` },
    ] : [],
    onRefresh: () => user?.id ? fetchUserData(user.id) : Promise.resolve(),
  });

  const signIn = async (email: string, password: string) => {
    if (isSupabaseUnavailable()) {
      return { error: 'الاتصال بقاعدة البيانات غير متاح حاليًا. استخدم الدخول التجريبي المحلي.' };
    }

    sessionStorage.removeItem(LOCAL_DEMO_AUTH_KEY);
    setAuthMode('session');

    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (isSupabaseNetworkError(error)) {
      markSupabaseUnavailable();
      return { error: 'الاتصال بقاعدة البيانات غير متاح حاليًا. استخدم الدخول التجريبي المحلي.' };
    }

    return { error: error?.message ?? null };
  };

  const signInAsLocalDemo = () => {
    if (!import.meta.env.DEV) {
      return false;
    }

    const demoState: LocalDemoAuthState = {
      role: 'owner',
      displayName: 'مالك تجريبي',
      email: 'demo@cloudkitchen.local',
    };

    sessionStorage.setItem(LOCAL_DEMO_AUTH_KEY, JSON.stringify(demoState));
    applyLocalDemoAuth(demoState);
    return true;
  };

  const signOut = async () => {
    if (!isSupabaseUnavailable()) {
      const { error } = await supabase.auth.signOut();
      if (isSupabaseNetworkError(error)) {
        markSupabaseUnavailable();
      }
    }

    sessionStorage.removeItem(LOCAL_DEMO_AUTH_KEY);
    clearCachedSessionAuthState();
    resetOrdersSummaryMetrics();
    setUser(null);
    setSession(null);
    setRole(null);
    setDisplayName('');
    setPagePermissions([]);
    setBrandIds([]);
    setAuthMode('session');
  };

  return (
    <AuthContext.Provider value={{ user, session, role, displayName, pagePermissions, brandIds, authMode, isDemoMode: authMode === 'demo', loading, signIn, signInAsLocalDemo, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useOptionalAuth() {
  return useContext(AuthContext);
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
