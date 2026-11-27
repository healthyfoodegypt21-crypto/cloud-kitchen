import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  Building2,
  CalendarDays,
  CheckCircle2,
  Download,
  FileText,
  FolderTree,
  Lightbulb,
  Pencil,
  PieChart as PieChartIcon,
  Plus,
  Receipt,
  RefreshCcw,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AppLayoutHeaderPortal } from '@/components/AppLayout';
import NewExpenseDialog from '@/components/finance/NewExpenseDialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAuth } from '@/hooks/useAuth';
import { useBrands } from '@/hooks/useBrands';
import { useFinance } from '@/hooks/useFinance';
import { useMenuCatalog } from '@/hooks/useMenuCatalog';
import { useOrders } from '@/hooks/useOrders';
import { computeFinancialPnL, generateCostSavingInsights } from '@/lib/financeEngine';
import { cn, formatEGPCurrency, getTodayDateValue } from '@/lib/utils';
import {
  ALLOCATION_TYPE_LABELS,
  AllocationType,
  ExpenseCategory,
  ExpenseRecord,
  ExpenseType,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  SOURCE_TYPE_LABELS,
} from '@/types/finance';

const DONUT_COLORS = ['#82BD2F', '#141714', '#D97706', '#1D4ED8', '#6FA524', '#5C635A'];

const RECHARTS_TOOLTIP_STYLE = {
  backgroundColor: '#141714',
  border: '1px solid #303730',
  borderRadius: '14px',
  color: '#FFFFFF',
  fontSize: '12px',
  boxShadow: '0 10px 25px rgba(20,23,20,0.22)',
};

function getMonthDateBounds() {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const lastDay = new Date(yyyy, now.getMonth() + 1, 0).getDate();
  return {
    start: `${yyyy}-${mm}-01`,
    end: `${yyyy}-${mm}-${String(lastDay).padStart(2, '0')}`,
  };
}

export default function Expenses() {
  const navigate = useNavigate();
  const { isDemoMode } = useAuth();
  const { brands, loading: brandsLoading } = useBrands();
  const { orders, loading: ordersLoading } = useOrders();
  const { meals, packages } = useMenuCatalog();

  const {
    categories,
    expenses,
    purchaseHistory,
    inventoryItems,
    actualFoodUsageCost,
    storageMode,
    loading: financeLoading,
    refresh,
    uploadReceipt,
    openReceipt,
    saveExpense,
    deleteExpense,
    saveSubcategory,
    deleteSubcategory,
  } = useFinance(brands, orders);

  const initialBounds = useMemo(() => getMonthDateBounds(), []);
  const [startDate, setStartDate] = useState(initialBounds.start);
  const [endDate, setEndDate] = useState(initialBounds.end);

  // Ledger filters
  const [searchQuery, setSearchQuery] = useState('');
  const [companyFilter, setCompanyFilter] = useState('all');
  const [parentCatFilter, setParentCatFilter] = useState('all');
  const [subCatFilter, setSubCatFilter] = useState('all');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  // Dialog states
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<ExpenseRecord | null>(null);

  // Settings tab state
  const [settingsNewSubName, setSettingsNewSubName] = useState<Record<string, string>>({});
  const [settingsNewSubType, setSettingsNewSubType] = useState<Record<string, ExpenseType>>({});

  const catById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const brandById = useMemo(() => new Map(brands.map((b) => [b.id, b])), [brands]);
  const parentCategories = useMemo(
    () => categories.filter((c) => c.parent_id === null),
    [categories],
  );

  const pnl = useMemo(
    () =>
      computeFinancialPnL({
        expenses,
        categories,
        orders,
        brands,
        startDate,
        endDate,
      }),
    [expenses, categories, orders, brands, startDate, endDate],
  );

  const insights = useMemo(
    () =>
      generateCostSavingInsights({
        expenses,
        categories,
        orders,
        brands,
        meals,
        packages,
        inventoryItems,
        purchaseHistory,
        actualWithdrawalsPlusWasteCost: actualFoodUsageCost,
        startDate,
        endDate,
      }),
    [
      expenses,
      categories,
      orders,
      brands,
      meals,
      packages,
      inventoryItems,
      purchaseHistory,
      actualFoodUsageCost,
      startDate,
      endDate,
    ],
  );

  const totalSavingsOpportunity = useMemo(
    () => insights.reduce((s, item) => s + item.estimatedMonthlySaving, 0),
    [insights],
  );

  const filteredLedger = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    return expenses.filter((exp) => {
      if (startDate && exp.expense_date < startDate) return false;
      if (endDate && exp.expense_date > endDate) return false;

      if (companyFilter !== 'all') {
        const matchesDirect = exp.brand_id === companyFilter;
        const matchesAlloc = exp.allocations.some((a) => a.company_id === companyFilter);
        if (!matchesDirect && !matchesAlloc) return false;
      }

      if (parentCatFilter !== 'all') {
        const cat = exp.category_id ? catById.get(exp.category_id) : null;
        if (!cat) return false;
        if (cat.id !== parentCatFilter && cat.parent_id !== parentCatFilter) return false;
      }

      if (subCatFilter !== 'all' && exp.category_id !== subCatFilter) {
        return false;
      }

      if (sourceFilter !== 'all' && exp.source_type !== sourceFilter) {
        return false;
      }

      if (statusFilter !== 'all' && exp.payment_status !== statusFilter) {
        return false;
      }

      if (q) {
        const catName = exp.category_id ? catById.get(exp.category_id)?.name ?? '' : '';
        return (
          exp.title.toLowerCase().includes(q) ||
          exp.notes.toLowerCase().includes(q) ||
          catName.toLowerCase().includes(q)
        );
      }

      return true;
    });
  }, [
    expenses,
    startDate,
    endDate,
    companyFilter,
    parentCatFilter,
    subCatFilter,
    sourceFilter,
    statusFilter,
    searchQuery,
    catById,
  ]);

  const exportLedgerExcel = async () => {
    const XLSX = await import('xlsx');
    const rows = filteredLedger.map((exp) => {
      const cat = exp.category_id ? catById.get(exp.category_id) : null;
      const parentCat = cat?.parent_id ? catById.get(cat.parent_id) : cat;
      return {
        'التاريخ': exp.expense_date,
        'البيان': exp.title,
        'التصنيف الرئيسي': parentCat?.name ?? 'غير مصنف',
        'البند الفرعي': cat?.parent_id ? cat.name : '—',
        'النوع المحاسبي': cat?.expense_type === 'capex' ? 'أصول CapEx' : 'تشغيلي OpEx',
        'المصدر': SOURCE_TYPE_LABELS[exp.source_type],
        'المبلغ الأساسي': exp.amount,
        'الضريبة': exp.tax_amount,
        'الإجمالي': exp.amount + exp.tax_amount,
        'طريقة الدفع': PAYMENT_METHOD_LABELS[exp.payment_method],
        'حالة السداد': PAYMENT_STATUS_LABELS[exp.payment_status],
        'توزيع الشركات':
          exp.allocations.length > 0
            ? exp.allocations
                .map((a) => `${brandById.get(a.company_id)?.name ?? 'شركة'}: ${a.allocated_amount} ج.م`)
                .join(' | ')
            : 'مشترك على المطبخ',
      };
    });

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'سجل المصروفات');
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        pnl.brandProfitability.map((r) => ({
          'الشركة': r.brandName,
          'عدد الطلبات': r.orderCount,
          'المبيعات': r.revenue,
          'مصروفات مباشرة': r.directExpenses,
          'نصيب المصروفات المشتركة': r.sharedExpenses,
          'إجمالي المصروفات التشغيلية': r.totalOpex,
          'صافي الربح': r.netProfit,
          'هامش الربح %': `${r.profitMarginPct}%`,
        })),
      ),
      'ربحية الشركات',
    );
    XLSX.writeFile(wb, `finance-report-${getTodayDateValue()}.xlsx`);
  };

  const resetAllFilters = () => {
    const bounds = getMonthDateBounds();
    setStartDate(bounds.start);
    setEndDate(bounds.end);
    setSearchQuery('');
    setCompanyFilter('all');
    setParentCatFilter('all');
    setSubCatFilter('all');
    setSourceFilter('all');
    setStatusFilter('all');
  };

  if (financeLoading || brandsLoading || ordersLoading) {
    return (
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-28 w-full rounded-xl" />
          ))}
        </div>
        <Skeleton className="h-80 w-full rounded-xl" />
      </div>
    );
  }

  return (
    <div className="space-y-5" dir="rtl">
      {/* Header Actions */}
      <AppLayoutHeaderPortal>
        <div className="flex flex-wrap items-center gap-2">
          {storageMode === 'local' && (
            <span className="hidden xl:inline-flex items-center rounded-full bg-[#FEF7E6] border border-[#F5D08A] px-3 py-0.5 text-[11px] font-semibold text-[#9A5B04]">
              مزامنة محلية + قراءة تلقائية
            </span>
          )}
          <Button
            size="sm"
            variant="outline"
            className="gap-1.5 text-xs font-semibold"
            onClick={() => navigate('/expenses/recurring')}
          >
            <CalendarDays className="h-3.5 w-3.5 text-[#6FA524]" />
            <span>الالتزامات المتكررة</span>
          </Button>
          <Button
            size="sm"
            variant="dark"
            className="gap-1.5 text-xs font-semibold"
            onClick={() => void exportLedgerExcel()}
          >
            <Download className="h-3.5 w-3.5 text-[#96D43B]" />
            <span>تصدير التقرير المالي</span>
          </Button>
          <Button
            size="icon"
            variant="outline"
            className="h-9 w-9"
            onClick={() => void refresh()}
          >
            <RefreshCcw className="h-3.5 w-3.5" />
          </Button>
          {!isDemoMode && (
            <Button
              size="sm"
              className="gap-1.5 text-xs font-bold"
              onClick={() => {
                setEditingExpense(null);
                setExpenseModalOpen(true);
              }}
            >
              <Plus className="h-4 w-4" />
              <span>+ تسجيل مصروف جديد</span>
            </Button>
          )}
        </div>
      </AppLayoutHeaderPortal>

      {/* Global Period Selector Strip */}
      <Card className="p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-xs font-bold text-[#141714]">نطاق التحليل المالي:</span>
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] text-[#5C635A]">من</span>
            <Input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="h-10 w-36 text-xs tabular-nums"
            />
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] text-[#5C635A]">إلى</span>
            <Input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="h-10 w-36 text-xs tabular-nums"
            />
          </div>
          <Button
            size="sm"
            variant="ghost"
            className="h-9 text-xs gap-1"
            onClick={resetAllFilters}
          >
            <RotateCcw className="h-3 w-3" />
            <span>الشهر الحالي</span>
          </Button>
        </div>

        <div className="flex items-center gap-2 text-xs">
          {insights.length > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FEF7E6] border border-[#F5D08A] px-3 py-1 font-bold text-[#9A5B04] tabular-nums">
              <Lightbulb className="h-3.5 w-3.5 text-[#D97706]" />
              فرص توفير مكتشفة: {formatEGPCurrency(totalSavingsOpportunity)}
            </span>
          )}
        </div>
      </Card>

      {/* 4 Main Tabs */}
      <Tabs defaultValue="pnl" dir="rtl" className="space-y-5">
        <div className="overflow-x-auto pb-1">
          <TabsList className="inline-flex h-auto min-w-full sm:min-w-0 justify-start gap-1 rounded-xl bg-[#EAECE4] p-1">
            <TabsTrigger
              value="pnl"
              className="rounded-lg text-xs font-semibold gap-1.5"
            >
              <BarChart3 className="h-3.5 w-3.5" />
              لوحة التحليل المالي (P&L)
            </TabsTrigger>
            <TabsTrigger
              value="ledger"
              className="rounded-lg text-xs font-semibold gap-1.5 tabular-nums"
            >
              <Receipt className="h-3.5 w-3.5" />
              سجل المصروفات الموحد ({filteredLedger.length.toLocaleString('en-US')})
            </TabsTrigger>
            <TabsTrigger
              value="insights"
              className="rounded-lg text-xs font-semibold gap-1.5 tabular-nums"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#D97706]" />
              فرص التوفير والتنبيهات ({insights.length.toLocaleString('en-US')})
            </TabsTrigger>
            <TabsTrigger
              value="settings"
              className="rounded-lg text-xs font-semibold gap-1.5"
            >
              <FolderTree className="h-3.5 w-3.5" />
              إدارة التصنيفات وقواعد التوزيع
            </TabsTrigger>
          </TabsList>
        </div>

        {/* =====================================================================
            TAB 1: P&L FINANCIAL DASHBOARD
        ===================================================================== */}
        <TabsContent value="pnl" className="space-y-5">
          {/* 4 Executive KPI Cards */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 items-stretch">
            <Card className="p-5 flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-semibold text-[#5E655C]">إجمالي الإيرادات الفعلية</span>
                <div className="w-9 h-9 rounded-xl bg-[#F3F5EE] flex items-center justify-center text-[#4C5449]">
                  <TrendingUp className="h-4 w-4" />
                </div>
              </div>
              <p className="text-[28px] leading-none font-extrabold text-[#141714] tabular-nums tracking-tight">
                {formatEGPCurrency(pnl.totalRevenue)}
              </p>
              <span className="text-[12px] text-[#7F877C] tabular-nums">
                من {pnl.totalOrdersCount.toLocaleString('en-US')} طلب غير ملغي
              </span>
            </Card>

            <Card className="p-5 flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-semibold text-[#5E655C]">إجمالي المصروفات التشغيلية (OpEx)</span>
                <div className="w-9 h-9 rounded-xl bg-[#F3F5EE] flex items-center justify-center text-[#4C5449]">
                  <TrendingDown className="h-4 w-4" />
                </div>
              </div>
              <p className="text-[28px] leading-none font-extrabold text-[#141714] tabular-nums tracking-tight">
                {formatEGPCurrency(pnl.totalOpex)}
              </p>
              <span className="text-[12px] text-[#7F877C] tabular-nums">
                {pnl.totalCapex > 0
                  ? `+ أصول رأسمالية مستقلة (CapEx): ${formatEGPCurrency(pnl.totalCapex)}`
                  : 'شامل الخامات، الرواتب، المرافق، والإعلانات'}
              </span>
            </Card>

            <Card
              className={cn(
                'p-5 flex flex-col justify-between gap-3',
                pnl.netOperatingProfit >= 0
                  ? 'bg-[#141714] border-[#262C26] text-white'
                  : 'bg-[#FDF0EF] border-[#F5C2BE]',
              )}
            >
              <div className="flex items-center justify-between">
                <span className={cn('text-[13px] font-semibold', pnl.netOperatingProfit >= 0 ? 'text-[#9EA79B]' : 'text-[#B42318]')}>
                  صافي الربح التشغيلي والهامش
                </span>
                <div className={cn('w-9 h-9 rounded-xl flex items-center justify-center', pnl.netOperatingProfit >= 0 ? 'bg-white/[0.06] border border-white/[0.1] text-[#96D43B]' : 'bg-white border border-[#F5C2BE] text-[#B42318]')}>
                  <Wallet className="h-4 w-4" />
                </div>
              </div>
              <p
                className={cn(
                  'text-[28px] leading-none font-extrabold tabular-nums tracking-tight',
                  pnl.netOperatingProfit >= 0 ? 'text-[#96D43B]' : 'text-[#B42318]',
                )}
              >
                {formatEGPCurrency(pnl.netOperatingProfit)}
              </p>
              <div className="flex items-center justify-between text-[11px]">
                <span className={pnl.netOperatingProfit >= 0 ? 'text-[#9EA79B]' : 'text-[#5C635A]'}>هامش الربح الصافي:</span>
                <span
                  className={cn(
                    'rounded-full px-2.5 py-0.5 font-bold tabular-nums',
                    pnl.operatingMarginPct >= 15
                      ? 'bg-white/[0.08] text-[#96D43B]'
                      : pnl.operatingMarginPct >= 0
                        ? 'bg-[#FEF7E6] text-[#9A5B04]'
                        : 'bg-white text-[#B42318] border border-[#F5C2BE]',
                  )}
                >
                  {pnl.operatingMarginPct.toFixed(1)}%
                </span>
              </div>
            </Card>

            <Card className="p-5 flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-semibold text-[#5E655C]">نسبة تكلفة الطعام (Food Cost %)</span>
                <div className="w-9 h-9 rounded-xl bg-[#F3F5EE] flex items-center justify-center text-[#4C5449]">
                  <PieChartIcon className="h-4 w-4" />
                </div>
              </div>
              <p className="mt-3 text-[28px] leading-tight font-extrabold text-[#141714] tabular-nums tracking-tight">
                {pnl.foodCostPct.toFixed(1)}%
              </p>
              <span className="text-[11px] text-[#5C635A] tabular-nums mt-1">
                إجمالي خامات وتغليف وهالك: {formatEGPCurrency(pnl.totalCogs)}
              </span>
            </Card>
          </div>

          {/* Multi-Brand Profitability Matrix Table */}
          <Card className="overflow-hidden">
            <div className="p-5 border-b border-[#E5E7DF] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#F3F5EE] flex items-center justify-center text-[#6FA524]">
                  <Building2 className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-[#141714]">جدول ربحية الشركات والبراندات</h2>
                  <p className="text-[11px] text-[#5C635A]">
                    المبيعات − المصروفات المباشرة (كالإسبونسر) − حصة الشركة من مصروفات المطبخ المشتركة = صافي الربح الفعلي
                  </p>
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] text-right text-xs">
                <thead>
                  <tr className="border-b border-[#E5E7DF] bg-[#F7F8F4] text-[#5C635A] text-[12px] font-bold">
                    <th className="px-4 py-3.5">الشركة / البراند</th>
                    <th className="px-4 py-3.5">الطلبات</th>
                    <th className="px-4 py-3.5">المبيعات</th>
                    <th className="px-4 py-3.5">المصروفات المباشرة</th>
                    <th className="px-4 py-3.5">نصيب المصروفات المشتركة</th>
                    <th className="px-4 py-3.5">صافي الربح</th>
                    <th className="px-4 py-3.5">هامش الربح</th>
                    <th className="px-4 py-3.5">تكلفة استحواذ الطلب (CAC)</th>
                  </tr>
                </thead>
                <tbody>
                  {pnl.brandProfitability.map((row) => (
                    <tr
                      key={row.brandId}
                      className="border-b border-[#EFF1EB] last:border-0 hover:bg-[#F7FBF0] transition-colors"
                    >
                      <td className="px-4 py-3.5 font-bold text-[#141714]">
                        <div className="flex items-center gap-2">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: row.color }}
                          />
                          <span>{row.brandName}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 tabular-nums text-[#5C635A]">
                        {row.orderCount.toLocaleString('en-US')}
                      </td>
                      <td className="px-4 py-3.5 font-bold text-[#141714] tabular-nums">
                        {formatEGPCurrency(row.revenue)}
                      </td>
                      <td className="px-4 py-3.5 text-[#B42318] font-medium tabular-nums">
                        {formatEGPCurrency(row.directExpenses)}
                      </td>
                      <td className="px-4 py-3.5 text-[#9A5B04] font-medium tabular-nums">
                        {formatEGPCurrency(row.sharedExpenses)}
                      </td>
                      <td
                        className={cn(
                          'px-4 py-3.5 font-extrabold tabular-nums',
                          row.netProfit >= 0 ? 'text-[#3B630E]' : 'text-[#B42318]',
                        )}
                      >
                        {formatEGPCurrency(row.netProfit)}
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={cn(
                            'rounded-full px-2.5 py-0.5 text-[11px] font-bold tabular-nums border',
                            row.profitMarginPct >= 15
                              ? 'bg-[#EDF7DC] text-[#3B630E] border-[#CBE59E]'
                              : row.profitMarginPct >= 0
                                ? 'bg-[#FEF7E6] text-[#9A5B04] border-[#F5D08A]'
                                : 'bg-[#FDF0EF] text-[#B42318] border-[#F5C2BE]',
                          )}
                        >
                          {row.profitMarginPct.toFixed(1)}%
                        </span>
                      </td>
                      <td className="px-4 py-3.5 tabular-nums text-[#5C635A]">
                        {row.adSpend > 0 ? formatEGPCurrency(row.cac) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          {/* Charts Row: Expense Category Donut + 6-Month Revenue vs OpEx Composed Chart */}
          <div className="grid gap-4 lg:grid-cols-12 items-stretch">
            <Card className="lg:col-span-5 p-5 sm:p-6 flex flex-col justify-between">
              <div>
                <h3 className="text-sm font-bold text-[#141714]">توزيع المصروفات حسب التصنيف</h3>
                <p className="text-[11px] text-[#5C635A] mt-0.5">
                  هيكل التكاليف التشغيلية للفترة المحددة
                </p>
              </div>

              {pnl.categoryBreakdown.length === 0 ? (
                <div className="py-16 text-center text-xs text-[#8A9287]">
                  لا توجد مصروفات مسجلة في هذه الفترة لعرض الرسم الدائري.
                </div>
              ) : (
                <>
                  <div className="h-56 w-full mt-3" dir="ltr">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={pnl.categoryBreakdown}
                          dataKey="amount"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={52}
                          outerRadius={82}
                          paddingAngle={2}
                        >
                          {pnl.categoryBreakdown.map((entry, idx) => (
                            <Cell
                              key={entry.categoryId}
                              fill={DONUT_COLORS[idx % DONUT_COLORS.length]}
                            />
                          ))}
                        </Pie>
                        <Tooltip
                          contentStyle={RECHARTS_TOOLTIP_STYLE}
                          itemStyle={{ color: '#96D43B', fontWeight: 700 }}
                          labelStyle={{ color: '#FFFFFF', fontWeight: 600 }}
                          formatter={(val: number) => formatEGPCurrency(Number(val))}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>

                  <div className="space-y-1.5 mt-2">
                    {pnl.categoryBreakdown.map((item, idx) => (
                      <div key={item.categoryId} className="flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: DONUT_COLORS[idx % DONUT_COLORS.length] }}
                          />
                          <span className="truncate text-[#5C635A] font-medium">{item.name}</span>
                        </div>
                        <span className="font-bold text-[#141714] tabular-nums shrink-0">
                          {formatEGPCurrency(item.amount)} ({item.sharePct}%)
                        </span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </Card>

            <Card className="lg:col-span-7 p-5 sm:p-6 flex flex-col justify-between">
              <div>
                <h3 className="text-sm font-bold text-[#141714]">
                  مقارنة الإيرادات بالمصروفات وصافي الربح (آخر 6 شهور)
                </h3>
                <p className="text-[11px] text-[#5C635A] mt-0.5">
                  تطور الأداء المالي الشهري للمطبخ السحابي
                </p>
              </div>

              <div className="h-72 w-full mt-4" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={pnl.monthlyTrend6m}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#ECEEE7" />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#5C635A' }} stroke="#E5E7DF" />
                    <YAxis tick={{ fontSize: 11, fill: '#5C635A' }} stroke="#E5E7DF" />
                    <Tooltip
                      contentStyle={RECHARTS_TOOLTIP_STYLE}
                      itemStyle={{ color: '#96D43B', fontWeight: 700 }}
                      labelStyle={{ color: '#A7B0A4', marginBottom: 4 }}
                      formatter={(val: number) => formatEGPCurrency(Number(val))}
                    />
                    <Legend />
                    <Bar dataKey="revenue" name="الإيرادات" fill="#82BD2F" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="opex" name="المصروفات" fill="#141714" radius={[6, 6, 0, 0]} />
                    <Line
                      type="monotone"
                      dataKey="profit"
                      name="صافي الربح"
                      stroke="#6FA524"
                      strokeWidth={2.5}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </Card>
          </div>
        </TabsContent>

        {/* =====================================================================
            TAB 2: UNIFIED EXPENSES LEDGER
        ===================================================================== */}
        <TabsContent value="ledger" className="space-y-4">
          <Card className="p-5 space-y-3.5">
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
              <div className="relative lg:col-span-2">
                <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#8A9287]" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="بحث بالعنوان، الملاحظات، أو اسم البند..."
                  className="pr-10 h-11 text-xs"
                />
              </div>

              {brands.length === 1 && !isDemoMode ? (
                <div className="flex h-11 items-center gap-2 rounded-xl border border-[#E5E7DF] bg-[#FAFAF7] px-3.5 text-xs font-bold text-[#141714]">
                  <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: brands[0].color }} />
                  <span className="truncate">{brands[0].name}</span>
                </div>
              ) : (
                <Select value={companyFilter} onValueChange={setCompanyFilter}>
                  <SelectTrigger className="h-11 text-xs">
                    <SelectValue placeholder="كل الشركات" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">كل الشركات</SelectItem>
                    {brands.map((b) => (
                      <SelectItem key={b.id} value={b.id}>
                        {b.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}

              <Select
                value={parentCatFilter}
                onValueChange={(v) => {
                  setParentCatFilter(v);
                  setSubCatFilter('all');
                }}
              >
                <SelectTrigger className="h-11 text-xs">
                  <SelectValue placeholder="التصنيف الرئيسي" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">كل التصنيفات</SelectItem>
                  {parentCategories.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={sourceFilter} onValueChange={setSourceFilter}>
                <SelectTrigger className="h-11 text-xs">
                  <SelectValue placeholder="مصدر المصروف" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">كل المصادر</SelectItem>
                  <SelectItem value="manual">إدخال يدوي</SelectItem>
                  <SelectItem value="recurring">الالتزامات المتكررة</SelectItem>
                  <SelectItem value="purchase">تلقائي · مشتريات</SelectItem>
                  <SelectItem value="payroll">تلقائي · رواتب وحوافز</SelectItem>
                  <SelectItem value="waste">تلقائي · هالك مخزون</SelectItem>
                </SelectContent>
              </Select>

              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="h-11 text-xs">
                  <SelectValue placeholder="حالة السداد" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">كل حالات السداد</SelectItem>
                  <SelectItem value="paid">مدفوع بالكامل</SelectItem>
                  <SelectItem value="partial">مدفوع جزئياً</SelectItem>
                  <SelectItem value="pending">مستحق / آجل</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {parentCatFilter !== 'all' && (
              <div className="flex flex-wrap items-center gap-1.5 pt-2.5 border-t border-[#EFF1EB]">
                <span className="text-[11px] text-[#5C635A]">البند الفرعي:</span>
                <button
                  type="button"
                  onClick={() => setSubCatFilter('all')}
                  className={cn(
                    'px-3 py-0.5 rounded-full text-[11px] font-bold cursor-pointer',
                    subCatFilter === 'all'
                      ? 'bg-[#82BD2F] text-white'
                      : 'bg-[#FAFAF7] border border-[#DCE0D5] text-[#5C635A] hover:bg-[#F6F7F2]',
                  )}
                >
                  الكل
                </button>
                {categories
                  .filter((c) => c.parent_id === parentCatFilter)
                  .map((sub) => (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => setSubCatFilter(sub.id)}
                      className={cn(
                        'px-3 py-0.5 rounded-full text-[11px] font-bold cursor-pointer',
                        subCatFilter === sub.id
                          ? 'bg-[#82BD2F] text-white'
                          : 'bg-[#FAFAF7] border border-[#DCE0D5] text-[#5C635A] hover:bg-[#F6F7F2]',
                      )}
                    >
                      {sub.name}
                    </button>
                  ))}
              </div>
            )}
          </Card>

          {filteredLedger.length === 0 ? (
            <Card className="border-dashed py-12 text-center text-sm text-[#5C635A]">
              لا توجد قيود مصروفات مطابقة للفلاتر المحددة حالياً.
            </Card>
          ) : (
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[940px] text-right text-xs">
                  <thead>
                    <tr className="border-b border-[#E5E7DF] bg-[#F7F8F4] text-[#5C635A] text-[12px] font-bold">
                      <th className="px-4 py-3.5">التاريخ</th>
                      <th className="px-4 py-3.5">البيان</th>
                      <th className="px-4 py-3.5">التصنيف</th>
                      <th className="px-4 py-3.5">المصدر</th>
                      <th className="px-4 py-3.5">التوزيع على الشركات</th>
                      <th className="px-4 py-3.5">الإجمالي</th>
                      <th className="px-4 py-3.5">الدفع والحالة</th>
                      <th className="px-4 py-3.5 text-left">إجراءات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredLedger.map((exp) => {
                      const cat = exp.category_id ? catById.get(exp.category_id) : null;
                      const isAuto = ['purchase', 'payroll', 'waste'].includes(exp.source_type);

                      return (
                        <tr
                          key={exp.id}
                          className="border-b border-[#EFF1EB] last:border-0 hover:bg-[#F7FBF0] transition-colors"
                        >
                          <td className="px-4 py-3.5 tabular-nums text-[#5C635A] font-medium">
                            {exp.expense_date}
                          </td>
                          <td className="px-4 py-3.5">
                            <p className="font-bold text-[#141714]">{exp.title}</p>
                            {exp.notes && (
                              <p className="text-[11px] text-[#5C635A] line-clamp-1">{exp.notes}</p>
                            )}
                          </td>
                          <td className="px-4 py-3.5">
                            <span className="font-semibold text-[#141714]">
                              {cat?.name ?? 'غير مصنف'}
                            </span>
                            {cat?.expense_type === 'capex' && (
                              <Badge variant="warning" className="mr-1.5 text-[10px]">
                                CapEx
                              </Badge>
                            )}
                          </td>
                          <td className="px-4 py-3.5">
                            <span
                              className={cn(
                                'inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold border',
                                isAuto
                                  ? 'bg-[#EEF4FF] text-[#1D4ED8] border-[#C7DBFE]'
                                  : 'bg-[#FAFAF7] text-[#5C635A] border-[#E5E7DF]',
                              )}
                            >
                              {SOURCE_TYPE_LABELS[exp.source_type]}
                            </span>
                          </td>
                          <td className="px-4 py-3.5">
                            {exp.allocations.length > 0 ? (
                              <div className="flex flex-wrap gap-1">
                                {exp.allocations.map((a) => {
                                  const b = brandById.get(a.company_id);
                                  return (
                                    <span
                                      key={a.id}
                                      className="rounded-full bg-[#FAFAF7] border border-[#E5E7DF] px-2 py-0.5 text-[10px] font-medium text-[#5C635A] tabular-nums"
                                    >
                                      {b?.name ?? 'شركة'}: {a.percentage.toFixed(0)}%
                                    </span>
                                  );
                                })}
                              </div>
                            ) : (
                              <span className="text-[11px] text-[#8A9287]">مشترك تلقائي</span>
                            )}
                          </td>
                          <td className="px-4 py-3.5 font-extrabold text-[#141714] tabular-nums">
                            {formatEGPCurrency(exp.amount + (exp.tax_amount || 0))}
                          </td>
                          <td className="px-4 py-3.5">
                            <div className="flex flex-col gap-0.5">
                              <span
                                className={cn(
                                  'w-fit rounded-full px-2.5 py-0.5 text-[10px] font-bold border',
                                  exp.payment_status === 'paid' && 'bg-[#EDF7DC] text-[#3B630E] border-[#CBE59E]',
                                  exp.payment_status === 'partial' && 'bg-[#FEF7E6] text-[#9A5B04] border-[#F5D08A]',
                                  exp.payment_status === 'pending' && 'bg-[#FDF0EF] text-[#B42318] border-[#F5C2BE]',
                                )}
                              >
                                {PAYMENT_STATUS_LABELS[exp.payment_status]}
                              </span>
                              <span className="text-[10px] text-[#8A9287]">
                                {PAYMENT_METHOD_LABELS[exp.payment_method]}
                              </span>
                            </div>
                          </td>
                          <td className="px-4 py-3.5">
                            <div className="flex items-center justify-end gap-1">
                              {exp.receipt_url && (
                                <Button
                                  size="icon"
                                  variant="outline"
                                  title="عرض الإيصال المرفق"
                                  className="h-8 w-8 rounded-full"
                                  onClick={() => void openReceipt(exp.receipt_url!)}
                                >
                                  <FileText className="h-3.5 w-3.5 text-[#6FA524]" />
                                </Button>
                              )}
                              {!isDemoMode && !exp.id.startsWith('auto-') && (
                                <>
                                  <Button
                                    size="icon"
                                    variant="outline"
                                    className="h-8 w-8 rounded-full"
                                    onClick={() => {
                                      setEditingExpense(exp);
                                      setExpenseModalOpen(true);
                                    }}
                                  >
                                    <Pencil className="h-3 w-3" />
                                  </Button>
                                  <Button
                                    size="icon"
                                    variant="destructive"
                                    className="h-8 w-8 rounded-full"
                                    onClick={() => void deleteExpense(exp.id)}
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </Button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </TabsContent>

        {/* =====================================================================
            TAB 3: COST-SAVING & INTELLIGENCE ENGINE (5 RULES)
        ===================================================================== */}
        <TabsContent value="insights" className="space-y-4">
          <Card className="p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4 bg-[#141714] border-[#303730] text-white">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-[#96D43B]" />
                <h2 className="text-sm font-extrabold text-white">
                  محرك الذكاء واكتشاف فرص التوفير التشغيلية (5 قواعد فحص آلي)
                </h2>
              </div>
              <p className="text-xs text-[#A7B0A4]">
                يفحص تلقائياً: تضخم أسعار الموردين (&gt;5%)، فجوة تكلفة الطعام (&gt;3%)، كفاءة إعلانات السوشيال ميديا، نزيف الطلبات الملغاة، وقفزات العمالة والمرافق (&gt;15%).
              </p>
            </div>
            <div className="rounded-xl bg-white/[0.06] border border-white/[0.1] px-5 py-3 text-center">
              <span className="block text-[11px] font-medium text-[#9EA79B]">
                إجمالي التوفير الشهري المقدر
              </span>
              <span className="text-xl font-extrabold text-[#96D43B] tabular-nums tracking-tight">
                {formatEGPCurrency(totalSavingsOpportunity)}
              </span>
            </div>
          </Card>

          {insights.length === 0 ? (
            <Card className="p-10 text-center space-y-2">
              <CheckCircle2 className="h-8 w-8 text-[#6FA524] mx-auto" />
              <p className="text-sm font-bold text-[#141714]">
                مؤشرات التكلفة ضمن الحدود الصحية المثالية!
              </p>
              <p className="text-xs text-[#5C635A] max-w-lg mx-auto">
                لم يتم رصد تضخم موردين يتجاوز 5% أو انحراف في تكلفة الوصفات أو نزيف إلغاءات خلال الفترة المحددة.
              </p>
            </Card>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 items-stretch">
              {insights.map((item) => (
                <Card
                  key={item.id}
                  className={cn(
                    'p-5 sm:p-6 flex flex-col justify-between space-y-4',
                    item.severity === 'high'
                      ? 'border-[#F5D08A] border-r-[3px] border-r-[#D97706] bg-[#FEF7E6]/60'
                      : 'border-[#C7DBFE] border-r-[3px] border-r-[#1D4ED8]',
                  )}
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <span
                        className={cn(
                          'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold border',
                          item.severity === 'high'
                            ? 'bg-[#FEF7E6] text-[#9A5B04] border-[#F5D08A]'
                            : 'bg-[#EEF4FF] text-[#1D4ED8] border-[#C7DBFE]',
                        )}
                      >
                        <AlertTriangle className="h-3 w-3" />
                        {item.metricBadge}
                      </span>
                      <span className="rounded-full bg-[#EDF7DC] border border-[#CBE59E] px-2.5 py-0.5 text-xs font-bold text-[#3B630E] tabular-nums">
                        توفير متوقع: {formatEGPCurrency(item.estimatedMonthlySaving)}
                      </span>
                    </div>

                    <h3 className="text-sm font-bold text-[#141714] pt-1">{item.title}</h3>
                    <p className="text-xs text-[#5C635A] leading-relaxed">{item.description}</p>
                  </div>

                  <div className="pt-2.5 border-t border-[#EFF1EB] flex justify-end">
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-9 gap-1.5 text-xs font-semibold"
                      onClick={() => navigate(item.actionHref)}
                    >
                      <span>{item.actionLabel}</span>
                      <ArrowLeft className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        {/* =====================================================================
            TAB 4: EXPENSE CATEGORIES & ALLOCATION RULES SETTINGS
        ===================================================================== */}
        <TabsContent value="settings" className="space-y-4">
          <Card className="p-4 sm:p-5">
            <p className="text-xs text-[#5C635A]">
              أدر شجرة التصنيفات الـ 6 وبنودها الفرعية، وحدد قاعدة التوزيع الافتراضية لكل بند دون الحاجة لأي تعديل برمجي مستقبلاً.
            </p>
          </Card>

          <div className="grid gap-4 lg:grid-cols-2 items-start">
            {parentCategories.map((parent) => {
              const subs = categories.filter((c) => c.parent_id === parent.id);
              const draftName = settingsNewSubName[parent.id] ?? '';
              const draftType = settingsNewSubType[parent.id] ?? 'opex';

              return (
                <Card key={parent.id} className="p-5 sm:p-6 space-y-3">
                  <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#EFF1EB]">
                    <div>
                      <h3 className="text-sm font-bold text-[#141714]">{parent.name}</h3>
                      <span className="text-[11px] text-[#5C635A]">
                        القاعدة الافتراضية: {ALLOCATION_TYPE_LABELS[parent.default_allocation_rule]}
                      </span>
                    </div>
                    <Badge variant="outline" className="tabular-nums text-[11px]">
                      {subs.length.toLocaleString('en-US')} بند
                    </Badge>
                  </div>

                  <div className="space-y-2">
                    {subs.map((sub) => (
                      <div
                        key={sub.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5E7DF] bg-[#FAFAF7] px-3.5 py-2.5 text-xs"
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-[#141714]">{sub.name}</span>
                          {sub.expense_type === 'capex' && (
                            <Badge variant="warning" className="text-[10px]">
                              CapEx
                            </Badge>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          <select
                            disabled={isDemoMode}
                            value={sub.default_allocation_rule}
                            onChange={(e) =>
                              void saveSubcategory({
                                id: sub.id,
                                name: sub.name,
                                parent_id: parent.id,
                                expense_type: sub.expense_type,
                                default_allocation_rule: e.target.value as AllocationType,
                              })
                            }
                            className="h-8 rounded-xl border border-[#DCE0D5] bg-white px-2.5 text-[11px]"
                          >
                            {(
                              Object.entries(ALLOCATION_TYPE_LABELS) as [AllocationType, string][]
                            ).map(([val, label]) => (
                              <option key={val} value={val}>
                                {label}
                              </option>
                            ))}
                          </select>
                          {!sub.is_system && !isDemoMode && (
                            <Button
                              size="icon"
                              variant="destructive"
                              className="h-7 w-7 rounded-full"
                              onClick={() => void deleteSubcategory(sub.id)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  {!isDemoMode && (
                    <div className="pt-2.5 border-t border-[#EFF1EB] grid gap-2 sm:grid-cols-[1fr_120px_auto]">
                      <Input
                        value={draftName}
                        onChange={(e) =>
                          setSettingsNewSubName((prev) => ({ ...prev, [parent.id]: e.target.value }))
                        }
                        placeholder="إضافة بند فرعي جديد..."
                        className="h-9 text-xs"
                      />
                      <select
                        value={draftType}
                        onChange={(e) =>
                          setSettingsNewSubType((prev) => ({
                            ...prev,
                            [parent.id]: e.target.value as ExpenseType,
                          }))
                        }
                        className="h-9 rounded-xl border border-[#DCE0D5] bg-white px-2.5 text-xs"
                      >
                        <option value="opex">تشغيلي OpEx</option>
                        <option value="capex">أصول CapEx</option>
                      </select>
                      <Button
                        size="sm"
                        className="h-9 text-xs"
                        onClick={() =>
                          void saveSubcategory({
                            name: draftName,
                            parent_id: parent.id,
                            expense_type: draftType,
                            default_allocation_rule: parent.default_allocation_rule,
                          }).then((created) => {
                            if (created) {
                              setSettingsNewSubName((prev) => ({ ...prev, [parent.id]: '' }));
                            }
                          })
                        }
                      >
                        إضافة
                      </Button>
                    </div>
                  )}
                </Card>
              );
            })}
          </div>
        </TabsContent>
      </Tabs>

      {/* New / Edit Expense Modal */}
      <NewExpenseDialog
        open={expenseModalOpen}
        onOpenChange={setExpenseModalOpen}
        editingExpense={editingExpense}
        categories={categories}
        brands={brands}
        onSaveExpense={saveExpense}
        onUploadReceipt={uploadReceipt}
        onAddSubcategory={saveSubcategory}
      />
    </div>
  );
}
