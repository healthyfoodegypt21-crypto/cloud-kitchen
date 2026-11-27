import { useMemo, useRef, useState } from 'react';
import { useInRouterContext, useNavigate } from 'react-router-dom';
import { Order, STATUS_LABELS, OrderStatus, ACHIEVEMENT_TIERS, SOURCE_LABELS, OrderSource } from '@/types/order';
import {
  ClipboardList,
  DollarSign,
  TrendingUp,
  Clock,
  Target,
  Award,
  Sparkles,
  AlertTriangle,
  Repeat,
  CircleDollarSign,
  ArrowUpLeft,
  BarChart3,
  Percent,
  Flame,
  Users,
  Receipt,
} from 'lucide-react';
import { Brand } from '@/hooks/useBrands';
import { cn, formatEGPCurrency } from '@/lib/utils';

function RouterBridge({ navRef }: { navRef: React.MutableRefObject<((to: string) => void) | null> }) {
  const navigate = useNavigate();
  navRef.current = navigate;
  return null;
}

interface Props {
  orders: Order[];
  brands: Brand[];
  getTarget: (type: string) => number;
}

const SURFACE_CARD =
  'rounded-2xl border border-[#E5E7DF] bg-white p-5 shadow-[0_1px_2px_rgba(20,23,20,0.03)] transition-colors';

interface KpiCardItem {
  key: string;
  title: string;
  numberText: string;
  unitText?: string;
  isTextValue?: boolean;
  subtitle?: string;
  badge?: {
    label: string;
    tone: 'neutral' | 'lime' | 'warning' | 'danger';
  };
  icon: React.ElementType;
  href?: string;
  variant?: 'default' | 'warning';
  criticalIcon?: 'warning' | 'danger';
}

export default function Dashboard({ orders, brands, getTarget }: Props) {
  const inRouter = useInRouterContext();
  const navRef = useRef<((to: string) => void) | null>(null);
  const [chartMetric, setChartMetric] = useState<'sales' | 'orders'>('sales');
  const [hoveredDayIdx, setHoveredDayIdx] = useState<number | null>(null);

  const goTo = (to?: string) => {
    if (to && navRef.current) {
      navRef.current(to);
    }
  };

  const today = new Date().toISOString().slice(0, 10);
  const month = new Date().toISOString().slice(0, 7);
  const now = Date.now();
  const pct = (val: number, target: number) => (target > 0 ? Math.min(100, (val / target) * 100) : 0);

  const getDayKey = (value: string) => value.slice(0, 10);
  const getCustomerKey = (order: Order) => `${order.brand_id ?? 'no-brand'}:${order.phone}`;
  const formatAmountNumber = (amount: number) => Math.round(Number.isFinite(amount) ? amount : 0).toLocaleString('en-US');

  const stats = useMemo(() => {
    const todayOrders = orders.filter((o) => o.created_at.slice(0, 10) === today);
    const monthOrders = orders.filter((o) => o.created_at.slice(0, 7) === month);
    const activeOrders = orders.filter((o) => !['delivered', 'cancelled'].includes(o.status));
    const todaySales = todayOrders.filter((o) => o.status !== 'cancelled').reduce((s, o) => s + o.price, 0);
    const monthSales = monthOrders.filter((o) => o.status !== 'cancelled').reduce((s, o) => s + o.price, 0);
    const cancelledToday = todayOrders.filter((o) => o.status === 'cancelled');
    const deliveredToday = todayOrders.filter((o) => o.status === 'delivered');
    const averageOrderValue = todaySales / Math.max(1, todayOrders.filter((o) => o.status !== 'cancelled').length);
    const cancellationRate = todayOrders.length > 0 ? (cancelledToday.length / todayOrders.length) * 100 : 0;
    const onTrackRevenue = getTarget('daily_sales') > 0 ? todaySales >= getTarget('daily_sales') * 0.75 : false;

    return {
      todayOrders,
      monthOrders,
      deliveredToday,
      cancelledToday,
      todayOrderCount: todayOrders.length,
      monthOrderCount: monthOrders.length,
      activeOrders: activeOrders.length,
      todaySales,
      monthSales,
      averageOrderValue,
      cancellationRate,
      onTrackRevenue,
    };
  }, [orders, today, month, getTarget]);

  const targets = {
    dailyOrders: getTarget('daily_orders'),
    dailySales: getTarget('daily_sales'),
    monthlyOrders: getTarget('monthly_orders'),
    monthlySales: getTarget('monthly_sales'),
  };

  const statusBreakdown = useMemo(() => {
    const counts: Partial<Record<OrderStatus, number>> = {};
    orders.forEach((o) => {
      counts[o.status] = (counts[o.status] || 0) + 1;
    });
    return counts;
  }, [orders]);

  const sourceBreakdown = useMemo(() => {
    const counts: Partial<Record<OrderSource, number>> = {};
    orders
      .filter((o) => o.created_at.slice(0, 7) === month)
      .forEach((o) => {
        counts[o.source] = (counts[o.source] || 0) + 1;
      });
    return counts;
  }, [orders, month]);

  const streak = useMemo(() => {
    const target = targets.dailySales;
    if (target <= 0) {
      return 0;
    }

    const salesByDay = orders.reduce<Record<string, number>>((acc, order) => {
      if (order.status === 'cancelled') {
        return acc;
      }

      const dayKey = getDayKey(order.created_at);
      acc[dayKey] = (acc[dayKey] || 0) + order.price;
      return acc;
    }, {});

    const current = new Date();
    let count = 0;

    while (true) {
      const dayKey = current.toISOString().slice(0, 10);
      if ((salesByDay[dayKey] || 0) >= target) {
        count += 1;
        current.setDate(current.getDate() - 1);
        continue;
      }
      break;
    }

    return count;
  }, [orders, targets.dailySales]);

  const repeatCustomerRate = useMemo(() => {
    const ordersByCustomer = stats.monthOrders.reduce<Record<string, number>>((acc, order) => {
      if (order.status === 'cancelled') {
        return acc;
      }

      const key = getCustomerKey(order);
      acc[key] = (acc[key] || 0) + 1;
      return acc;
    }, {});

    const activeCustomers = Object.values(ordersByCustomer);
    if (activeCustomers.length === 0) {
      return 0;
    }

    const repeatCustomers = activeCustomers.filter((count) => count > 1).length;
    return (repeatCustomers / activeCustomers.length) * 100;
  }, [stats.monthOrders]);

  const operationalMetrics = useMemo(() => {
    const daysAgo = (days: number) => {
      const date = new Date();
      date.setDate(date.getDate() - days);
      return date.getTime();
    };
    const previous14DaysStart = daysAgo(14);
    const atRiskWindowStart = daysAgo(30);
    const customerLastSeen = new Map<string, number>();

    orders.forEach((order) => {
      if (order.status === 'cancelled') {
        return;
      }

      const key = getCustomerKey(order);
      const time = new Date(order.created_at).getTime();
      customerLastSeen.set(key, Math.max(customerLastSeen.get(key) ?? 0, time));
    });

    const atRiskCustomers = Array.from(customerLastSeen.values()).filter(
      (lastSeen) => lastSeen < previous14DaysStart && lastSeen >= atRiskWindowStart,
    ).length;
    const delayedOrders = orders.filter(
      (order) =>
        !['delivered', 'cancelled'].includes(order.status) &&
        now - new Date(order.created_at).getTime() > 1000 * 60 * 60 * 6,
    ).length;
    const missedRevenue = stats.cancelledToday.reduce((sum, order) => sum + order.price, 0);
    const bestSourceEntry = Object.entries(sourceBreakdown).sort((a, b) => (b[1] || 0) - (a[1] || 0))[0];

    return {
      atRiskCustomers,
      delayedOrders,
      missedRevenue,
      bestSourceEntry,
    };
  }, [now, orders, sourceBreakdown, stats.cancelledToday]);

  const missionLabel =
    stats.todaySales >= targets.dailySales && stats.todayOrderCount >= targets.dailyOrders
      ? 'تم تحقيق مهمة اليوم كاملة.'
      : stats.onTrackRevenue
        ? 'أنت قريب من إغلاق اليوم على الهدف.'
        : 'ركز على رفع الإيراد أولاً، لا عدد الطلبات فقط.';

  const missionProgress = Math.min(
    100,
    (pct(stats.todaySales, targets.dailySales) + pct(stats.todayOrderCount, targets.dailyOrders)) / 2,
  );

  const brandBreakdown = useMemo(() => {
    return brands.map((b) => {
      const brandOrders = orders.filter((o) => o.brand_id === b.id && o.created_at.slice(0, 7) === month);
      const sales = brandOrders.filter((o) => o.status !== 'cancelled').reduce((s, o) => s + o.price, 0);
      return { ...b, orders: brandOrders.length, sales };
    });
  }, [orders, brands, month]);

  const currentTier = useMemo(() => {
    const monthCount = stats.monthOrderCount;
    return [...ACHIEVEMENT_TIERS].reverse().find((t) => monthCount >= t.threshold);
  }, [stats.monthOrderCount]);

  const nextTier = useMemo(() => {
    const monthCount = stats.monthOrderCount;
    return ACHIEVEMENT_TIERS.find((t) => monthCount < t.threshold);
  }, [stats.monthOrderCount]);

  const dailyOrdersPct = pct(stats.todayOrderCount, targets.dailyOrders);
  const dailySalesPct = pct(stats.todaySales, targets.dailySales);
  const dailyOverallPct = Math.round((dailyOrdersPct + dailySalesPct) / 2);

  const monthlyOrdersPct = pct(stats.monthOrderCount, targets.monthlyOrders);
  const monthlySalesPct = pct(stats.monthSales, targets.monthlySales);
  const monthlyOverallPct = Math.round((monthlyOrdersPct + monthlySalesPct) / 2);

  const trend14Days = useMemo(() => {
    const map = new Map<string, { sales: number; orders: number }>();
    orders.forEach((o) => {
      if (o.status === 'cancelled') return;
      const dayKey = o.created_at.slice(0, 10);
      const entry = map.get(dayKey) || { sales: 0, orders: 0 };
      entry.sales += o.price;
      entry.orders += 1;
      map.set(dayKey, entry);
    });

    const days: Array<{ key: string; label: string; sales: number; orders: number }> = [];
    for (let i = 13; i >= 0; i -= 1) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      const label = `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`;
      const bucket = map.get(key) || { sales: 0, orders: 0 };
      days.push({ key, label, sales: bucket.sales, orders: bucket.orders });
    }
    return days;
  }, [orders]);

  // 1. قسم الأداء والمبيعات
  const salesPerformanceCards: KpiCardItem[] = [
    {
      key: 'month-sales',
      title: 'مبيعات الشهر',
      numberText: formatAmountNumber(stats.monthSales),
      unitText: 'ج.م.',
      icon: TrendingUp,
      href: '/orders?preset=all',
      badge: {
        label: `${stats.monthOrderCount.toLocaleString('en-US')} طلب هذا الشهر`,
        tone: 'lime',
      },
    },
    {
      key: 'today-sales',
      title: 'مبيعات اليوم',
      numberText: formatAmountNumber(stats.todaySales),
      unitText: 'ج.م.',
      icon: DollarSign,
      href: '/orders',
      subtitle: `${dailySalesPct.toFixed(0)}% من الهدف اليومي`,
    },
    {
      key: 'avg-order',
      title: 'متوسط الطلب اليوم',
      numberText: formatAmountNumber(stats.averageOrderValue),
      unitText: 'ج.م.',
      icon: Receipt,
      href: '/orders',
      subtitle: 'متوسط قيمة الطلب الفعلي اليوم',
    },
    {
      key: 'active-orders',
      title: 'الطلبات النشطة',
      numberText: stats.activeOrders.toLocaleString('en-US'),
      unitText: 'طلب',
      icon: Clock,
      href: '/orders?status=active',
      badge:
        stats.activeOrders > 0
          ? { label: 'قيد التشغيل والمتابعة', tone: 'warning' }
          : undefined,
      subtitle: stats.activeOrders === 0 ? 'لا توجد طلبات معلقة حالياً' : undefined,
    },
  ];

  // 2. قسم المتابعة والعملاء
  const customerFollowupCards: KpiCardItem[] = [
    {
      key: 'today-orders',
      title: 'طلبات اليوم',
      numberText: stats.todayOrderCount.toLocaleString('en-US'),
      unitText: 'طلب',
      icon: ClipboardList,
      href: '/orders',
      subtitle: `تم تسليم ${stats.deliveredToday.length.toLocaleString('en-US')} طلب اليوم`,
    },
    {
      key: 'repeat-customers',
      title: 'العملاء العائدون',
      numberText: `${repeatCustomerRate.toFixed(0)}%`,
      icon: Users,
      href: '/customers',
      subtitle: 'نسبة تكرار الشراء خلال الشهر',
    },
    {
      key: 'recovery',
      title: 'فرصة استرجاع عملاء',
      numberText: operationalMetrics.atRiskCustomers.toLocaleString('en-US'),
      unitText: 'عميل',
      icon: Repeat,
      href: '/customers?segment=at_risk',
      subtitle:
        operationalMetrics.atRiskCustomers > 0
          ? 'غير نشطين منذ 14 إلى 30 يوماً'
          : 'لا توجد قائمة استرجاع عاجلة حالياً',
    },
    {
      key: 'best-source',
      title: 'أفضل مصدر بيع',
      numberText: operationalMetrics.bestSourceEntry
        ? SOURCE_LABELS[operationalMetrics.bestSourceEntry[0] as OrderSource]
        : 'لا يوجد',
      isTextValue: true,
      icon: Sparkles,
      href: '/orders?preset=all',
      subtitle: operationalMetrics.bestSourceEntry
        ? `${(operationalMetrics.bestSourceEntry[1] || 0).toLocaleString('en-US')} طلب هذا الشهر`
        : 'ابدأ تتبع مصدر أول طلب فعلي',
    },
  ];

  // 3. قسم التنبيهات والجودة
  const alertsQualityCards: KpiCardItem[] = [
    {
      key: 'delayed',
      title: 'طلبات معرضة للتأخير',
      numberText: operationalMetrics.delayedOrders.toLocaleString('en-US'),
      unitText: 'طلب',
      icon: AlertTriangle,
      href: '/orders?delayed=1',
      variant: 'warning',
      criticalIcon: 'warning',
      subtitle:
        operationalMetrics.delayedOrders > 0
          ? 'طلبات مفتوحة تجاوزت 6 ساعات'
          : 'لا توجد طلبات متأخرة حرجة الآن',
    },
    {
      key: 'missed-revenue',
      title: 'إيراد مهدور اليوم',
      numberText: formatAmountNumber(operationalMetrics.missedRevenue),
      unitText: 'ج.م.',
      icon: CircleDollarSign,
      href: '/orders?status=cancelled',
      criticalIcon: operationalMetrics.missedRevenue > 0 ? 'danger' : undefined,
      subtitle:
        operationalMetrics.missedRevenue > 0
          ? 'أثر الطلبات الملغية اليوم على الكاش'
          : 'لا يوجد إيراد مفقود من الإلغاء اليوم',
    },
    {
      key: 'cancellation-rate',
      title: 'إلغاء اليوم',
      numberText: `${stats.cancellationRate.toFixed(0)}%`,
      icon: Percent,
      href: '/orders?status=cancelled',
      criticalIcon: stats.cancellationRate > 5 ? 'danger' : undefined,
      subtitle: 'المعدل الصحي المستهدف أقل من 5%',
    },
    {
      key: 'streak',
      title: 'ستريك تحقيق الهدف',
      numberText: streak.toLocaleString('en-US'),
      unitText: 'يوم',
      icon: Flame,
      subtitle: 'أيام متتالية فوق هدف الإيراد اليومي',
    },
  ];

  const renderKpiCard = (item: KpiCardItem) => {
    const Icon = item.icon;
    const isClickable = Boolean(item.href && inRouter);
    const isWarningCard = item.variant === 'warning';

    return (
      <div
        key={item.key}
        onClick={isClickable ? () => goTo(item.href) : undefined}
        className={cn(
          'p-5 flex flex-col justify-between gap-3 rounded-2xl border shadow-[0_1px_2px_rgba(20,23,20,0.03)] transition-colors',
          isWarningCard
            ? 'bg-[#FFFDF5] border-[#F2D388] border-r-[3px] border-r-[#D97706]'
            : 'bg-white border-[#E5E7DF]',
          isClickable && 'group cursor-pointer hover:border-[#82BD2F]/60',
        )}
      >
        {/* 1. Top Row: Title (Right) + Hover Arrow & Neutral Icon (Left) */}
        <div className="flex items-center justify-between gap-2">
          <span
            className={cn(
              'text-[13px] font-semibold truncate',
              isWarningCard ? 'text-[#9A5B04]' : 'text-[#5E655C]',
            )}
          >
            {item.title}
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            {isClickable && (
              <ArrowUpLeft className="w-3.5 h-3.5 text-[#5C8D1A] opacity-0 group-hover:opacity-100 transition-opacity" />
            )}
            <div
              className={cn(
                'w-9 h-9 rounded-xl flex items-center justify-center transition-colors shrink-0',
                item.criticalIcon === 'warning'
                  ? 'bg-[#FEF7E6] text-[#9A5B04]'
                  : item.criticalIcon === 'danger'
                    ? 'bg-[#FDF0EF] text-[#B42318]'
                    : 'bg-[#F3F5EE] text-[#4C5449] group-hover:bg-[#EDF7DC] group-hover:text-[#5C8D1A]',
              )}
            >
              <Icon className="w-4 h-4" />
            </div>
          </div>
        </div>

        {/* 2. Middle Row: Crisp Executive Number */}
        <div className="flex items-baseline">
          <span
            className={cn(
              'leading-none font-extrabold tracking-tight text-[#141714] tabular-nums',
              item.isTextValue ? 'text-[22px] leading-snug' : 'text-[28px]',
            )}
          >
            {item.numberText}
          </span>
          {item.unitText ? (
            <>
              {' '}
              <span className="text-[15px] font-semibold text-[#6E766B] mr-1">{item.unitText}</span>
            </>
          ) : null}
        </div>

        {/* 3. Bottom Row: Concise Subtitle or Sleek Status Badge */}
        <div className="min-h-[20px] flex items-center">
          {item.badge ? (
            <span
              className={cn(
                'inline-flex items-center px-2.5 py-0.5 text-[11px] font-semibold rounded-full tabular-nums',
                item.badge.tone === 'lime' && 'bg-[#EDF7DC] text-[#3F6610] border border-[#CBE59E]',
                item.badge.tone === 'warning' && 'bg-[#FEF7E6] text-[#9A5B04] border border-[#F5D08A]',
                item.badge.tone === 'danger' && 'bg-[#FDF0EF] text-[#B42318] border border-[#F5C2BE]',
                item.badge.tone === 'neutral' && 'bg-[#F3F5EE] text-[#5E655C]',
              )}
            >
              {item.badge.label}
            </span>
          ) : (
            <p className="text-[12px] text-[#7F877C] truncate">{item.subtitle}</p>
          )}
        </div>
      </div>
    );
  };

  const maxChartVal = Math.max(
    1,
    ...trend14Days.map((d) => (chartMetric === 'sales' ? d.sales : d.orders)),
  );
  const activeTrendPoint = hoveredDayIdx !== null ? trend14Days[hoveredDayIdx] : trend14Days[trend14Days.length - 1];

  return (
    <div className="space-y-6" data-tier={currentTier?.badge ?? 'none'}>
      {inRouter && <RouterBridge navRef={navRef} />}

      {/* SINGLE COMPACT DARK HERO BANNER (#141714) */}
      <section className="min-h-[140px] rounded-2xl bg-[#141714] border border-[#262C26] px-6 py-5 text-white flex flex-col justify-center">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
          {/* Right: Badge + Mission Headline + Subtitle */}
          <div className="lg:col-span-6 space-y-1.5">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 bg-white/[0.06] text-[#96D43B] border border-white/[0.1] px-2.5 py-0.5 rounded-full text-[11px] font-bold">
                مهمة اليوم
              </span>
              <span className="text-[11px] text-[#9EA79B] tabular-nums">
                مبيعات الشهر: <strong className="text-white font-semibold">{formatEGPCurrency(stats.monthSales)}</strong>
              </span>
            </div>
            <h2 className="text-base sm:text-lg font-extrabold text-white leading-snug">{missionLabel}</h2>
            <p className="text-xs text-[#9EA79B] leading-relaxed">
              كل زيادة في متوسط الطلب وتقليل الإلغاء ترفع الربح أسرع من مجرد زيادة عدد الأوردرات.
            </p>
          </div>

          {/* Left: Percentage + 6px Progress Bar + Non-overlapping Bottom Summary */}
          <div className="lg:col-span-6 flex flex-col justify-center">
            <div className="flex items-baseline justify-between mb-2">
              <span className="text-xs font-medium text-[#9EA79B]">نسبة إنجاز هدف اليوم</span>
              <span className="text-[24px] leading-none font-extrabold text-[#96D43B] tabular-nums tracking-tight">
                {missionProgress.toFixed(0)}%
              </span>
            </div>

            <div className="w-full h-[6px] bg-[#262C26] rounded-full overflow-hidden">
              <div
                className="bg-[#82BD2F] h-full rounded-full transition-all duration-300"
                style={{ width: `${missionProgress}%` }}
              />
            </div>

            <div className="flex justify-between items-center mt-2.5 text-xs text-[#9EA79B] tabular-nums">
              <span>
                إيراد اليوم: <strong className="text-white font-bold">{formatEGPCurrency(stats.todaySales)}</strong>
              </span>
              <span>
                طلبات اليوم: <strong className="text-white font-bold">{stats.todayOrderCount.toLocaleString('en-US')}</strong>
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 1: الأداء والمبيعات */}
      <section>
        <h3 className="text-xs font-bold text-[#7A8277] mb-2.5">الأداء والمبيعات</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {salesPerformanceCards.map(renderKpiCard)}
        </div>
      </section>

      {/* SECTION 2: المتابعة والعملاء */}
      <section>
        <h3 className="text-xs font-bold text-[#7A8277] mb-2.5">المتابعة والعملاء</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {customerFollowupCards.map(renderKpiCard)}
        </div>
      </section>

      {/* SECTION 3: التنبيهات والجودة */}
      <section>
        <h3 className="text-xs font-bold text-[#7A8277] mb-2.5">التنبيهات والجودة</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {alertsQualityCards.map(renderKpiCard)}
        </div>
      </section>

      {/* SECTION 4: اتجاه الأداء والأهداف */}
      <section className="space-y-4">
        <h3 className="text-xs font-bold text-[#7A8277] mb-2.5">تحليل الاتجاه والأهداف</h3>

        {/* Interactive 14-Day Revenue & Order Volume Trend */}
        <div className={SURFACE_CARD}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-[#F3F5EE] text-[#4C5449] flex items-center justify-center shrink-0">
                <BarChart3 className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-[#141714]">اتجاه الأداء خلال آخر 14 يوماً</h2>
                {activeTrendPoint ? (
                  <div className="mt-1 inline-flex items-center gap-2 rounded-lg bg-[#F3F5EE] px-2.5 py-0.5 text-[11px] font-semibold text-[#5E655C] tabular-nums tracking-tight">
                    <span>{activeTrendPoint.label}</span>
                    <span className="text-[#3F6610] font-bold">{formatEGPCurrency(activeTrendPoint.sales)}</span>
                    <span>·</span>
                    <span className="text-[#141714]">{activeTrendPoint.orders.toLocaleString('en-US')} طلب</span>
                  </div>
                ) : null}
              </div>
            </div>

            <div className="inline-flex items-center rounded-xl bg-[#EAECE4] p-1 gap-1">
              <button
                type="button"
                onClick={() => setChartMetric('sales')}
                className={cn(
                  'px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer',
                  chartMetric === 'sales' ? 'bg-[#141714] text-white' : 'text-[#5C635A] hover:text-[#141714]',
                )}
              >
                الإيراد اليومي
              </button>
              <button
                type="button"
                onClick={() => setChartMetric('orders')}
                className={cn(
                  'px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer',
                  chartMetric === 'orders' ? 'bg-[#141714] text-white' : 'text-[#5C635A] hover:text-[#141714]',
                )}
              >
                عدد الطلبات
              </button>
            </div>
          </div>

          <div
            className="mt-5 grid gap-2 items-end h-36 pt-2 border-b border-[#ECEEE7] pb-2"
            style={{ gridTemplateColumns: 'repeat(14, minmax(0, 1fr))' }}
          >
            {trend14Days.map((day, idx) => {
              const val = chartMetric === 'sales' ? day.sales : day.orders;
              const heightPct = val > 0 ? Math.max(10, Math.round((val / maxChartVal) * 100)) : 5;
              const isHovered = hoveredDayIdx === idx;
              return (
                <div
                  key={day.key}
                  onMouseEnter={() => setHoveredDayIdx(idx)}
                  onMouseLeave={() => setHoveredDayIdx(null)}
                  className="flex flex-col items-center justify-end h-full gap-1.5 cursor-pointer group"
                >
                  <div className="w-full flex-1 flex items-end">
                    <div
                      className={cn(
                        'w-full rounded-t-md transition-colors duration-150',
                        val === 0
                          ? 'bg-[#ECEEE7]'
                          : isHovered
                            ? 'bg-[#141714]'
                            : 'bg-[#82BD2F] group-hover:bg-[#6FA524]',
                      )}
                      style={{ height: `${heightPct}%` }}
                      title={`${day.label}: ${chartMetric === 'sales' ? formatEGPCurrency(day.sales) : `${day.orders} طلب`}`}
                    />
                  </div>
                  <span className="text-[10px] text-[#8A9287] tabular-nums tracking-tight hidden sm:block">
                    {day.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Daily & Monthly Targets */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className={SURFACE_CARD}>
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl flex items-center justify-center bg-[#F3F5EE] text-[#4C5449] shrink-0">
                  <Target className="w-4 h-4" />
                </div>
                <h2 className="text-sm font-bold text-[#141714]">الأهداف اليومية</h2>
              </div>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#EDF7DC] text-[#3F6610] border border-[#CBE59E] tabular-nums">
                {dailyOverallPct}%
              </span>
            </div>

            <div className="space-y-3.5 mt-4">
              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="font-medium text-[#5E655C]">
                    الطلبات:{' '}
                    <span className="font-bold text-[#141714] tabular-nums">
                      {stats.todayOrderCount.toLocaleString('en-US')} / {targets.dailyOrders.toLocaleString('en-US')}
                    </span>
                  </span>
                  <span className="font-bold text-[#141714] tabular-nums">{dailyOrdersPct.toFixed(0)}%</span>
                </div>
                <div className="w-full h-2 bg-[#EAECE4] rounded-full overflow-hidden">
                  <div className="bg-[#82BD2F] h-full rounded-full transition-all" style={{ width: `${dailyOrdersPct}%` }} />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="font-medium text-[#5E655C]">
                    المبيعات:{' '}
                    <span className="font-bold text-[#141714] tabular-nums">
                      {formatEGPCurrency(stats.todaySales)} / {formatEGPCurrency(targets.dailySales)}
                    </span>
                  </span>
                  <span className="font-bold text-[#141714] tabular-nums">{dailySalesPct.toFixed(0)}%</span>
                </div>
                <div className="w-full h-2 bg-[#EAECE4] rounded-full overflow-hidden">
                  <div className="bg-[#82BD2F] h-full rounded-full transition-all" style={{ width: `${dailySalesPct}%` }} />
                </div>
              </div>
            </div>
          </div>

          <div className={SURFACE_CARD}>
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl flex items-center justify-center bg-[#F3F5EE] text-[#4C5449] shrink-0">
                  <Target className="w-4 h-4" />
                </div>
                <h2 className="text-sm font-bold text-[#141714]">الأهداف الشهرية</h2>
              </div>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#EDF7DC] text-[#3F6610] border border-[#CBE59E] tabular-nums">
                {monthlyOverallPct}%
              </span>
            </div>

            <div className="space-y-3.5 mt-4">
              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="font-medium text-[#5E655C]">
                    الطلبات:{' '}
                    <span className="font-bold text-[#141714] tabular-nums">
                      {stats.monthOrderCount.toLocaleString('en-US')} / {targets.monthlyOrders.toLocaleString('en-US')}
                    </span>
                  </span>
                  <span className="font-bold text-[#141714] tabular-nums">{monthlyOrdersPct.toFixed(0)}%</span>
                </div>
                <div className="w-full h-2 bg-[#EAECE4] rounded-full overflow-hidden">
                  <div className="bg-[#82BD2F] h-full rounded-full transition-all" style={{ width: `${monthlyOrdersPct}%` }} />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="font-medium text-[#5E655C]">
                    المبيعات:{' '}
                    <span className="font-bold text-[#141714] tabular-nums">
                      {formatEGPCurrency(stats.monthSales)} / {formatEGPCurrency(targets.monthlySales)}
                    </span>
                  </span>
                  <span className="font-bold text-[#141714] tabular-nums">{monthlySalesPct.toFixed(0)}%</span>
                </div>
                <div className="w-full h-2 bg-[#EAECE4] rounded-full overflow-hidden">
                  <div className="bg-[#141714] h-full rounded-full transition-all" style={{ width: `${monthlySalesPct}%` }} />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Achievement progress */}
        {nextTier && (
          <div className={SURFACE_CARD}>
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl flex items-center justify-center bg-[#F3F5EE] text-[#4C5449] shrink-0">
                  <Award className="w-4 h-4" />
                </div>
                <h2 className="text-sm font-bold text-[#141714]">
                  الإنجاز التالي: {nextTier.emoji} {nextTier.label}
                </h2>
              </div>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#F3F5EE] text-[#4C5449] tabular-nums">
                {pct(stats.monthOrderCount, nextTier.threshold).toFixed(0)}%
              </span>
            </div>

            <div className="mt-3.5">
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-[#5E655C] tabular-nums">
                  {stats.monthOrderCount.toLocaleString('en-US')} / {nextTier.threshold.toLocaleString('en-US')} طلب هذا الشهر
                </span>
                <span className="font-bold text-[#141714] tabular-nums">
                  {pct(stats.monthOrderCount, nextTier.threshold).toFixed(0)}%
                </span>
              </div>
              <div className="w-full h-2 bg-[#EAECE4] rounded-full overflow-hidden">
                <div
                  className="bg-[#82BD2F] h-full rounded-full transition-all"
                  style={{ width: `${pct(stats.monthOrderCount, nextTier.threshold)}%` }}
                />
              </div>
            </div>
          </div>
        )}
      </section>

      {/* SECTION 5: العلامات التجارية وتوزيع المصادر والحالات */}
      <section className="space-y-4">
        <h3 className="text-xs font-bold text-[#7A8277] mb-2.5">توزيع القنوات والحالات</h3>

        {brandBreakdown.length > 0 && (
          <div className={SURFACE_CARD}>
            <div className="flex items-center justify-between mb-3.5">
              <h2 className="text-sm font-bold text-[#141714]">أداء العلامات التجارية هذا الشهر</h2>
              <span className="text-xs text-[#7F877C] tabular-nums">
                {brandBreakdown.length.toLocaleString('en-US')} علامة
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {brandBreakdown.map((b) => (
                <div
                  key={b.id}
                  className="flex flex-col justify-between rounded-xl p-4 bg-[#FAFAF7] border border-[#E5E7DF]"
                >
                  <div className="flex items-center gap-2 mb-2">
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: b.color }} />
                    <span className="text-xs font-bold text-[#141714] truncate">{b.name}</span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#5E655C] tabular-nums">{b.orders.toLocaleString('en-US')} طلب</span>
                    <span className="font-extrabold text-[#141714] tabular-nums">{formatEGPCurrency(b.sales)}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className={SURFACE_CARD}>
            <h2 className="text-sm font-bold text-[#141714] mb-4">مصادر الطلبات هذا الشهر</h2>
            <div className="space-y-3">
              {(Object.entries(SOURCE_LABELS) as [OrderSource, string][]).map(([key, label]) => {
                const count = sourceBreakdown[key] || 0;
                const total = Object.values(sourceBreakdown).reduce((s, v) => s + (v || 0), 0);
                const share = total > 0 ? Math.round((count / total) * 100) : 0;
                return (
                  <div key={key} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-[#5E655C]">{label}</span>
                      <div className="flex items-center gap-2 tabular-nums">
                        <span className="font-bold text-[#141714]">{count.toLocaleString('en-US')}</span>
                        <span className="text-[#7F877C]">({share}%)</span>
                      </div>
                    </div>
                    <div className="w-full h-1.5 bg-[#EAECE4] rounded-full overflow-hidden">
                      <div className="bg-[#82BD2F] h-full rounded-full transition-all" style={{ width: `${share}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className={SURFACE_CARD}>
            <h2 className="text-sm font-bold text-[#141714] mb-4">توزيع الحالات</h2>
            <div className="grid grid-cols-2 gap-2.5">
              {(Object.entries(STATUS_LABELS) as [OrderStatus, string][]).map(([key, label]) => (
                <div
                  key={key}
                  onClick={() => goTo(`/orders?status=${key}`)}
                  className={cn(
                    'group flex items-center justify-between rounded-xl bg-[#FAFAF7] border border-[#E5E7DF] px-3.5 py-2.5 transition-colors',
                    inRouter && 'cursor-pointer hover:border-[#82BD2F]/60 hover:bg-white',
                  )}
                >
                  <span className="text-xs font-semibold text-[#5E655C]">{label}</span>
                  <div className="flex items-center gap-1.5">
                    <span className="font-extrabold text-[#141714] text-sm tabular-nums">
                      {(statusBreakdown[key] || 0).toLocaleString('en-US')}
                    </span>
                    {inRouter && (
                      <ArrowUpLeft className="w-3.5 h-3.5 text-[#5C8D1A] opacity-0 group-hover:opacity-100 transition-opacity" />
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

