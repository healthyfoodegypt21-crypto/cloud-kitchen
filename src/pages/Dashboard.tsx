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

const CARD_BASE =
  'h-full flex flex-col justify-between p-5 sm:p-6 bg-white border border-[#E5E7DF] rounded-[20px] shadow-[0_2px_12px_rgba(20,23,20,0.03)] hover:border-[#D2D6C8] transition-all duration-200';

export default function Dashboard({ orders, brands, getTarget }: Props) {
  const inRouter = useInRouterContext();
  const navRef = useRef<((to: string) => void) | null>(null);
  const [chartMetric, setChartMetric] = useState<'sales' | 'orders'>('sales');
  const [hoveredDayIdx, setHoveredDayIdx] = useState<number | null>(null);

  const goTo = (to: string) => {
    if (navRef.current) {
      navRef.current(to);
    }
  };

  const today = new Date().toISOString().slice(0, 10);
  const month = new Date().toISOString().slice(0, 7);
  const now = Date.now();
  const pct = (val: number, target: number) => (target > 0 ? Math.min(100, (val / target) * 100) : 0);

  const getDayKey = (value: string) => value.slice(0, 10);

  const getCustomerKey = (order: Order) => `${order.brand_id ?? 'no-brand'}:${order.phone}`;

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

  const quickWins = useMemo(() => {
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

    return [
      {
        key: 'delayed',
        title: 'طلبات معرضة للتأخير',
        value: `${delayedOrders.toLocaleString('en-US')} طلب`,
        hint:
          delayedOrders > 0
            ? 'راجع الطلبات المفتوحة الأقدم من 6 ساعات قبل أن تتحول إلى إلغاء.'
            : 'لا توجد طلبات متأخرة حرجة الآن.',
        icon: AlertTriangle,
        urgent: delayedOrders > 0,
        href: '/orders?delayed=1',
        iconBadgeClass:
          delayedOrders > 0
            ? 'bg-[#FEF7E6] text-[#9A5B04] border border-[#F5D08A]'
            : 'bg-[#F3F5EE] text-[#9A5B04]',
      },
      {
        key: 'missed-revenue',
        title: 'إيراد مهدور اليوم',
        value: formatEGPCurrency(missedRevenue),
        hint:
          missedRevenue > 0
            ? 'هذا هو أثر الطلبات الملغية اليوم مباشرة على الكاش.'
            : 'لم تخسر إيراداً من الإلغاء اليوم.',
        icon: CircleDollarSign,
        urgent: false,
        href: '/orders?status=cancelled',
        iconBadgeClass: 'bg-[#FDF0EF] text-[#B42318] border border-[#F5C2BE]',
      },
      {
        key: 'recovery',
        title: 'فرصة استرجاع عملاء',
        value: `${atRiskCustomers.toLocaleString('en-US')} عميل`,
        hint:
          atRiskCustomers > 0
            ? 'ابعت عرض رجوع للعملاء غير النشطين منذ 14 إلى 30 يوماً.'
            : 'لا توجد قائمة استرجاع ساخنة الآن.',
        icon: Repeat,
        urgent: false,
        href: '/customers?segment=at_risk',
        iconBadgeClass: 'bg-[#EEF4FF] text-[#1D4ED8] border border-[#C7DBFE]',
      },
      {
        key: 'best-source',
        title: 'أفضل مصدر بيع',
        value: bestSourceEntry ? SOURCE_LABELS[bestSourceEntry[0] as OrderSource] : 'لا يوجد',
        hint: bestSourceEntry
          ? `المصدر الأقوى جلب ${(bestSourceEntry[1] || 0).toLocaleString('en-US')} طلب هذا الشهر. ركز عليه اليوم.`
          : 'ابدأ تتبع مصدر أول طلب فعلي.',
        icon: Sparkles,
        urgent: false,
        href: '/orders?preset=all',
        iconBadgeClass: 'bg-[#EDF7DC] text-[#3F6610] border border-[#CBE59E]',
      },
    ];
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

  const efficiencySnapshot = [
    {
      label: 'ستريك تحقيق الهدف',
      value: streak.toLocaleString('en-US'),
      caption: 'يوم متتالي فوق هدف الإيراد',
    },
    {
      label: 'متوسط الطلب اليوم',
      value: formatEGPCurrency(stats.averageOrderValue),
      caption: 'كل رفع هنا يؤثر مباشرة على المكسب',
    },
    {
      label: 'إلغاء اليوم',
      value: `${stats.cancellationRate.toFixed(0)}%`,
      caption: 'الهدف الصحي أقل من 5%',
    },
    {
      label: 'العملاء العائدون',
      value: `${repeatCustomerRate.toFixed(0)}%`,
      caption: 'كل عميل عائد أرخص من اكتساب عميل جديد',
    },
  ];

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

  const primaryVolumeCards = [
    {
      label: 'طلبات اليوم',
      value: stats.todayOrderCount.toLocaleString('en-US'),
      icon: ClipboardList,
      highlighted: false,
      href: '/orders',
      footer: (
        <span className="text-[11px] text-[#5C635A] tabular-nums tracking-tight">
          تم تسليم {stats.deliveredToday.length.toLocaleString('en-US')} طلب اليوم
        </span>
      ),
    },
    {
      label: 'الطلبات النشطة',
      value: stats.activeOrders.toLocaleString('en-US'),
      icon: Clock,
      highlighted: false,
      href: '/orders?status=active',
      footer:
        stats.activeOrders > 0 ? (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#FEF7E6] text-[#9A5B04] border border-[#F5D08A]">
            قيد التشغيل والمتابعة
          </span>
        ) : (
          <span className="text-[11px] text-[#5C635A]">لا توجد طلبات معلقة</span>
        ),
    },
    {
      label: 'مبيعات اليوم',
      value: formatEGPCurrency(stats.todaySales),
      icon: DollarSign,
      highlighted: false,
      href: '/orders',
      footer: (
        <span className="text-[11px] text-[#5C635A] tabular-nums tracking-tight">
          {dailySalesPct.toFixed(0)}% من الهدف اليومي
        </span>
      ),
    },
    {
      label: 'مبيعات الشهر',
      value: formatEGPCurrency(stats.monthSales),
      icon: TrendingUp,
      highlighted: true,
      href: '/orders?preset=all',
      footer: (
        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#1F241F] text-[#96D43B] border border-[#4E7D1E] tabular-nums tracking-tight">
          {stats.monthOrderCount.toLocaleString('en-US')} طلب هذا الشهر
        </span>
      ),
    },
  ];

  const maxChartVal = Math.max(
    1,
    ...trend14Days.map((d) => (chartMetric === 'sales' ? d.sales : d.orders)),
  );
  const activeTrendPoint = hoveredDayIdx !== null ? trend14Days[hoveredDayIdx] : trend14Days[trend14Days.length - 1];

  return (
    <div className="space-y-5" data-tier={currentTier?.badge ?? 'none'}>
      {inRouter && <RouterBridge navRef={navRef} />}
      {/* ROW 1: Executive Focus (Deep Obsidian Hero Card) & Daily Momentum */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* 1. Daily Mission Hero Card */}
        <div className="lg:col-span-7 h-full flex flex-col justify-between p-6 bg-[#141714] border border-[#303730] rounded-[20px] text-white shadow-[0_12px_32px_rgba(20,23,20,0.14)] relative overflow-hidden">
          <div className="flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-1.5 bg-[#1B2E16] text-[#96D43B] border border-[#4E7D1E] px-3 py-1 rounded-full text-xs font-bold">
              مهمة اليوم 🔥
            </span>
            <span className="text-2xl font-extrabold text-[#96D43B] tabular-nums tracking-tight">
              {missionProgress.toFixed(0)}%
            </span>
          </div>

          <div className="mt-3">
            <h2 className="text-lg font-extrabold text-white">{missionLabel}</h2>
            <p className="text-xs text-[#A7B0A4] mt-1.5 leading-relaxed">
              كل زيادة في متوسط الطلب وتقليل الإلغاء ترفع الربح أسرع من مجرد زيادة عدد الأوردرات.
            </p>
          </div>

          <div className="mt-5 space-y-2">
            <div className="w-full h-2.5 bg-[#1F241F] border border-[#303730] rounded-full overflow-hidden">
              <div
                className="bg-[#82BD2F] h-full rounded-full transition-all shadow-[0_0_16px_rgba(130,189,47,0.55)]"
                style={{ width: `${missionProgress}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] text-[#A7B0A4] tabular-nums">
              <span>إيراد اليوم: <strong className="text-white">{formatEGPCurrency(stats.todaySales)}</strong></span>
              <span>طلبات اليوم: <strong className="text-[#96D43B]">{stats.todayOrderCount.toLocaleString('en-US')}</strong></span>
            </div>
          </div>
        </div>

        {/* 2. Quick Efficiency Snapshot */}
        <div className="lg:col-span-5 grid grid-cols-2 gap-3.5">
          {efficiencySnapshot.map((item) => (
            <div
              key={item.label}
              className="h-full bg-white border border-[#E5E7DF] rounded-[20px] p-4 shadow-[0_2px_12px_rgba(20,23,20,0.03)] hover:border-[#CBE59E] hover:-translate-y-0.5 transition-all duration-200 flex flex-col justify-between"
            >
              <div className="text-[13px] font-semibold text-[#5C635A]">{item.label}</div>
              <div className="text-2xl font-extrabold text-[#141714] tabular-nums tracking-tight mt-1.5">
                {item.value}
              </div>
              <div className="text-[11px] text-[#8A9287] line-clamp-1 mt-1">{item.caption}</div>
            </div>
          ))}
        </div>
      </div>

      {/* ROW 2: Primary Revenue & Order Volume */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-stretch">
        {primaryVolumeCards.map(({ label, value, icon: Icon, highlighted, href, footer }) => (
          <div
            key={label}
            onClick={() => goTo(href)}
            className={cn(
              inRouter && 'cursor-pointer group hover:-translate-y-0.5',
              highlighted
                ? 'h-full flex flex-col justify-between p-5 sm:p-6 bg-[#1B2E16] border border-[#4E7D1E] rounded-[20px] text-white shadow-[0_10px_28px_rgba(27,46,22,0.18)] transition-all duration-200'
                : cn(CARD_BASE, inRouter && 'hover:border-[#CBE59E] hover:shadow-[0_8px_24px_rgba(20,23,20,0.06)]'),
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <span className={cn('text-[13px] font-semibold', highlighted ? 'text-[#A7B0A4]' : 'text-[#5C635A]')}>
                {label}
              </span>
              <div
                className={cn(
                  'w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors',
                  highlighted
                    ? 'bg-[#141714]/60 text-[#96D43B] border border-[#4E7D1E]'
                    : 'bg-[#F3F5EE] text-[#6FA524] group-hover:bg-[#EDF7DC]',
                )}
              >
                <Icon className="w-4 h-4" />
              </div>
            </div>
            <div
              className={cn(
                'text-[28px] leading-tight font-extrabold tabular-nums tracking-tight my-3',
                highlighted ? 'text-[#96D43B]' : 'text-[#141714]',
              )}
            >
              {value}
            </div>
            <div className="flex items-center justify-between gap-2">
              {footer}
              {inRouter && (
                <ArrowUpLeft
                  className={cn(
                    'w-4 h-4 transition-colors shrink-0',
                    highlighted ? 'text-[#96D43B]' : 'text-[#8A9287] group-hover:text-[#6FA524]',
                  )}
                />
              )}
            </div>
          </div>
        ))}
      </div>

      {/* ROW 3: Operational Risk & Growth Insights (Actionable Drill-Down) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-stretch">
        {quickWins.map(({ key, title, value, hint, icon: Icon, urgent, href, iconBadgeClass }) => (
          <div
            key={key}
            onClick={() => goTo(href)}
            className={cn(
              'h-full flex flex-col justify-between p-5 sm:p-6 rounded-[20px] shadow-[0_2px_12px_rgba(20,23,20,0.03)] transition-all duration-200',
              inRouter && 'cursor-pointer group hover:-translate-y-0.5',
              urgent
                ? 'bg-[#FEF7E6] border border-[#F5D08A] border-r-[3px] border-r-[#D97706]'
                : 'bg-white border border-[#E5E7DF] hover:border-[#CBE59E] hover:shadow-[0_8px_24px_rgba(20,23,20,0.06)]',
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className={cn(
                  'text-[13px] font-semibold',
                  urgent ? 'text-[#9A5B04]' : 'text-[#5C635A]',
                )}
              >
                {title}
              </span>
              <div
                className={cn(
                  'w-10 h-10 rounded-xl flex items-center justify-center shrink-0',
                  iconBadgeClass,
                )}
              >
                <Icon className="w-4 h-4" />
              </div>
            </div>

            <div
              className={cn(
                'text-[28px] leading-tight font-extrabold tabular-nums tracking-tight my-3',
                urgent ? 'text-[#9A5B04]' : 'text-[#141714]',
              )}
            >
              {value}
            </div>

            <div className="flex items-end justify-between gap-2">
              <p
                className={cn(
                  'text-xs leading-relaxed',
                  urgent ? 'text-[#9A5B04]/90' : 'text-[#5C635A]',
                )}
              >
                {hint}
              </p>
              {inRouter && (
                <ArrowUpLeft
                  className={cn(
                    'w-4 h-4 shrink-0 transition-colors',
                    urgent
                      ? 'text-[#9A5B04]'
                      : 'text-[#8A9287] group-hover:text-[#6FA524]',
                  )}
                />
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Interactive 14-Day Revenue & Order Volume Trend */}
      <div className={CARD_BASE}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#F3F5EE] text-[#6FA524] flex items-center justify-center shrink-0">
              <BarChart3 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#141714]">اتجاه الأداء خلال آخر 14 يوماً</h2>
              {activeTrendPoint ? (
                <div className="mt-1 inline-flex items-center gap-2 rounded-lg bg-[#141714] px-2.5 py-0.5 text-[11px] font-semibold text-white tabular-nums tracking-tight">
                  <span className="text-[#A7B0A4]">{activeTrendPoint.label}</span>
                  <span className="text-[#96D43B] font-bold">{formatEGPCurrency(activeTrendPoint.sales)}</span>
                  <span className="text-[#A7B0A4]">·</span>
                  <span className="text-white">{activeTrendPoint.orders.toLocaleString('en-US')} طلب</span>
                </div>
              ) : null}
            </div>
          </div>

          <div className="inline-flex items-center rounded-xl bg-[#EAECE4] p-1 gap-1">
            <button
              type="button"
              onClick={() => setChartMetric('sales')}
              className={cn(
                'px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer',
                chartMetric === 'sales' ? 'bg-[#141714] text-white shadow-xs' : 'text-[#5C635A] hover:text-[#141714]',
              )}
            >
              الإيراد اليومي
            </button>
            <button
              type="button"
              onClick={() => setChartMetric('orders')}
              className={cn(
                'px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer',
                chartMetric === 'orders' ? 'bg-[#141714] text-white shadow-xs' : 'text-[#5C635A] hover:text-[#141714]',
              )}
            >
              عدد الطلبات
            </button>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-14 gap-2 items-end h-36 pt-2 border-b border-[#ECEEE7] pb-2" style={{ gridTemplateColumns: 'repeat(14, minmax(0, 1fr))' }}>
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
                      'w-full rounded-t-lg transition-all duration-200',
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

      {/* ROW 4: Daily & Monthly Targets */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
        {/* Daily Targets */}
        <div className={CARD_BASE}>
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-[#F3F5EE] text-[#6FA524] shrink-0">
                <Target className="w-5 h-5" />
              </div>
              <h2 className="text-sm font-bold text-[#141714]">الأهداف اليومية</h2>
            </div>
            <span className="px-3 py-0.5 rounded-full text-xs font-bold bg-[#EDF7DC] text-[#3F6610] border border-[#CBE59E] tabular-nums tracking-tight">
              {dailyOverallPct}%
            </span>
          </div>

          <div className="space-y-4 mt-4">
            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="font-medium text-[#5C635A]">
                  الطلبات:{' '}
                  <span className="font-bold text-[#141714] tabular-nums tracking-tight">
                    {stats.todayOrderCount.toLocaleString('en-US')} / {targets.dailyOrders.toLocaleString('en-US')}
                  </span>
                </span>
                <span className="font-bold text-[#141714] tabular-nums tracking-tight">
                  {dailyOrdersPct.toFixed(0)}%
                </span>
              </div>
              <div className="w-full h-2.5 bg-[#EAECE4] rounded-full overflow-hidden">
                <div
                  className="bg-[#82BD2F] h-full rounded-full transition-all"
                  style={{ width: `${dailyOrdersPct}%` }}
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="font-medium text-[#5C635A]">
                  المبيعات:{' '}
                  <span className="font-bold text-[#141714] tabular-nums tracking-tight">
                    {formatEGPCurrency(stats.todaySales)} / {formatEGPCurrency(targets.dailySales)}
                  </span>
                </span>
                <span className="font-bold text-[#141714] tabular-nums tracking-tight">
                  {dailySalesPct.toFixed(0)}%
                </span>
              </div>
              <div className="w-full h-2.5 bg-[#EAECE4] rounded-full overflow-hidden">
                <div
                  className="bg-[#82BD2F] h-full rounded-full transition-all"
                  style={{ width: `${dailySalesPct}%` }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Monthly Targets */}
        <div className={CARD_BASE}>
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-[#F3F5EE] text-[#141714] shrink-0">
                <Target className="w-5 h-5" />
              </div>
              <h2 className="text-sm font-bold text-[#141714]">الأهداف الشهرية</h2>
            </div>
            <span className="px-3 py-0.5 rounded-full text-xs font-bold bg-[#EDF7DC] text-[#3F6610] border border-[#CBE59E] tabular-nums tracking-tight">
              {monthlyOverallPct}%
            </span>
          </div>

          <div className="space-y-4 mt-4">
            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="font-medium text-[#5C635A]">
                  الطلبات:{' '}
                  <span className="font-bold text-[#141714] tabular-nums tracking-tight">
                    {stats.monthOrderCount.toLocaleString('en-US')} / {targets.monthlyOrders.toLocaleString('en-US')}
                  </span>
                </span>
                <span className="font-bold text-[#141714] tabular-nums tracking-tight">
                  {monthlyOrdersPct.toFixed(0)}%
                </span>
              </div>
              <div className="w-full h-2.5 bg-[#EAECE4] rounded-full overflow-hidden">
                <div
                  className="bg-[#82BD2F] h-full rounded-full transition-all"
                  style={{ width: `${monthlyOrdersPct}%` }}
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="font-medium text-[#5C635A]">
                  المبيعات:{' '}
                  <span className="font-bold text-[#141714] tabular-nums tracking-tight">
                    {formatEGPCurrency(stats.monthSales)} / {formatEGPCurrency(targets.monthlySales)}
                  </span>
                </span>
                <span className="font-bold text-[#141714] tabular-nums tracking-tight">
                  {monthlySalesPct.toFixed(0)}%
                </span>
              </div>
              <div className="w-full h-2.5 bg-[#EAECE4] rounded-full overflow-hidden">
                <div
                  className="bg-[#141714] h-full rounded-full transition-all"
                  style={{ width: `${monthlySalesPct}%` }}
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Achievement progress */}
      {nextTier && (
        <div className={CARD_BASE}>
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-[#FEF7E6] text-[#9A5B04] border border-[#F5D08A] shrink-0">
                <Award className="w-5 h-5" />
              </div>
              <h2 className="text-sm font-bold text-[#141714]">
                الإنجاز التالي: {nextTier.emoji} {nextTier.label}
              </h2>
            </div>
            <span className="px-3 py-0.5 rounded-full text-xs font-bold bg-[#FEF7E6] text-[#9A5B04] border border-[#F5D08A] tabular-nums tracking-tight">
              {pct(stats.monthOrderCount, nextTier.threshold).toFixed(0)}%
            </span>
          </div>

          <div className="mt-4">
            <div className="flex justify-between text-xs mb-1.5">
              <span className="text-[#5C635A] tabular-nums tracking-tight">
                {stats.monthOrderCount.toLocaleString('en-US')} / {nextTier.threshold.toLocaleString('en-US')} طلب هذا الشهر
              </span>
              <span className="font-bold text-[#141714] tabular-nums tracking-tight">
                {pct(stats.monthOrderCount, nextTier.threshold).toFixed(0)}%
              </span>
            </div>
            <div className="w-full h-2.5 bg-[#EAECE4] rounded-full overflow-hidden">
              <div
                className="bg-[#82BD2F] h-full rounded-full transition-all"
                style={{ width: `${pct(stats.monthOrderCount, nextTier.threshold)}%` }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Brand performance */}
      {brandBreakdown.length > 0 && (
        <div className={CARD_BASE}>
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-bold text-[#141714]">أداء العلامات التجارية هذا الشهر</h2>
            <span className="text-xs text-[#8A9287] tabular-nums tracking-tight">
              {brandBreakdown.length.toLocaleString('en-US')} علامة
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            {brandBreakdown.map((b) => (
              <div
                key={b.id}
                className="h-full flex flex-col justify-between rounded-2xl p-4 bg-[#FAFAF7] border border-[#E5E7DF] hover:border-[#CBE59E] transition-colors"
              >
                <div className="flex items-center gap-2 mb-2.5">
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: b.color }} />
                  <span className="text-xs font-bold text-[#141714] truncate">{b.name}</span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#5C635A] tabular-nums tracking-tight">
                    {b.orders.toLocaleString('en-US')} طلب
                  </span>
                  <span className="font-extrabold text-[#141714] tabular-nums tracking-tight">
                    {formatEGPCurrency(b.sales)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Source breakdown + Status breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
        <div className={CARD_BASE}>
          <h2 className="text-sm font-bold text-[#141714] mb-4">مصادر الطلبات هذا الشهر</h2>
          <div className="space-y-3 flex-1 flex flex-col justify-between">
            {(Object.entries(SOURCE_LABELS) as [OrderSource, string][]).map(([key, label]) => {
              const count = sourceBreakdown[key] || 0;
              const total = Object.values(sourceBreakdown).reduce((s, v) => s + (v || 0), 0);
              const share = total > 0 ? Math.round((count / total) * 100) : 0;
              return (
                <div key={key} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[#5C635A]">{label}</span>
                    <div className="flex items-center gap-2 tabular-nums tracking-tight">
                      <span className="font-bold text-[#141714]">{count.toLocaleString('en-US')}</span>
                      <span className="text-[#8A9287]">({share}%)</span>
                    </div>
                  </div>
                  <div className="w-full h-2 bg-[#EAECE4] rounded-full overflow-hidden">
                    <div
                      className="bg-[#82BD2F] h-full rounded-full transition-all"
                      style={{ width: `${share}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className={CARD_BASE}>
          <h2 className="text-sm font-bold text-[#141714] mb-4">توزيع الحالات</h2>
          <div className="grid grid-cols-2 gap-2.5 flex-1">
            {(Object.entries(STATUS_LABELS) as [OrderStatus, string][]).map(([key, label]) => (
              <div
                key={key}
                onClick={() => goTo(`/orders?status=${key}`)}
                className={cn(
                  'flex items-center justify-between rounded-xl bg-[#FAFAF7] border border-[#E5E7DF] px-3.5 py-3 transition-all',
                  inRouter && 'cursor-pointer hover:bg-[#EDF7DC]/60 hover:border-[#CBE59E] hover:-translate-y-0.5',
                )}
              >
                <span className="text-xs font-semibold text-[#5C635A]">{label}</span>
                <span className="font-extrabold text-[#141714] text-sm tabular-nums tracking-tight">
                  {(statusBreakdown[key] || 0).toLocaleString('en-US')}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
