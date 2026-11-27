import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  ClipboardList,
  Users,
  LogOut,
  Settings,
  Trophy,
  Menu,
  X,
  UtensilsCrossed,
  ChefHat,
  Boxes,
  ShoppingCart,
  Wallet,
  CalendarClock,
  UserCog,
  Shield,
} from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import BrandLogo from '@/components/BrandLogo';
import GlobalCommandPalette from '@/components/GlobalCommandPalette';
import { useOrdersSummaryState } from '@/lib/ordersSummaryStore';
import { hasPageAccess, type AppPageId } from '@/lib/permissions';
import { ACHIEVEMENT_TIERS } from '@/types/order';
import { cn } from '@/lib/utils';

type NavItem = {
  to: string;
  label: string;
  icon: React.ElementType;
  pageId: AppPageId;
  allowInDemo?: boolean;
  ownerOnly?: boolean;
};

type NavGroup = {
  category: string;
  items: NavItem[];
};

const navGroups: NavGroup[] = [
  {
    category: 'نظرة عامة',
    items: [
      { to: '/', label: 'لوحة التحكم', icon: LayoutDashboard, pageId: 'dashboard', allowInDemo: true },
    ],
  },
  {
    category: 'التشغيل والمطبخ',
    items: [
      { to: '/orders', label: 'الطلبات', icon: ClipboardList, pageId: 'orders', allowInDemo: true },
      { to: '/kitchen', label: 'المطبخ', icon: ChefHat, pageId: 'kitchen', allowInDemo: true },
      { to: '/inventory', label: 'المخزون', icon: Boxes, pageId: 'inventory', allowInDemo: true },
      { to: '/purchases', label: 'المشتريات', icon: ShoppingCart, pageId: 'purchases', allowInDemo: true },
    ],
  },
  {
    category: 'المنيو والعملاء',
    items: [
      { to: '/menu-packages', label: 'الشركات والمنيو والباقات', icon: UtensilsCrossed, pageId: 'menu-packages' },
      { to: '/customers', label: 'العملاء', icon: Users, pageId: 'customers', allowInDemo: true },
    ],
  },
  {
    category: 'المالية والمحاسبة',
    items: [
      { to: '/expenses', label: 'المصروفات والتحليل المالي', icon: Wallet, pageId: 'expenses', allowInDemo: true },
      { to: '/expenses/recurring', label: 'الالتزامات والفواتير المتكررة', icon: CalendarClock, pageId: 'expenses', allowInDemo: true },
    ],
  },
  {
    category: 'الأداء والإدارة',
    items: [
      { to: '/leaderboard', label: 'لوحة الصدارة', icon: Trophy, pageId: 'leaderboard', allowInDemo: true },
      { to: '/hr', label: 'الموارد البشرية', icon: UserCog, pageId: 'hr' },
      { to: '/users', label: 'المستخدمون', icon: Shield, pageId: 'users', ownerOnly: true },
      { to: '/settings', label: 'الإعدادات', icon: Settings, pageId: 'settings' },
    ],
  },
];

const ROUTE_TITLES: Record<string, string> = {
  '/': 'لوحة التحكم',
  '/orders': 'الطلبات',
  '/my-orders': 'أوردراتي',
  '/kitchen': 'المطبخ',
  '/inventory': 'المخزون',
  '/purchases': 'المشتريات',
  '/menu-packages': 'الشركات والمنيو والباقات',
  '/companies-menus': 'الشركات والمنيو والباقات',
  '/customers': 'العملاء',
  '/expenses': 'المصروفات والتحليل المالي',
  '/expenses/recurring': 'الالتزامات والفواتير المتكررة',
  '/leaderboard': 'لوحة الصدارة',
  '/hr': 'الموارد البشرية',
  '/users': 'المستخدمون',
  '/settings': 'الإعدادات',
};

const AppLayoutHeaderActionsContext = createContext<HTMLDivElement | null>(null);

export function AppLayoutHeaderPortal({ children }: { children: React.ReactNode }) {
  const slot = useContext(AppLayoutHeaderActionsContext);
  if (slot) {
    return createPortal(children, slot);
  }
  return <div className="mb-4 flex items-center justify-end">{children}</div>;
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const { pathname } = useLocation();
  const { user, role, displayName, signOut, isDemoMode, pagePermissions } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [headerActionsSlot, setHeaderActionsSlot] = useState<HTMLDivElement | null>(null);

  const { activeOrdersCount, monthOrderCount, hydrated } = useOrdersSummaryState();

  useEffect(() => {
    if (!user || hydrated) {
      return;
    }
    void import('@/hooks/useOrders').then((mod) => mod.hydrateOrdersSummaryMetrics());
  }, [user, hydrated]);

  const currentTier = useMemo(
    () => [...ACHIEVEMENT_TIERS].reverse().find((tier) => monthOrderCount >= tier.threshold),
    [monthOrderCount],
  );

  const visibleGroups = useMemo(() => {
    if (role === 'delivery') {
      return [
        {
          category: 'التشغيل والمطبخ',
          items: [{ to: '/my-orders', label: 'أوردراتي', icon: ClipboardList, pageId: 'orders' as AppPageId }],
        },
      ];
    }

    return navGroups
      .map((group) => ({
        category: group.category,
        items: group.items.filter(
          (item) =>
            role &&
            (!item.ownerOnly || role === 'owner') &&
            (!isDemoMode || item.allowInDemo) &&
            (isDemoMode || hasPageAccess(role, pagePermissions, item.pageId)),
        ),
      }))
      .filter((group) => group.items.length > 0);
  }, [role, isDemoMode, pagePermissions]);

  const currentPageTitle = ROUTE_TITLES[pathname] ?? 'لوحة التحكم';

  return (
    <AppLayoutHeaderActionsContext.Provider value={headerActionsSlot}>
      <div dir="rtl" className="min-h-screen bg-[#F6F7F2] print:bg-white text-[#141714] antialiased flex print:block">
        {sidebarOpen && (
          <div
            className="lg:hidden fixed inset-0 bg-[#111411]/50 backdrop-blur-sm z-40 print:hidden"
            onClick={() => setSidebarOpen(false)}
          />
        )}

        {/* Right-Docked Minimalist Deep Obsidian Sidebar */}
        <aside
          className={cn(
            'dark-sidebar fixed lg:sticky top-0 right-0 z-50 w-64 shrink-0 bg-[#111411] border-l border-white/[0.08] flex flex-col justify-between h-screen select-none transition-transform duration-200 print:hidden',
            sidebarOpen ? 'translate-x-0' : 'translate-x-full',
            'lg:translate-x-0',
          )}
        >
          {/* 1. Brand & Slim User Header */}
          <div className="px-4 py-3.5 border-b border-white/[0.08] shrink-0">
            <div className="flex items-center justify-between gap-2">
              <Link to="/" onClick={() => setSidebarOpen(false)} className="flex items-center gap-2.5 group">
                <div className="w-9 h-9 rounded-xl bg-[#82BD2F] text-[#111411] flex items-center justify-center shrink-0 transition-colors group-hover:bg-[#96D43B]">
                  <BrandLogo compact iconClassName="w-5 h-5 text-[#111411]" />
                </div>
                <div className="flex flex-col">
                  <span className="text-[13px] font-extrabold tracking-wider text-white leading-tight">CLOUD KITCHENS</span>
                  <span className="text-[10px] font-semibold tracking-widest text-[#96D43B] uppercase">Protein Box OS</span>
                </div>
              </Link>
              <button
                type="button"
                aria-label="إغلاق القائمة"
                onClick={() => setSidebarOpen(false)}
                className="lg:hidden p-1.5 rounded-full text-[#9EA79B] hover:bg-white/[0.06] hover:text-white transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="mt-3 py-2 px-3 rounded-xl bg-white/[0.04] border border-white/[0.08] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-6 h-6 rounded-full bg-[#82BD2F]/15 border border-[#82BD2F]/30 text-[#96D43B] flex items-center justify-center text-[11px] font-extrabold shrink-0">
                  {(displayName || 'M').trim().charAt(0).toUpperCase()}
                </div>
                <span className="text-xs font-semibold text-white truncate">
                  {displayName || 'Maikel'}
                </span>
              </div>
              {currentTier ? (
                <span
                  className={cn(
                    'px-2 py-0.5 text-[10px] font-bold rounded-full shrink-0',
                    currentTier.badge === 'gold' && 'bg-[#FEF7E6]/15 text-[#F5D08A] border border-[#F5D08A]/35',
                    currentTier.badge === 'silver' && 'bg-white/10 text-[#E5E7DF] border border-white/15',
                    currentTier.badge === 'bronze' && 'bg-[#D97706]/20 text-[#F5D08A] border border-[#D97706]/35',
                  )}
                >
                  {currentTier.label} {currentTier.badge === 'gold' ? '🏅' : currentTier.emoji}
                </span>
              ) : (
                <span className="px-2 py-0.5 text-[10px] font-bold rounded-full shrink-0 bg-white/[0.06] text-[#96D43B] border border-white/[0.1]">
                  PRO
                </span>
              )}
            </div>

            {isDemoMode ? (
              <p className="mt-2 px-2.5 py-1.5 rounded-lg bg-[#FEF7E6]/10 border border-[#F5D08A]/25 text-[11px] font-semibold text-[#F5D08A]">
                وضع تجريبي محلي بصلاحيات غير تشغيلية
              </p>
            ) : null}
          </div>

          {/* 2. Compact Grouped Navigation List */}
          <nav className="flex-1 overflow-y-auto py-3 px-3">
            {visibleGroups.map((group, groupIdx) => (
              <div key={group.category} className={groupIdx === 0 ? '' : 'mt-4'}>
                <div className="px-3 mb-1.5 text-[10px] font-bold text-[#6E776B] tracking-wide">
                  {group.category}
                </div>
                <div className="space-y-0.5">
                  {group.items.map(({ to, label, icon: Icon }) => {
                    const active = pathname === to;
                    return (
                      <Link
                        key={to}
                        to={to}
                        onClick={() => setSidebarOpen(false)}
                        className={
                          active
                            ? 'relative flex items-center gap-2.5 py-2 px-3 rounded-xl text-xs font-semibold bg-white/[0.08] text-white transition-colors'
                            : 'relative flex items-center gap-2.5 py-2 px-3 rounded-xl text-xs font-medium text-[#9EA79B] hover:bg-white/[0.04] hover:text-white transition-colors'
                        }
                      >
                        {active && (
                          <span className="absolute right-0 top-1/2 -translate-y-1/2 w-[3px] h-5 rounded-full bg-[#96D43B]" />
                        )}
                        <Icon className={cn('w-4 h-4 shrink-0', active ? 'text-[#96D43B]' : 'text-[#8A9287]')} />
                        <span className="truncate">{label}</span>
                        {to === '/orders' && activeOrdersCount > 0 && (
                          <span className="mr-auto bg-[#82BD2F] text-[#111411] text-[11px] font-extrabold px-2 py-0.5 rounded-full tabular-nums tracking-tight">
                            {activeOrdersCount.toLocaleString('en-US')}
                          </span>
                        )}
                      </Link>
                    );
                  })}
                </div>
              </div>
            ))}
          </nav>

          {/* 3. Pinned Sidebar Footer */}
          <div className="p-3 border-t border-white/[0.08] shrink-0">
            <button
              type="button"
              onClick={signOut}
              className="w-full flex items-center gap-2.5 py-2 px-3 rounded-xl text-xs font-semibold text-[#9EA79B] hover:bg-[#FDF0EF]/10 hover:text-[#F5C2BE] transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span>تسجيل الخروج</span>
            </button>
          </div>
        </aside>

        {/* Main Content Area */}
        <div className="flex-1 flex flex-col min-w-0 print:block">
          {/* Flat Crisp Top Header Bar (h-16, zero shadow) */}
          <header className="sticky top-0 z-20 h-16 bg-[#F6F7F2]/90 backdrop-blur-md border-b border-[#E5E7DF] px-6 flex items-center justify-between gap-4 print:hidden">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                aria-label="فتح القائمة"
                onClick={() => setSidebarOpen((prev) => !prev)}
                className="lg:hidden p-2 -mr-2 rounded-full text-[#5C635A] hover:bg-white hover:text-[#141714] border border-transparent hover:border-[#E5E7DF] transition-colors"
              >
                <Menu className="w-5 h-5" />
              </button>
              <h1 className="text-lg font-extrabold text-[#141714] truncate">{currentPageTitle}</h1>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#EDF7DC] border border-[#CBE59E] text-[11px] font-bold text-[#3B630E] shrink-0">
                <span className="w-1.5 h-1.5 rounded-full bg-[#82BD2F] animate-pulse" />
                <span>متصل الآن</span>
              </span>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <GlobalCommandPalette
                sections={visibleGroups}
                canAccessOrders={visibleGroups.some((g) => g.items.some((i) => i.to === '/orders'))}
                canAccessCustomers={visibleGroups.some((g) => g.items.some((i) => i.to === '/customers'))}
                canAccessKitchen={visibleGroups.some((g) => g.items.some((i) => i.to === '/kitchen'))}
              />
              <div ref={setHeaderActionsSlot} className="flex items-center gap-2.5 shrink-0" />
            </div>
          </header>

          <main className="flex-1 w-full max-w-[1440px] mx-auto p-5 sm:p-6 print:max-w-none print:p-0">{children}</main>
        </div>
      </div>
    </AppLayoutHeaderActionsContext.Provider>
  );
}
