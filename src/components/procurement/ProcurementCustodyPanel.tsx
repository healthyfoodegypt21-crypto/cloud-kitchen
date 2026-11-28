import { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Loader2,
  Pencil,
  Plus,
  Receipt,
  RotateCcw,
  Trash2,
  UserRound,
  Wallet,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { supabase } from '@/integrations/supabase/client';
import {
  CUSTODY_ENTRY_TYPE_LABELS,
  CUSTODY_PAYMENT_METHOD_LABELS,
  type CustodyEntryRow,
  type CustodyEntryType,
  type CustodyOverviewSummary,
  type CustodyPaymentMethod,
  type CustodyStaffMember,
} from '@/lib/procurementCustodyEngine';
import { formatCairoDateTime, toCairoDateString } from '@/lib/procurementEngine';
import { asSupabaseLooseClient } from '@/lib/supabaseLoose';
import { cn, formatEGPCurrency } from '@/lib/utils';

interface Props {
  brandId: string;
  currentUserId: string;
  currentUserName: string;
  isOwner: boolean;
  staff: CustodyStaffMember[];
  overview: CustodyOverviewSummary;
  onRefresh: () => Promise<void> | void;
  onInspectPurchase?: (requestId: string) => void;
}

export default function ProcurementCustodyPanel({
  brandId,
  currentUserId,
  currentUserName,
  isOwner,
  staff,
  overview,
  onRefresh,
  onInspectPurchase,
}: Props) {
  const [selectedHolderFilter, setSelectedHolderFilter] = useState<string>('all');

  // Record / Edit Custody Dialog State
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<CustodyEntryRow | null>(null);
  const [holderUserId, setHolderUserId] = useState<string>('');
  const [entryType, setEntryType] = useState<CustodyEntryType>('handover');
  const [amount, setAmount] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<CustodyPaymentMethod>('cash');
  const [entryDate, setEntryDate] = useState<string>(() => toCairoDateString(new Date()));
  const [notes, setNotes] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string>('');
  const [togglingInvoiceId, setTogglingInvoiceId] = useState<string>('');

  const defaultOfficerId = useMemo(() => {
    if (!isOwner) return currentUserId;
    const nonOwnerPurchasing = staff.find(
      (s) => s.role.toLowerCase() === 'purchasing' || s.userId !== currentUserId,
    );
    return nonOwnerPurchasing?.userId || staff[0]?.userId || currentUserId;
  }, [currentUserId, isOwner, staff]);

  const openRecordModal = (preset?: {
    holderId?: string;
    type?: CustodyEntryType;
    amount?: number;
    notes?: string;
  }) => {
    setEditingEntry(null);
    setHolderUserId(isOwner ? preset?.holderId || defaultOfficerId : currentUserId);
    setEntryType(preset?.type ?? 'handover');
    setAmount(preset?.amount && preset.amount > 0 ? String(preset.amount) : '');
    setPaymentMethod('cash');
    setEntryDate(toCairoDateString(new Date()));
    setNotes(preset?.notes ?? '');
    setDialogOpen(true);
  };

  const openEditModal = (entry: CustodyEntryRow) => {
    setEditingEntry(entry);
    setHolderUserId(entry.holderUserId);
    setEntryType(entry.entryType);
    setAmount(String(entry.amount));
    setPaymentMethod(entry.paymentMethod);
    setEntryDate(entry.entryDate || toCairoDateString(entry.createdAt));
    setNotes(entry.notes || '');
    setDialogOpen(true);
  };

  const handleSaveEntry = async () => {
    const cleanAmount = Math.round(Number(amount) * 100) / 100;
    if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) {
      toast.error('أدخل قيمة صحيحة أكبر من صفر');
      return;
    }

    const targetHolder = isOwner ? holderUserId || defaultOfficerId : currentUserId;
    if (!targetHolder) {
      toast.error('اختر الموظف المستلم للعهدة');
      return;
    }

    setSaving(true);
    try {
      const client = asSupabaseLooseClient(supabase);
      if (editingEntry) {
        const { error } = await client.rpc('procurement_update_custody_entry', {
          _entry_id: editingEntry.id,
          _entry_type: entryType,
          _amount: cleanAmount,
          _payment_method: paymentMethod,
          _entry_date: entryDate || null,
          _notes: notes.trim(),
        });
        if (error) throw new Error(error.message);
        toast.success('تم تحديث حركة العهدة بنجاح');
      } else {
        const { error } = await client.rpc('procurement_record_custody_entry', {
          _brand_id: brandId,
          _holder_user_id: targetHolder,
          _entry_type: entryType,
          _amount: cleanAmount,
          _payment_method: paymentMethod,
          _entry_date: entryDate || null,
          _notes: notes.trim(),
        });
        if (error) throw new Error(error.message);
        toast.success(
          entryType === 'handover'
            ? 'تم تسجيل استلام العهدة وإضافتها للرصيد فوراً'
            : entryType === 'reimbursement'
              ? 'تم تسجيل تعويض فرق العهدة وتحديث الرصيد'
              : 'تم تسجيل رد متبقي العهدة للخزينة',
        );
      }

      setDialogOpen(false);
      await onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر حفظ حركة العهدة');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteEntry = async (entry: CustodyEntryRow) => {
    if (!isOwner) return;
    setDeletingId(entry.id);
    try {
      const { error } = await asSupabaseLooseClient(supabase).rpc(
        'procurement_delete_custody_entry',
        { _entry_id: entry.id },
      );
      if (error) throw new Error(error.message);
      toast.success('تم حذف حركة العهدة وتحديث الرصيد');
      await onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر حذف حركة العهدة');
    } finally {
      setDeletingId('');
    }
  };

  const handleUnlinkPurchaseFromCustody = async (requestId: string, requestNo: string) => {
    setTogglingInvoiceId(requestId);
    try {
      const { error } = await asSupabaseLooseClient(supabase).rpc(
        'procurement_set_purchase_custody_link',
        {
          _request_id: requestId,
          _deduct: false,
          _holder_user_id: null,
        },
      );
      if (error) throw new Error(error.message);
      toast.success(`تم استبعاد الفاتورة (${requestNo}) من خصم العهدة ورد قيمتها للرصيد`);
      await onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر تحديث ربط الفاتورة بالعهدة');
    } finally {
      setTogglingInvoiceId('');
    }
  };

  const myWallet = useMemo(
    () =>
      overview.wallets.find((w) => w.userId === currentUserId) ?? {
        userId: currentUserId,
        displayName: currentUserName,
        role: 'purchasing',
        hasActiveCustody: false,
        firstCustodyAt: null,
        totalReceived: 0,
        totalReturned: 0,
        netCustodyFunded: 0,
        totalSpentOnPurchases: 0,
        deductedInvoicesCount: 0,
        currentBalance: 0,
        status: 'inactive' as const,
        statement: [],
      },
    [currentUserId, currentUserName, overview.wallets],
  );

  const visibleWallets = useMemo(() => {
    if (!isOwner) return [myWallet];
    const active = overview.wallets.filter((w) => w.hasActiveCustody);
    if (active.length > 0) return overview.wallets;
    return overview.wallets.slice(0, 4);
  }, [isOwner, myWallet, overview.wallets]);

  const visibleStatement = useMemo(() => {
    if (!isOwner) return myWallet.statement;
    if (selectedHolderFilter === 'all') return overview.combinedStatement;
    return overview.combinedStatement.filter((row) => row.holderUserId === selectedHolderFilter);
  }, [isOwner, myWallet.statement, overview.combinedStatement, selectedHolderFilter]);

  return (
    <div className="space-y-5" dir="rtl">
      {/* Top Header Banner */}
      <div className="rounded-2xl bg-[#141714] border border-[#262C26] px-6 py-5 text-white flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] border border-white/[0.1] px-2.5 py-0.5 text-[11px] font-bold text-[#96D43B]">
              <Wallet className="h-3.5 w-3.5" />
              نظام عهدة المشتريات النقدية
            </span>
            <span className="text-[11px] text-[#9EA79B]">
              خصم تلقائي لكل مشتريات ما بعد استلام العهدة
            </span>
          </div>
          <h2 className="text-base sm:text-lg font-extrabold text-white">
            {isOwner
              ? 'إدارة ومتابعة عهد مسؤولي المشتريات'
              : `محفظة عهدتك النقدية — ${currentUserName}`}
          </h2>
          <p className="text-xs text-[#9EA79B] leading-relaxed">
            سجّل مبلغ العهدة المستلمة، وأي فاتورة مشتريات مسددة ستُخصم تلقائياً من الرصيد لحظة بلحظة مع كشف حساب تفصيلي.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!isOwner && myWallet.currentBalance > 0 && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="bg-white/[0.06] border-white/[0.12] text-white hover:bg-white/[0.12] hover:text-white text-xs gap-1.5"
              onClick={() =>
                openRecordModal({
                  holderId: currentUserId,
                  type: 'return_to_treasury',
                  amount: myWallet.currentBalance,
                  notes: 'تصفية ورد المتبقي من العهدة للإدارة',
                })
              }
            >
              <RotateCcw className="h-3.5 w-3.5 text-[#96D43B]" />
              <span>رد متبقي العهدة ({formatEGPCurrency(myWallet.currentBalance)})</span>
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            className="text-xs font-bold gap-1.5"
            onClick={() => openRecordModal()}
          >
            <Plus className="h-4 w-4" />
            <span>{isOwner ? '+ صرف / تسجيل عهدة لموظف' : '+ تسجيل استلام عهدة جديدة'}</span>
          </Button>
        </div>
      </div>

      {/* KPI Summary Row */}
      {isOwner ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 items-stretch">
          <Card className="p-5 flex flex-col justify-between gap-3">
            <span className="text-[13px] font-semibold text-[#5E655C]">صافي العهد المنصرفة</span>
            <p className="text-[28px] leading-none font-extrabold text-[#141714] tabular-nums tracking-tight">
              {formatEGPCurrency(overview.totalFundedAll)}
            </p>
            <span className="text-[12px] text-[#7F877C] tabular-nums">
              عبر {overview.activeWalletsCount} موظف نشط بالعهدة
            </span>
          </Card>

          <Card className="p-5 flex flex-col justify-between gap-3">
            <span className="text-[13px] font-semibold text-[#5E655C]">إجمالي المخصوم للمشتريات</span>
            <p className="text-[28px] leading-none font-extrabold text-[#141714] tabular-nums tracking-tight">
              {formatEGPCurrency(overview.totalSpentAll)}
            </p>
            <span className="text-[12px] text-[#7F877C]">فواتير فعلية مخصومة تلقائياً</span>
          </Card>

          <Card className="p-5 flex flex-col justify-between gap-3">
            <span className="text-[13px] font-semibold text-[#5E655C]">نقدية متبقية بطرف الموظفين</span>
            <p className="text-[28px] leading-none font-extrabold text-[#3F6610] tabular-nums tracking-tight">
              {formatEGPCurrency(overview.totalCashWithStaff)}
            </p>
            <span className="text-[12px] text-[#7F877C]">متاحة للشراء حالياً</span>
          </Card>

          <Card
            className={cn(
              'p-5 flex flex-col justify-between gap-3',
              overview.totalDeficitOwedToStaff > 0 &&
                'bg-[#FFFDF5] border-[#F2D388] border-r-[3px] border-r-[#D97706]',
            )}
          >
            <span
              className={cn(
                'text-[13px] font-semibold',
                overview.totalDeficitOwedToStaff > 0 ? 'text-[#9A5B04]' : 'text-[#5E655C]',
              )}
            >
              فروق عهد مستحقة للموظفين
            </span>
            <p
              className={cn(
                'text-[28px] leading-none font-extrabold tabular-nums tracking-tight',
                overview.totalDeficitOwedToStaff > 0 ? 'text-[#9A5B04]' : 'text-[#141714]',
              )}
            >
              {formatEGPCurrency(overview.totalDeficitOwedToStaff)}
            </p>
            <span className="text-[12px] text-[#7F877C]">
              {overview.totalDeficitOwedToStaff > 0
                ? 'مشتريات تجاوزت العهدة وتنتظر التعويض'
                : 'لا يوجد عجز مستحق لأي موظف'}
            </span>
          </Card>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-3 items-stretch">
          <Card className="p-5 flex flex-col justify-between gap-3">
            <span className="text-[13px] font-semibold text-[#5E655C]">إجمالي العهد المستلمة</span>
            <p className="text-[28px] leading-none font-extrabold text-[#141714] tabular-nums tracking-tight">
              {formatEGPCurrency(myWallet.netCustodyFunded)}
            </p>
            <span className="text-[12px] text-[#7F877C]">صافي ما استلمته من الإدارة</span>
          </Card>

          <Card className="p-5 flex flex-col justify-between gap-3">
            <span className="text-[13px] font-semibold text-[#5E655C]">المخصوم على المشتريات</span>
            <p className="text-[28px] leading-none font-extrabold text-[#141714] tabular-nums tracking-tight">
              {formatEGPCurrency(myWallet.totalSpentOnPurchases)}
            </p>
            <span className="text-[12px] text-[#7F877C] tabular-nums">
              {myWallet.deductedInvoicesCount} فاتورة مخصومة من عهدتك
            </span>
          </Card>

          <Card
            className={cn(
              'p-5 flex flex-col justify-between gap-3',
              myWallet.currentBalance < 0
                ? 'bg-[#FFFDF5] border-[#F2D388] border-r-[3px] border-r-[#D97706]'
                : myWallet.currentBalance > 0
                  ? 'bg-[#EDF7DC]/45 border-[#CBE59E]'
                  : '',
            )}
          >
            <span
              className={cn(
                'text-[13px] font-semibold',
                myWallet.currentBalance < 0 ? 'text-[#9A5B04]' : 'text-[#5E655C]',
              )}
            >
              {myWallet.currentBalance < 0 ? 'فرق مستحق تعويضه لك' : 'الرصيد المتبقي في عهدتك'}
            </span>
            <p
              className={cn(
                'text-[28px] leading-none font-extrabold tabular-nums tracking-tight',
                myWallet.currentBalance < 0
                  ? 'text-[#9A5B04]'
                  : myWallet.currentBalance > 0
                    ? 'text-[#3F6610]'
                    : 'text-[#141714]',
              )}
            >
              {formatEGPCurrency(myWallet.currentBalance)}
            </p>
            <span className="text-[12px] text-[#7F877C]">
              {!myWallet.hasActiveCustody
                ? 'اضغط «+ تسجيل استلام عهدة جديدة» للبدء'
                : myWallet.currentBalance < 0
                  ? 'دفعت هذا المبلغ فوق العهدة المستلمة'
                  : 'المبلغ النقدي المفترض وجوده معك الآن'}
            </span>
          </Card>
        </div>
      )}

      {/* Owner Per-Employee Custody Wallets Grid */}
      {isOwner && visibleWallets.length > 0 && (
        <div className="space-y-2.5">
          <h3 className="text-xs font-bold text-[#7A8277]">محافظ عهد الموظفين (عهدة مستقلة لكل موظف)</h3>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3 items-stretch">
            {visibleWallets.map((wallet) => {
              const isSelected = selectedHolderFilter === wallet.userId;
              return (
                <Card
                  key={wallet.userId}
                  onClick={() =>
                    setSelectedHolderFilter((prev) =>
                      prev === wallet.userId ? 'all' : wallet.userId,
                    )
                  }
                  className={cn(
                    'p-5 flex flex-col justify-between gap-3.5 cursor-pointer transition-colors hover:border-[#82BD2F]/60',
                    isSelected && 'border-[#82BD2F] bg-[#FAFAF7]',
                    wallet.status === 'deficit' &&
                      'border-[#F2D388] border-r-[3px] border-r-[#D97706] bg-[#FFFDF5]',
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="h-9 w-9 rounded-xl bg-[#F3F5EE] text-[#4C5449] flex items-center justify-center shrink-0">
                        <UserRound className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-extrabold text-[#141714] truncate">
                          {wallet.displayName}
                        </p>
                        <p className="text-[11px] text-[#7F877C] tabular-nums">
                          {wallet.hasActiveCustody
                            ? `${wallet.deductedInvoicesCount} فاتورة مخصومة`
                            : 'لم تُفتح له عهدة بعد'}
                        </p>
                      </div>
                    </div>

                    {wallet.status === 'deficit' ? (
                      <Badge variant="warning" className="text-[10px]">
                        عجز مستحق له
                      </Badge>
                    ) : wallet.status === 'surplus' ? (
                      <Badge variant="success" className="text-[10px]">
                        معه رصيد متاح
                      </Badge>
                    ) : wallet.status === 'settled' ? (
                      <Badge variant="outline" className="text-[10px]">
                        مصفّاة (0)
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="text-[10px] text-[#8A9287]">
                        بدون عهدة
                      </Badge>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-2 rounded-xl bg-white border border-[#EFF1EB] p-3 text-center tabular-nums">
                    <div>
                      <span className="block text-[10px] text-[#7F877C]">استلم عهدة</span>
                      <strong className="text-xs font-bold text-[#141714]">
                        {formatEGPCurrency(wallet.netCustodyFunded)}
                      </strong>
                    </div>
                    <div className="border-x border-[#EFF1EB]">
                      <span className="block text-[10px] text-[#7F877C]">اشترى بقيمة</span>
                      <strong className="text-xs font-bold text-[#141714]">
                        {formatEGPCurrency(wallet.totalSpentOnPurchases)}
                      </strong>
                    </div>
                    <div>
                      <span className="block text-[10px] text-[#7F877C]">المتبقي</span>
                      <strong
                        className={cn(
                          'text-xs font-extrabold',
                          wallet.currentBalance < 0
                            ? 'text-[#9A5B04]'
                            : wallet.currentBalance > 0
                              ? 'text-[#3F6610]'
                              : 'text-[#141714]',
                        )}
                      >
                        {formatEGPCurrency(wallet.currentBalance)}
                      </strong>
                    </div>
                  </div>

                  <div
                    className="flex flex-wrap items-center gap-1.5 pt-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Button
                      type="button"
                      size="sm"
                      className="h-8 px-3 text-[11px] font-bold gap-1"
                      onClick={() =>
                        openRecordModal({
                          holderId: wallet.userId,
                          type: 'handover',
                        })
                      }
                    >
                      <Plus className="h-3 w-3" />
                      <span>صرف عهدة</span>
                    </Button>

                    {wallet.currentBalance < -0.009 && (
                      <Button
                        type="button"
                        size="sm"
                        variant="dark"
                        className="h-8 px-3 text-[11px] font-semibold gap-1"
                        onClick={() =>
                          openRecordModal({
                            holderId: wallet.userId,
                            type: 'reimbursement',
                            amount: Math.abs(wallet.currentBalance),
                            notes: `تعويض وتصفية عجز عهدة المشتريات`,
                          })
                        }
                      >
                        <CheckCircle2 className="h-3 w-3 text-[#96D43B]" />
                        <span>سداد العجز ({formatEGPCurrency(Math.abs(wallet.currentBalance))})</span>
                      </Button>
                    )}

                    {wallet.currentBalance > 0.009 && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 px-3 text-[11px] font-semibold gap-1"
                        onClick={() =>
                          openRecordModal({
                            holderId: wallet.userId,
                            type: 'return_to_treasury',
                            amount: wallet.currentBalance,
                            notes: 'استرداد وتصفية متبقي العهدة للخزينة',
                          })
                        }
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span>استرداد المتبقي</span>
                      </Button>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
        </div>
      )}

      {/* Chronological Custody Statement Table */}
      <Card className="overflow-hidden">
        <div className="p-5 border-b border-[#E5E7DF] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-[#F3F5EE] text-[#4C5449] flex items-center justify-center">
              <Receipt className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-[#141714]">
                كشف حساب وحركة العهدة التفصيلي
              </h3>
              <p className="text-[11px] text-[#7F877C]">
                يعرض كل دفعة عهدة مستلمة (+) وكل فاتورة مشتريات مخصومة منها (-) مع الرصيد التراكمي بعد كل حركة
              </p>
            </div>
          </div>

          {isOwner && overview.wallets.some((w) => w.hasActiveCustody) && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedHolderFilter('all')}
                className={cn(
                  'rounded-full border px-3 py-1 text-xs font-bold transition-colors cursor-pointer',
                  selectedHolderFilter === 'all'
                    ? 'border-[#141714] bg-[#141714] text-white'
                    : 'border-[#DCE0D5] bg-[#FAFAF7] text-[#5C635A] hover:bg-[#F6F7F2]',
                )}
              >
                كل الموظفين
              </button>
              {overview.wallets
                .filter((w) => w.hasActiveCustody)
                .map((w) => (
                  <button
                    key={w.userId}
                    type="button"
                    onClick={() => setSelectedHolderFilter(w.userId)}
                    className={cn(
                      'rounded-full border px-3 py-1 text-xs font-bold transition-colors cursor-pointer',
                      selectedHolderFilter === w.userId
                        ? 'border-[#82BD2F] bg-[#82BD2F] text-white'
                        : 'border-[#DCE0D5] bg-[#FAFAF7] text-[#5C635A] hover:bg-[#F6F7F2]',
                    )}
                  >
                    {w.displayName}
                  </button>
                ))}
            </div>
          )}
        </div>

        {visibleStatement.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <p className="text-sm font-bold text-[#141714]">لا توجد حركات عهدة مسجلة حتى الآن</p>
            <p className="text-xs text-[#7F877C] max-w-md mx-auto">
              بمجرد تسجيل أول دفعة عهدة مستلمة، سيبدأ النظام تلقائياً بخصم المشتريات الجديدة منها وإظهار الرصيد المتبقي بعد كل فاتورة.
            </p>
            <Button size="sm" onClick={() => openRecordModal()} className="gap-1.5">
              <Plus className="h-4 w-4" />
              <span>تسجيل أول عهدة الآن</span>
            </Button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-right text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#E5E7DF] bg-[#F7F8F4] text-[12px] font-bold text-[#5C635A]">
                  <th className="px-4 py-3.5">التاريخ والوقت</th>
                  {isOwner && <th className="px-4 py-3.5">صاحب العهدة</th>}
                  <th className="px-4 py-3.5">البيان وتفاصيل الحركة</th>
                  <th className="px-4 py-3.5 text-center">الطريقة</th>
                  <th className="px-4 py-3.5 text-center">الحركة (+ / -)</th>
                  <th className="px-4 py-3.5 text-center">الرصيد بعد الحركة</th>
                  <th className="px-4 py-3.5 text-center">إجراءات</th>
                </tr>
              </thead>
              <tbody>
                {visibleStatement.map((row) => {
                  const isPositive = row.signedAmount > 0;
                  return (
                    <tr
                      key={row.id}
                      className="border-b border-[#EFF1EB] last:border-0 hover:bg-[#F7FBF0] transition-colors"
                    >
                      <td className="px-4 py-3.5 tabular-nums whitespace-nowrap">
                        <div className="font-bold text-[#141714]">{row.effectiveDate}</div>
                        <div className="text-[11px] text-[#7F877C]">
                          {formatCairoDateTime(row.timestamp)}
                        </div>
                      </td>

                      {isOwner && (
                        <td className="px-4 py-3.5 font-bold text-[#141714] whitespace-nowrap">
                          {row.holderName}
                        </td>
                      )}

                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-1.5 font-bold text-[#141714]">
                          {isPositive ? (
                            <ArrowDownLeft className="h-3.5 w-3.5 text-[#3B630E] shrink-0" />
                          ) : (
                            <ArrowUpRight className="h-3.5 w-3.5 text-[#B42318] shrink-0" />
                          )}
                          <span>{row.title}</span>
                        </div>
                        {row.subtitle && (
                          <p className="text-[11px] text-[#5C635A] mt-0.5 line-clamp-1">
                            {row.subtitle}
                          </p>
                        )}
                      </td>

                      <td className="px-4 py-3.5 text-center whitespace-nowrap">
                        <span className="rounded-full bg-[#FAFAF7] border border-[#E5E7DF] px-2.5 py-0.5 text-[11px] font-semibold text-[#5E655C]">
                          {row.paymentMethodLabel}
                        </span>
                      </td>

                      <td className="px-4 py-3.5 text-center tabular-nums whitespace-nowrap">
                        <span
                          className={cn(
                            'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-extrabold',
                            isPositive
                              ? 'bg-[#EDF7DC] text-[#3B630E] border border-[#CBE59E]'
                              : 'bg-[#FDF0EF] text-[#B42318] border border-[#F5C2BE]',
                          )}
                        >
                          {isPositive ? '+' : '-'}
                          {formatEGPCurrency(row.absoluteAmount)}
                        </span>
                      </td>

                      <td className="px-4 py-3.5 text-center tabular-nums whitespace-nowrap">
                        <span
                          className={cn(
                            'font-extrabold text-xs',
                            row.runningBalanceAfter < 0
                              ? 'text-[#9A5B04]'
                              : row.runningBalanceAfter > 0
                                ? 'text-[#141714]'
                                : 'text-[#7F877C]',
                          )}
                        >
                          {formatEGPCurrency(row.runningBalanceAfter)}
                        </span>
                      </td>

                      <td className="px-4 py-3.5 text-center whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1">
                          {row.kind === 'custody_entry' && row.entryRef && isOwner && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditModal(row.entryRef!)}
                                title="تعديل حركة العهدة"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#DCE0D5] bg-white hover:border-[#82BD2F] text-[#141714] transition-colors cursor-pointer"
                              >
                                <Pencil className="h-3.5 w-3.5 text-[#5C8D1A]" />
                              </button>
                              <button
                                type="button"
                                disabled={deletingId === row.entryRef.id}
                                onClick={() => void handleDeleteEntry(row.entryRef!)}
                                title="حذف حركة العهدة"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#F5C2BE] bg-[#FDF0EF] hover:bg-[#B42318] text-[#B42318] hover:text-white transition-colors cursor-pointer disabled:opacity-50"
                              >
                                {deletingId === row.entryRef.id ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Trash2 className="h-3.5 w-3.5" />
                                )}
                              </button>
                            </>
                          )}

                          {row.kind === 'purchase_deduction' && row.purchaseRequestId && (
                            <>
                              {onInspectPurchase && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  className="h-7 px-2.5 text-[11px]"
                                  onClick={() => onInspectPurchase(row.purchaseRequestId!)}
                                >
                                  عرض الفاتورة
                                </Button>
                              )}
                              {isOwner && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={togglingInvoiceId === row.purchaseRequestId}
                                  className="h-7 px-2.5 text-[11px]"
                                  title="استبعاد هذه الفاتورة من العهدة (إذا سُددت من خزينة الإدارة مباشرة)"
                                  onClick={() =>
                                    void handleUnlinkPurchaseFromCustody(
                                      row.purchaseRequestId!,
                                      row.purchaseRequestNo || '',
                                    )
                                  }
                                >
                                  إعفاء من العهدة
                                </Button>
                              )}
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
        )}
      </Card>

      {/* Record / Edit Custody Modal */}
      <Dialog open={dialogOpen} onOpenChange={(open) => !open && !saving && setDialogOpen(false)}>
        <DialogContent className="sm:max-w-md" dir="rtl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-extrabold text-[#141714]">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#EDF7DC] text-[#3F6610] border border-[#CBE59E]">
                <Wallet className="h-4 w-4" />
              </span>
              <span>
                {editingEntry
                  ? 'تعديل حركة العهدة'
                  : isOwner
                    ? 'صرف / تسجيل حركة عهدة مشتريات'
                    : 'تسجيل استلام عهدة مشتريات'}
              </span>
            </DialogTitle>
            <DialogDescription className="text-xs text-[#5C635A] leading-relaxed">
              {isOwner
                ? 'حدد مسؤول المشتريات، نوع الحركة، والمبلغ لتحديث رصيد عهدته فوراً.'
                : 'اكتب قيمة العهدة التي استلمتها، وستُخصم مشترياتك القادمة منها تلقائياً.'}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3.5 py-1">
            {isOwner && !editingEntry ? (
              <div className="space-y-1.5">
                <Label className="text-xs font-bold">الموظف (صاحب العهدة) *</Label>
                <Select value={holderUserId} onValueChange={setHolderUserId}>
                  <SelectTrigger className="h-11 text-xs font-semibold">
                    <SelectValue placeholder="اختر مسؤول المشتريات" />
                  </SelectTrigger>
                  <SelectContent>
                    {staff.map((s) => (
                      <SelectItem key={s.userId} value={s.userId}>
                        {s.displayName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : (
              <div className="rounded-xl border border-[#E5E7DF] bg-[#FAFAF7] px-3.5 py-2.5 flex items-center justify-between text-xs">
                <span className="text-[#5E655C]">حساب العهدة:</span>
                <strong className="font-extrabold text-[#141714]">
                  {editingEntry ? editingEntry.holderName : currentUserName}
                </strong>
              </div>
            )}

            <div className="space-y-1.5">
              <Label className="text-xs font-bold">نوع العملية *</Label>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'handover', label: 'استلام عهدة (+)' },
                    { id: 'reimbursement', label: 'تعويض عجز (+)' },
                    { id: 'return_to_treasury', label: 'رد فائض (-)' },
                  ] as Array<{ id: CustodyEntryType; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setEntryType(opt.id)}
                    className={cn(
                      'rounded-xl border px-2.5 py-2 text-[11px] font-bold transition-colors cursor-pointer',
                      entryType === opt.id
                        ? 'border-[#141714] bg-[#141714] text-white'
                        : 'border-[#DCE0D5] bg-[#FAFAF7] text-[#5C635A] hover:bg-[#F6F7F2]',
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-[#7F877C]">
                {CUSTODY_ENTRY_TYPE_LABELS[entryType]}
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="custody-amount-input" className="text-xs font-bold">
                  المبلغ (ج.م) *
                </Label>
                <Input
                  id="custody-amount-input"
                  type="number"
                  step="0.01"
                  min="0.01"
                  placeholder="مثال: 5000"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="h-11 text-sm font-extrabold tabular-nums"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-bold">طريقة الاستلام</Label>
                <Select
                  value={paymentMethod}
                  onValueChange={(v) => setPaymentMethod(v as CustodyPaymentMethod)}
                >
                  <SelectTrigger className="h-11 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="cash">نقدي (كاش)</SelectItem>
                    <SelectItem value="wallet">محفظة إلكترونية / إنستاباي</SelectItem>
                    <SelectItem value="bank_transfer">تحويل بنكي</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="custody-date-input" className="text-xs font-bold">
                  التاريخ
                </Label>
                <Input
                  id="custody-date-input"
                  type="date"
                  value={entryDate}
                  onChange={(e) => setEntryDate(e.target.value)}
                  className="h-10 text-xs tabular-nums"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="custody-notes-input" className="text-xs font-bold">
                  ملاحظات (اختياري)
                </Label>
                <Input
                  id="custody-notes-input"
                  placeholder="مثال: عهدة مشتريات الأسبوع..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="h-10 text-xs"
                />
              </div>
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDialogOpen(false)}
              disabled={saving}
            >
              إلغاء
            </Button>
            <Button type="button" onClick={() => void handleSaveEntry()} disabled={saving} className="gap-1.5">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
              <span>{editingEntry ? 'حفظ التعديل' : 'حفظ وتحديث العهدة'}</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
