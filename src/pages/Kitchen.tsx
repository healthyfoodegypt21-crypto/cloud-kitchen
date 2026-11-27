import { useEffect, useMemo, useRef, useState } from 'react';
import { ChefHat, ClipboardCheck, ClipboardList, CookingPot, Package2, Printer, Scale, Snowflake, Tags, Table2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { AppLayoutHeaderPortal } from '@/components/AppLayout';
import KitchenIngredientsPanel from '@/components/KitchenIngredientsPanel';
import KitchenIngredientsPrintSheet from '@/components/KitchenIngredientsPrintSheet';
import KitchenOrderAssemblyPrintSheet from '@/components/KitchenOrderAssemblyPrintSheet';
import KitchenOrderAssemblyTab from '@/components/KitchenOrderAssemblyTab';
import KitchenStickerPrintSheet from '@/components/KitchenStickerPrintSheet';
import KitchenReportPrintSheet from '@/components/KitchenReportPrintSheet';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAuth } from '@/hooks/useAuth';
import { isBrandScopedUser } from '@/lib/brandScope';
import { Brand } from '@/hooks/useBrands';
import { hasCompleteDemoOrders } from '@/lib/demoOrders';
import {
  aggregateDailyMealsByBrand,
  aggregateKitchenOrders,
  buildKitchenStickers,
  KITCHEN_CATEGORY_LABELS,
  KITCHEN_COOKED_CATEGORY_ORDER,
} from '@/lib/kitchen';
import {
  aggregateKitchenIngredients,
  CustomPortionWeightsMap,
  loadCustomPortionWeights,
  saveCustomPortionWeights,
} from '@/lib/kitchenIngredients';
import { buildKitchenOrderAssemblyReport } from '@/lib/kitchenOrderAssembly';
import { cn, formatArabicDate, getArabicWeekday, getTodayDateValue } from '@/lib/utils';
import { Meal, PackagePlan } from '@/types/menu';
import { Order } from '@/types/order';

interface Props {
  brands: Brand[];
  brandsLoading: boolean;
  orders: Order[];
  ordersLoading: boolean;
  meals: Meal[];
  packages: PackagePlan[];
  catalogLoading: boolean;
  seedDemoOrders: (brands: Brand[], options?: { silent?: boolean }) => Promise<boolean>;
}

type KitchenPrintMode = 'report' | 'stickers' | 'ingredients' | 'assembly' | null;
type KitchenSubTab = 'prep' | 'assembly';

export default function Kitchen({
  brands,
  brandsLoading,
  orders,
  ordersLoading,
  meals,
  packages,
  catalogLoading,
  seedDemoOrders,
}: Props) {
  const auth = useAuth();
  const { role } = auth;
  const isScoped = isBrandScopedUser(auth);
  const singleBrand = isScoped && brands.length === 1 ? brands[0] : null;
  const [activeSubTab, setActiveSubTab] = useState<KitchenSubTab>('prep');
  const [selectedDate, setSelectedDate] = useState(getTodayDateValue());
  const [selectedBrandId, setSelectedBrandId] = useState('all');
  const [assemblyCompanyFilter, setAssemblyCompanyFilter] = useState('all');
  const [assemblySearchQuery, setAssemblySearchQuery] = useState('');
  const [assemblyPrintScope, setAssemblyPrintScope] = useState<string>('all');
  const [printMode, setPrintMode] = useState<KitchenPrintMode>(null);
  const [ingredientsPrintScope, setIngredientsPrintScope] = useState<string>('all');
  const [customPortionWeights, setCustomPortionWeights] = useState<CustomPortionWeightsMap>(
    () => loadCustomPortionWeights(),
  );
  const hasAttemptedAutoSeedRef = useRef(false);
  const effectiveBrandId = singleBrand ? singleBrand.id : selectedBrandId;
  const effectiveAssemblyFilter = singleBrand ? singleBrand.id : assemblyCompanyFilter;

  const scopedOrders = useMemo(() => {
    if (!isScoped) return orders;
    const allowedIds = new Set(brands.map((b) => b.id));
    return orders.filter((order) => Boolean(order.brand_id && allowedIds.has(order.brand_id)));
  }, [brands, isScoped, orders]);

  const handleSaveCustomPortionWeights = (next: CustomPortionWeightsMap) => {
    setCustomPortionWeights(next);
    saveCustomPortionWeights(next);
  };

  useEffect(() => {
    if (role !== 'owner' || brands.length === 0 || ordersLoading || hasAttemptedAutoSeedRef.current) {
      return;
    }

    if (hasCompleteDemoOrders(orders)) {
      hasAttemptedAutoSeedRef.current = true;
      return;
    }

    hasAttemptedAutoSeedRef.current = true;
    void seedDemoOrders(brands, { silent: true });
  }, [brands, orders, ordersLoading, role, seedDemoOrders]);

  const summary = useMemo(() => aggregateKitchenOrders({
    orders: scopedOrders,
    brands,
    meals,
    packages,
    date: selectedDate,
    brandId: effectiveBrandId,
  }), [brands, effectiveBrandId, meals, scopedOrders, packages, selectedDate]);

  const groupedCategories = useMemo(() => {
    return summary.brands.map((brandSummary) => {
      const cookedCategories = KITCHEN_COOKED_CATEGORY_ORDER.map((category) => ({
        category,
        items: brandSummary.meals.filter(meal => meal.category === category),
      })).filter(section => section.items.length > 0);
      const frozenItems = brandSummary.meals.filter(meal => meal.category === 'frozen');
      const cookedMealCount = cookedCategories.reduce(
        (sum, section) => sum + section.items.reduce((sectionSum, item) => sectionSum + item.count, 0),
        0,
      );
      const frozenMealCount = frozenItems.reduce((sum, item) => sum + item.count, 0);

      return {
        ...brandSummary,
        categories: cookedCategories,
        frozenItems,
        cookedMealCount,
        frozenMealCount,
      };
    });
  }, [summary]);

  const weekdayLabel = getArabicWeekday(selectedDate);
  const formattedDate = formatArabicDate(selectedDate);
  const loading = brandsLoading || ordersLoading || catalogLoading;
  const selectedBrandName = effectiveBrandId === 'all'
    ? 'كل الشركات'
    : (brands.find(brand => brand.id === effectiveBrandId)?.name ?? 'براند');
  const stickers = useMemo(() => buildKitchenStickers(summary, meals), [summary, meals]);
  const dailyMealAggregation = useMemo(() => aggregateDailyMealsByBrand({ orders: scopedOrders, brands, meals, packages, date: selectedDate }), [brands, meals, scopedOrders, packages, selectedDate]);
  const ingredientsReport = useMemo(
    () =>
      aggregateKitchenIngredients({
        orders: scopedOrders,
        brands,
        meals,
        packages,
        date: selectedDate,
        customPortionWeights,
      }),
    [brands, customPortionWeights, meals, scopedOrders, packages, selectedDate],
  );
  const cookedDailyRows = useMemo(() => dailyMealAggregation.rows.filter(row => row.category !== 'frozen'), [dailyMealAggregation.rows]);
  const frozenDailyRows = useMemo(() => dailyMealAggregation.rows.filter(row => row.category === 'frozen'), [dailyMealAggregation.rows]);
  const cookedDailyTotal = useMemo(() => cookedDailyRows.reduce((sum, row) => sum + row.total, 0), [cookedDailyRows]);
  const frozenDailyTotal = useMemo(() => frozenDailyRows.reduce((sum, row) => sum + row.total, 0), [frozenDailyRows]);

  const assemblyReport = useMemo(
    () =>
      buildKitchenOrderAssemblyReport({
        orders: scopedOrders,
        brands,
        meals,
        packages,
        date: selectedDate,
        companyFilter: effectiveAssemblyFilter,
        searchQuery: assemblySearchQuery,
      }),
    [effectiveAssemblyFilter, assemblySearchQuery, brands, meals, scopedOrders, packages, selectedDate],
  );

  const companiesToPrintForAssembly = useMemo(() => {
    if (assemblyPrintScope === 'all') return assemblyReport.companies;
    return assemblyReport.companies.filter((c) => c.key === assemblyPrintScope);
  }, [assemblyPrintScope, assemblyReport.companies]);

  useEffect(() => {
    if (!printMode) {
      return;
    }

    const timeoutId = window.setTimeout(() => window.print(), 60);
    return () => window.clearTimeout(timeoutId);
  }, [printMode]);

  useEffect(() => {
    const resetPrintMode = () => setPrintMode(null);
    window.addEventListener('afterprint', resetPrintMode);

    return () => {
      window.removeEventListener('afterprint', resetPrintMode);
    };
  }, []);

  return (
    <>
    <div className={cn('space-y-5 print:space-y-3', (printMode || activeSubTab === 'assembly') && 'print:hidden')}>
      <AppLayoutHeaderPortal>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          {activeSubTab === 'assembly' ? (
            <Button
              type="button"
              size="sm"
              className="gap-1.5 text-xs font-bold"
              disabled={assemblyReport.companies.length === 0}
              onClick={() => {
                setAssemblyPrintScope('all');
                setPrintMode('assembly');
              }}
            >
              <Printer className="h-3.5 w-3.5" />
              <span>طباعة كل الكشوفات ({assemblyReport.companies.length})</span>
            </Button>
          ) : (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5 text-xs font-semibold"
                onClick={() => {
                  setIngredientsPrintScope(effectiveBrandId);
                  setPrintMode('ingredients');
                }}
                disabled={ingredientsReport.combined.items.length === 0}
              >
                <Scale className="h-3.5 w-3.5" />
                <span>طباعة كشف المكونات</span>
              </Button>
              <Button
                type="button"
                variant="dark"
                size="sm"
                className="gap-1.5 text-xs font-semibold"
                onClick={() => setPrintMode('stickers')}
                disabled={stickers.length === 0}
              >
                <Tags className="h-3.5 w-3.5" />
                <span>طباعة الاستيكرات</span>
              </Button>
              <Button
                type="button"
                size="sm"
                className="gap-1.5 text-xs font-bold"
                onClick={() => setPrintMode('report')}
              >
                <Printer className="h-3.5 w-3.5" />
                <span>طباعة أمر المطبخ</span>
              </Button>
            </>
          )}
        </div>
      </AppLayoutHeaderPortal>

      {/* Kitchen Sub-Navigation Tabs */}
      <Tabs
        value={activeSubTab}
        onValueChange={(val) => setActiveSubTab(val as KitchenSubTab)}
        dir="rtl"
        className="space-y-5"
      >
        <TabsList className="flex h-auto w-full sm:w-fit flex-wrap justify-start gap-1 rounded-xl bg-[#EAECE4] p-1 print:hidden">
          <TabsTrigger
            value="prep"
            className="rounded-lg px-4 py-2 text-xs font-bold gap-2 data-[state=active]:bg-[#141714] data-[state=active]:text-white"
          >
            <CookingPot className="h-4 w-4" />
            <span>أمر التحضير وحاسبة المكونات</span>
          </TabsTrigger>
          <TabsTrigger
            value="assembly"
            className="rounded-lg px-4 py-2 text-xs font-bold gap-2 data-[state=active]:bg-[#141714] data-[state=active]:text-white"
          >
            <ClipboardCheck className="h-4 w-4" />
            <span>كشف تجميع ومراجعة الطلبات</span>
            {assemblyReport.totalCustomerOrders > 0 && (
              <span className="rounded-full bg-[#82BD2F] text-[#141714] text-[10px] font-extrabold px-2 py-0.5 tabular-nums">
                {assemblyReport.totalCustomerOrders}
              </span>
            )}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="prep" className="space-y-5 mt-0">

      <div className="hidden print:block">
        <div className="flex items-center justify-between gap-3 border-b pb-3">
          <div>
            <h1 className="text-2xl font-bold text-[#141714]">تقرير المطبخ اليومي</h1>
            <p className="mt-1 text-sm text-[#5C635A]">{selectedBrandName} - {formattedDate}</p>
          </div>
          <div className="text-sm text-[#5C635A] tabular-nums">إجمالي الوجبات: {summary.totalMealCount.toLocaleString('en-US')}</div>
        </div>
      </div>

      <Card className="p-5 print:hidden">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-[1fr_240px_auto] lg:items-center">
          <div className="grid gap-1.5">
            <label className="text-xs font-semibold text-[#5C635A]">تاريخ التنفيذ</label>
            <div className="flex flex-wrap items-center gap-2.5">
              <Input type="date" className="max-w-[200px] h-11 text-xs tabular-nums" value={selectedDate} onChange={event => setSelectedDate(event.target.value)} />
              <span className="text-xs text-[#5C635A]">
                {weekdayLabel ? `${weekdayLabel} · ${formattedDate}` : 'اختر تاريخًا صالحًا'}
              </span>
            </div>
          </div>
          <div className="grid gap-1.5">
            <label className="text-xs font-semibold text-[#5C635A]">البراند</label>
            {singleBrand ? (
              <div className="flex h-11 items-center gap-2 rounded-xl border border-[#E5E7DF] bg-[#FAFAF7] px-3.5 text-xs font-bold text-[#141714]">
                <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: singleBrand.color }} />
                <span className="truncate">{singleBrand.name}</span>
              </div>
            ) : (
              <Select value={effectiveBrandId} onValueChange={setSelectedBrandId}>
                <SelectTrigger className="h-11 text-xs"><SelectValue placeholder={isScoped ? 'كل العلامات المصرح بها' : 'كل البراندات'} /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{isScoped ? 'كل العلامات المصرح بها' : 'كل البراندات'}</SelectItem>
                  {brands.map(brand => (
                    <SelectItem key={brand.id} value={brand.id}>{brand.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EDF7DC] border border-[#CBE59E] px-3 py-1.5 text-[11px] font-bold text-[#3F6610]">
              <ChefHat className="h-3.5 w-3.5 text-[#6FA524]" />
              الأرقام مطابقة لطلبات يوم التنفيذ
            </span>
          </div>
        </div>
      </Card>

      <div className="grid gap-4 sm:grid-cols-3 print:grid-cols-3 items-stretch">
        <Card className="p-5 flex flex-col justify-between gap-3 print:shadow-none">
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-semibold text-[#5E655C]">طلبات التنفيذ</span>
            <div className="w-9 h-9 rounded-xl flex items-center justify-center bg-[#F3F5EE] text-[#4C5449]">
              <ClipboardList className="w-4 h-4" />
            </div>
          </div>
          <p className="text-[28px] leading-none font-extrabold text-[#141714] tabular-nums tracking-tight">
            {summary.orderCount.toLocaleString('en-US')}{' '}
            <span className="text-[15px] font-semibold text-[#6E766B] mr-1">طلب</span>
          </p>
        </Card>
        <Card className="p-5 flex flex-col justify-between gap-3 print:shadow-none">
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-semibold text-[#5E655C]">إجمالي عدد الوجبات</span>
            <div className="w-9 h-9 rounded-xl flex items-center justify-center bg-[#F3F5EE] text-[#4C5449]">
              <CookingPot className="w-4 h-4" />
            </div>
          </div>
          <p className="text-[28px] leading-none font-extrabold text-[#141714] tabular-nums tracking-tight">
            {summary.totalMealCount.toLocaleString('en-US')}{' '}
            <span className="text-[15px] font-semibold text-[#6E766B] mr-1">وجبة</span>
          </p>
        </Card>
        <Card className="p-5 flex flex-col justify-between gap-3 print:shadow-none">
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-semibold text-[#5E655C]">الأصناف المختلفة</span>
            <div className="w-9 h-9 rounded-xl flex items-center justify-center bg-[#F3F5EE] text-[#4C5449]">
              <Package2 className="w-4 h-4" />
            </div>
          </div>
          <p className="text-[28px] leading-none font-extrabold text-[#141714] tabular-nums tracking-tight">
            {summary.totalDistinctMeals.toLocaleString('en-US')}{' '}
            <span className="text-[15px] font-semibold text-[#6E766B] mr-1">صنف</span>
          </p>
        </Card>
      </div>

      {summary.isCombinedView && !loading && summary.brands.length > 0 && (
        <div className="rounded-2xl border border-[#E5E7DF] bg-white px-5 py-3.5 text-xs text-[#5C635A] shadow-[0_1px_2px_rgba(20,23,20,0.03)] print:border">
          تم دمج الأصناف المتكررة بين كل الشركات في كشف واحد، كما تم تفكيك الباقات إلى أطباقها الفعلية وتجميعها مع نفس الأصناف لتسهيل التنفيذ على الشيف.
        </div>
      )}

      {!loading && (
        <KitchenIngredientsPanel
          report={ingredientsReport}
          selectedBrandFilter={effectiveBrandId}
          dateLabel={formattedDate}
          customPortionWeights={customPortionWeights}
          onSaveCustomPortionWeights={handleSaveCustomPortionWeights}
          onPrintIngredients={(scope) => {
            setIngredientsPrintScope(scope);
            setPrintMode('ingredients');
          }}
        />
      )}

      {!loading && cookedDailyRows.length > 0 && (
        <Card className="overflow-hidden print:shadow-none">
          <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0 border-b border-[#E5E7DF] pb-4">
            <div>
              <CardTitle className="flex items-center gap-2 text-base font-bold text-[#141714]"><Table2 className="h-4 w-4 text-[#6FA524]" />تجميع الوجبات اليومية (المستوية)</CardTitle>
              <p className="mt-1 text-xs text-[#5C635A]">إجمالي الوجبات المستوية المشتركة بين الصفحات مرتبة حسب القسم وأبجدياً داخل كل قسم.</p>
            </div>
            <span className="rounded-full bg-[#EDF7DC] border border-[#CBE59E] px-3 py-0.5 text-xs font-bold text-[#3F6610] tabular-nums">
              {cookedDailyTotal.toLocaleString('en-US')} وجبة
            </span>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full min-w-[680px] border-collapse text-right text-sm">
              <thead>
                <tr className="border-b border-[#E5E7DF] bg-[#F7F8F4] text-[12px] font-bold text-[#5C635A]">
                  <th className="px-4 py-3.5">القسم</th>
                  <th className="px-4 py-3.5">اسم الوجبة</th>
                  {dailyMealAggregation.brands.map(brand => <th key={brand.key} className="px-4 py-3.5 text-center">{brand.name}</th>)}
                  <th className="px-4 py-3.5 text-center">الإجمالي المطلوب</th>
                  <th className="px-4 py-3.5">الكومنتات / التعديلات</th>
                </tr>
              </thead>
              <tbody>
                {cookedDailyRows.map(row => (
                  <tr key={row.key} className="border-b border-[#EFF1EB] last:border-0 hover:bg-[#F7FBF0] transition-colors">
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <Badge variant="outline" className="text-[11px] font-semibold">{KITCHEN_CATEGORY_LABELS[row.category]}</Badge>
                    </td>
                    <td className="px-4 py-3.5 font-bold text-[#141714]">{row.label}</td>
                    {dailyMealAggregation.brands.map(brand => <td key={brand.key} className="px-4 py-3.5 text-center tabular-nums text-[#5C635A]">{(row.countsByBrand[brand.key] ?? 0).toLocaleString('en-US')}</td>)}
                    <td className="px-4 py-3.5 text-center font-extrabold text-[#3F6610] tabular-nums">{row.total.toLocaleString('en-US')}</td>
                    <td className="px-4 py-3.5">
                      {row.modifications.length === 0 ? (
                        <span className="text-[#8A9287]">—</span>
                      ) : (
                        <div className="space-y-1">
                          {row.modifications.map(modification => (
                            <div key={modification.key} className="flex items-start justify-between gap-2 text-xs">
                              <span className="text-[#5C635A]">{modification.instruction}</span>
                              <Badge variant="outline" className="shrink-0 rounded-full px-2 py-0 tabular-nums">{modification.count}</Badge>
                            </div>
                          ))}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      {!loading && frozenDailyRows.length > 0 && (
        <Card className="overflow-hidden border-[#C7DBFE] bg-[#EEF4FF]/30 print:shadow-none">
          <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0 border-b border-[#C7DBFE] bg-[#EEF4FF] pb-4">
            <div>
              <CardTitle className="flex items-center gap-2 text-base font-bold text-[#1D4ED8]">
                <Snowflake className="h-4 w-4 text-[#1D4ED8]" />
                تجميع وجبات Frozen / Ready to Cook (قسم مستقل)
              </CardTitle>
              <p className="mt-1 text-xs text-[#1D4ED8]/80">
                مفصولة بالكامل عن الوجبات المستوية لمنع تداخل الأسماء المتشابهة أثناء التحضير، ومرتبة أبجدياً.
              </p>
            </div>
            <span className="rounded-full bg-white border border-[#C7DBFE] px-3 py-0.5 text-xs font-bold text-[#1D4ED8] tabular-nums">
              {frozenDailyTotal.toLocaleString('en-US')} وجبة
            </span>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto bg-white">
            <table className="w-full min-w-[640px] border-collapse text-right text-sm">
              <thead>
                <tr className="border-b border-[#E5E7DF] bg-[#F7F8F4] text-[12px] font-bold text-[#5C635A]">
                  <th className="px-4 py-3.5">اسم الوجبة (Frozen / Ready to Cook)</th>
                  {dailyMealAggregation.brands.map(brand => <th key={brand.key} className="px-4 py-3.5 text-center">{brand.name}</th>)}
                  <th className="px-4 py-3.5 text-center">الإجمالي المطلوب</th>
                  <th className="px-4 py-3.5">الكومنتات / التعديلات</th>
                </tr>
              </thead>
              <tbody>
                {frozenDailyRows.map(row => (
                  <tr key={row.key} className="border-b border-[#EFF1EB] last:border-0 hover:bg-[#EEF4FF]/40 transition-colors">
                    <td className="px-4 py-3.5 font-bold text-[#141714]">
                      <div className="flex flex-wrap items-center gap-2">
                        <span>{row.label}</span>
                        <Badge variant="info" className="text-[10px] font-bold">
                          Frozen / نيء
                        </Badge>
                      </div>
                    </td>
                    {dailyMealAggregation.brands.map(brand => <td key={brand.key} className="px-4 py-3.5 text-center tabular-nums text-[#5C635A]">{(row.countsByBrand[brand.key] ?? 0).toLocaleString('en-US')}</td>)}
                    <td className="px-4 py-3.5 text-center font-extrabold text-[#1D4ED8] tabular-nums">{row.total.toLocaleString('en-US')}</td>
                    <td className="px-4 py-3.5">
                      {row.modifications.length === 0 ? (
                        <span className="text-[#8A9287]">—</span>
                      ) : (
                        <div className="space-y-1">
                          {row.modifications.map(modification => (
                            <div key={modification.key} className="flex items-start justify-between gap-2 text-xs">
                              <span className="text-[#5C635A]">{modification.instruction}</span>
                              <Badge variant="outline" className="shrink-0 rounded-full px-2 py-0 tabular-nums">{modification.count}</Badge>
                            </div>
                          ))}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      {loading ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <Skeleton className="h-48 w-full rounded-2xl" />
          <Skeleton className="h-48 w-full rounded-2xl" />
        </div>
      ) : groupedCategories.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="py-12 text-center">
            <p className="text-sm font-bold text-[#141714]">لا توجد وجبات مجمعة لهذا اليوم</p>
            <p className="mt-1 text-xs text-[#5C635A]">جرّب تغيير التاريخ أو البراند، أو أضف طلبات بتاريخ التنفيذ المطلوب.</p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-5">
          {groupedCategories.map((brandSummary) => (
            <div key={brandSummary.key} className="space-y-4">
              {brandSummary.categories.length > 0 && (
                <Card className="print:shadow-none print:break-inside-avoid">
                  <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0 border-b border-[#E5E7DF] pb-4">
                    <div>
                      <CardTitle className="text-base font-bold text-[#141714]">{brandSummary.brandName}</CardTitle>
                      <p className="mt-1 text-xs text-[#5C635A] tabular-nums">
                        {brandSummary.orderCount.toLocaleString('en-US')} طلبات · {brandSummary.cookedMealCount.toLocaleString('en-US')} وجبة مستوية للتجهيز
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {brandSummary.categories.map((section) => (
                        <span key={`${brandSummary.key}-${section.category}`} className="rounded-full bg-[#FAFAF7] border border-[#E5E7DF] px-3 py-0.5 text-[11px] font-semibold text-[#5C635A] tabular-nums">
                          {KITCHEN_CATEGORY_LABELS[section.category]}: {section.items.reduce((sum, item) => sum + item.count, 0).toLocaleString('en-US')}
                        </span>
                      ))}
                    </div>
                  </CardHeader>
                  <CardContent className="grid gap-4 p-5 lg:grid-cols-2 print:grid-cols-2">
                    {brandSummary.categories.map((section) => (
                      <div key={`${brandSummary.key}-${section.category}`} className="rounded-2xl border border-[#E5E7DF] bg-[#FAFAF7] p-4 print:bg-transparent print:break-inside-avoid">
                        <div className="mb-3 flex items-center justify-between gap-2">
                          <h3 className="text-sm font-bold text-[#141714]" dir="ltr">{KITCHEN_CATEGORY_LABELS[section.category]}</h3>
                          <Badge variant="outline" className="text-[11px] tabular-nums">{section.items.length} صنف</Badge>
                        </div>
                        <div className="space-y-2.5">
                          {section.items.map((item) => {
                            const matchedMeal = meals.find(
                              (m) =>
                                (!brandSummary.brandId || m.brand_id === brandSummary.brandId) &&
                                m.name.trim().toLowerCase() === item.label.trim().toLowerCase(),
                            );
                            return (
                              <div key={item.key} className="rounded-xl border border-[#E5E7DF] bg-white p-3.5 print:shadow-none print:break-inside-avoid">
                                <div className="flex items-center justify-between gap-3">
                                  <p className="text-sm font-bold text-[#141714]">{item.label}</p>
                                  <span className="rounded-full bg-[#EDF7DC] border border-[#CBE59E] px-2.5 py-0.5 text-xs font-extrabold text-[#3F6610] tabular-nums">{item.count.toLocaleString('en-US')}</span>
                                </div>
                                {matchedMeal?.ingredients && matchedMeal.ingredients.length > 0 && (
                                  <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] text-[#5C635A] tabular-nums">
                                    {matchedMeal.ingredients.map((ing, idx) => (
                                      <span key={`${ing.name}-${idx}`} className="rounded-full bg-[#FAFAF7] border border-[#E5E7DF] px-2 py-0.5">
                                        {ing.name}
                                        {(ing.weight_before_grams !== null || ing.weight_after_grams !== null) &&
                                          ` (${ing.weight_before_grams ?? '—'}g→${ing.weight_after_grams ?? '—'}g)`}
                                      </span>
                                    ))}
                                  </div>
                                )}
                                {item.modifications.length > 0 && (
                                  <div className="mt-3 space-y-2 border-t border-[#EFF1EB] pt-3">
                                    {item.modifications.map((modification) => (
                                      <div key={modification.key} className="flex items-start justify-between gap-3 text-sm">
                                        <p className="text-[#5C635A]">{modification.label}</p>
                                        <Badge variant="outline" className="shrink-0 rounded-full px-2.5 py-0.5">{modification.count}</Badge>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </CardContent>
                </Card>
              )}

              {brandSummary.frozenItems.length > 0 && (
                <Card className="border-[#C7DBFE] bg-[#EEF4FF]/30 print:shadow-none print:break-inside-avoid">
                  <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0 border-b border-[#C7DBFE] bg-[#EEF4FF] pb-4">
                    <div>
                      <CardTitle className="flex items-center gap-2 text-base font-bold text-[#1D4ED8]">
                        <Snowflake className="h-4 w-4 text-[#1D4ED8]" />
                        <span>{brandSummary.brandName} — {KITCHEN_CATEGORY_LABELS.frozen}</span>
                      </CardTitle>
                      <p className="mt-1 text-xs text-[#1D4ED8]/80 tabular-nums">
                        قسم مستقل للوجبات الفروزن والجاهزة للتسوية (لا تُحضّر مع الوجبات المستوية) · {brandSummary.frozenMealCount.toLocaleString('en-US')} وجبة
                      </p>
                    </div>
                    <Badge variant="info" className="bg-white text-[11px] tabular-nums">
                      {brandSummary.frozenItems.length} صنف
                    </Badge>
                  </CardHeader>
                  <CardContent className="p-5">
                    <div className="grid gap-3 lg:grid-cols-2 print:grid-cols-2">
                      {brandSummary.frozenItems.map((item) => {
                        const matchedMeal = meals.find(
                          (m) =>
                            (!brandSummary.brandId || m.brand_id === brandSummary.brandId) &&
                            m.name.trim().toLowerCase() === item.label.trim().toLowerCase(),
                        );
                        return (
                          <div key={item.key} className="rounded-xl border border-[#C7DBFE] bg-white p-3.5 print:shadow-none print:break-inside-avoid">
                            <div className="flex items-center justify-between gap-3">
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="text-sm font-bold text-[#141714]">{item.label}</p>
                                <Badge variant="info" className="text-[10px] font-bold">
                                  Frozen / نيء
                                </Badge>
                              </div>
                              <span className="rounded-full bg-[#EEF4FF] border border-[#C7DBFE] px-2.5 py-0.5 text-xs font-extrabold text-[#1D4ED8] tabular-nums">
                                {item.count.toLocaleString('en-US')}
                              </span>
                            </div>
                            {matchedMeal?.ingredients && matchedMeal.ingredients.length > 0 && (
                              <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] text-[#5C635A] tabular-nums">
                                {matchedMeal.ingredients.map((ing, idx) => (
                                  <span key={`${ing.name}-${idx}`} className="rounded-full bg-[#FAFAF7] border border-[#E5E7DF] px-2 py-0.5">
                                    {ing.name}
                                    {(ing.weight_before_grams !== null || ing.weight_after_grams !== null) &&
                                      ` (${ing.weight_before_grams ?? '—'}g→${ing.weight_after_grams ?? '—'}g)`}
                                  </span>
                                ))}
                              </div>
                            )}
                            {item.modifications.length > 0 && (
                              <div className="mt-3 space-y-2 border-t pt-3">
                                {item.modifications.map((modification) => (
                                  <div key={modification.key} className="flex items-start justify-between gap-3 text-sm">
                                    <p className="text-muted-foreground">{modification.label}</p>
                                    <Badge variant="outline" className="shrink-0 rounded-full px-2.5 py-0.5">{modification.count}</Badge>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </CardContent>
                </Card>
              )}
            </div>
          ))}
        </div>
      )}
        </TabsContent>

        <TabsContent value="assembly" className="mt-0">
          <KitchenOrderAssemblyTab
            selectedDate={selectedDate}
            onSelectedDateChange={setSelectedDate}
            selectedCompanyFilter={effectiveAssemblyFilter}
            onSelectedCompanyFilterChange={setAssemblyCompanyFilter}
            searchQuery={assemblySearchQuery}
            onSearchQueryChange={setAssemblySearchQuery}
            brands={brands}
            report={assemblyReport}
            loading={loading}
            onPrintAll={() => {
              setAssemblyPrintScope('all');
              setPrintMode('assembly');
            }}
            onPrintSingleCompany={(companyKey) => {
              setAssemblyPrintScope(companyKey);
              setPrintMode('assembly');
            }}
          />
        </TabsContent>
      </Tabs>
    </div>
    {printMode === 'report' && <KitchenReportPrintSheet summary={summary} dateLabel={formattedDate} brandLabel={selectedBrandName} />}
    {printMode === 'stickers' && <KitchenStickerPrintSheet stickers={stickers} />}
    {printMode === 'ingredients' && (
      <KitchenIngredientsPrintSheet
        report={ingredientsReport}
        activeScope={ingredientsPrintScope}
        dateLabel={formattedDate}
      />
    )}
    {(printMode === 'assembly' || (!printMode && activeSubTab === 'assembly')) && (
      <KitchenOrderAssemblyPrintSheet
        companies={printMode === 'assembly' ? companiesToPrintForAssembly : assemblyReport.companies}
        dateLabel={formattedDate}
        weekdayLabel={weekdayLabel}
      />
    )}
    </>
  );
}