import { useAuth } from '@/hooks/useAuth';

export type BrandScopeAuthSnapshot = {
  user?: { id?: string } | null;
  role?: string | null;
  brandIds?: string[];
  isDemoMode?: boolean;
  loading?: boolean;
};

export function isBrandScopedUser(
  auth: BrandScopeAuthSnapshot | null | undefined,
): boolean {
  return Boolean(
    auth &&
      !auth.isDemoMode &&
      auth.role &&
      auth.role !== 'owner' &&
      Array.isArray(auth.brandIds),
  );
}

export function useOptionalAuthState(): BrandScopeAuthSnapshot | undefined {
  try {
    return useAuth();
  } catch {
    return undefined;
  }
}
