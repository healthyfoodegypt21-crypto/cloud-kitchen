import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Loader2, Pencil, ShieldCheck, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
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
import { formatCleanUnitLabel } from '@/lib/procurementEngine';
import { asSupabaseLooseClient } from '@/lib/supabaseLoose';
import { cn, formatEGPCurrency } from '@/lib/utils';

export type EditablePurchaseLine = {
  id: string;
  itemId: string;
  itemName: string;
  itemCode: string;
  unit: string;
  quantity: string;
  unitCost: string;
  receivedQuantity: number;
};

export type EditablePurchaseRequest = {
  id: string;
  requestNo: string;
  supplierName: string;
  invoiceNumber: string;
  status: string;
  subtotalAmount: number;
  taxAmount: number;
  discountAmount: number;
  totalAmount: number;
  paidAmount: number;
  paymentMethod: string;
  lines: EditablePurchaseLine[];
};

type LineDraft = {
  lineId: string;
  itemId: string;
  itemName: string;
  itemCode: string;
  unitLabel: string;
  oldQuantity: number;
  oldUnitCost: number;
  quantity: string;
  unitCost: string;
  receivedQuantity: number;
};

const QUICK_REASONS = [
  'تصحيح خطأ إدخال الكمية',
  'تصحيح سعر الوحدة',
  'حذف بند مسجل بالخطأ',
  'مراجعة ومطابقة الفاتورة الفعلية',
];

function parseNonNegative(value: string): number {
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? num : 0;
}

interface Props {
  target: EditablePurchaseRequest | null;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}

export default function OwnerPurchaseEditDialog({ target, onClose, onSaved }: Props) {
  const [lineDrafts, setLineDrafts] = useState<LineDraft[]>([]);
  const [supplierName, setSupplierName] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [taxAmount, setTaxAmount] = useState('0');
  const [discountAmount, setDiscountAmount] = useState('0');
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'bank_transfer' | 'credit'>('cash');
  const [paidAmount, setPaidAmount] = useState('0');
  const [syncPaidToTotal, setSyncPaidToTotal] = useState(true);
  const [reason, setReason] = useState('تصحيح خطأ إدخال الكمية');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!target) return;
    setLineDrafts(
      target.lines.map((line) => {
        const oldQty = parseNonNegative(line.quantity);
        const oldCost = parseNonNegative(line.unitCost);
        return {
          lineId: line.id,
          itemId: line.itemId,
          itemName: line.itemName,
          itemCode: line.itemCode,
          unitLabel: formatCleanUnitLabel(line.unit).unitShort,
          oldQuantity: oldQty,
          oldUnitCost: oldCost,
          quantity: String(oldQty),
          unitCost: String(oldCost),
          receivedQuantity: line.receivedQuantity,
        };
      }),
    );
    setSupplierName(target.supplierName || '');
    setInvoiceNumber(target.invoiceNumber || '');
    setTaxAmount(String(target.taxAmount || 0));
    setDiscountAmount(String(target.discountAmount || 0));
    const method =
      target.paymentMethod === 'bank_transfer' || target.paymentMethod === 'credit'
        ? target.paymentMethod
        : 'cash';
    setPaymentMethod(method);
    const wasFullyPaid =
      target.totalAmount > 0 && target.paidAmount >= target.totalAmount - 0.01;
    setSyncPaidToTotal(wasFullyPaid && method !== 'credit');
    setPaidAmount(String(target.paidAmount || 0));
    setReason('تصحيح خطأ إدخال الكمية');
  }, [target]);

  const newSubtotal = useMemo(
    () =>
      Math.round(
        lineDrafts.reduce(
          (sum, row) => sum + parseNonNegative(row.quantity) * parseNonNegative(row.unitCost),
          0,
        ) * 100,
      ) / 100,
    [lineDrafts],
  );

  const taxNum = parseNonNegative(taxAmount);
  const discountNum = parseNonNegative(discountAmount);
  const newTotal = Math.max(0, Math.round((newSubtotal + taxNum - discountNum) * 100) / 100);
  const oldTotal = useMemo(() => {
    if (!target) return 0;
    if (target.totalAmount > 0) return target.totalAmount;
    const rawSub = target.lines.reduce(
      (s, l) => s + parseNonNegative(l.quantity) * parseNonNegative(l.unitCost),
      0,
    );
    return Math.round(rawSub * 100) / 100;
  }, [target]);

  const effectivePaid = syncPaidToTotal
    ? newTotal
    : Math.min(newTotal, parseNonNegative(paidAmount));
  const totalDiff = Math.round((newTotal - oldTotal) * 100) / 100;

  const updateLine = (lineId: string, field: 'quantity' | 'unitCost', value: string) => {
    setLineDrafts((current) =>
      current.map((row) => (row.lineId === lineId ? { ...row, [field]: value } : row)),
    );
  };

  const removeLine = (lineId: string) => {
    if (lineDrafts.length <= 1) {
      toast.error('يجب الإبقاء على صنف واحد على الأقل، أو استخدم خيار إلغاء الفاتورة بالكامل.');
      return;
    }
    setLineDrafts((current) => current.filter((row) => row.lineId !== lineId));
  };

  const handleSubmit = async () => {
    if (!target) return;
    if (!reason.trim()) {
      toast.error('يرجى كتابة سبب التعديل لتوثيقه في سجل المراجعة');
      return;
    }

    for (const row of lineDrafts) {
      const q = Number(row.quantity);
      const c = Number(row.unitCost);
      if (!Number.isFinite(q) || q <= 0) {
        toast.error(`أدخل كمية صحيحة أكبر من صفر للصنف "${row.itemName}"`);
        return;
      }
      if (!Number.isFinite(c) || c < 0) {
        toast.error(`أدخل سعر وحدة صحيح للصنف "${row.itemName}"`);
        return;
      }
    }

    setSaving(true);
    try {
      const client = asSupabaseLooseClient(supabase);
      const payloadLines = lineDrafts.map((row) => ({
        line_id: row.lineId,
        item_id: row.itemId,
        quantity: Math.round(Number(row.quantity) * 1000) / 1000,
        unit_cost: Math.round(Number(row.unitCost) * 100) / 100,
      }));

      const { error } = await client.rpc('inventory_owner_correct_purchase', {
        _request_id: target.id,
        _lines: payloadLines,
        _reason: reason.trim(),
        _tax_amount: taxNum,
        _discount_amount: discountNum,
        _paid_amount: effectivePaid,
        _payment_method: paymentMethod,
        _supplier_name: supplierName.trim(),
        _invoice_number: invoiceNumber.trim(),
      });

      if (error) {
        throw new Error(error.message || 'تعذر حفظ تصحيح الفاتورة');
      }

      toast.success('تم تصحيح فاتورة المشتريات وتحديث رصيد المخزون والمصروفات تلقائياً');
      onClose();
      await onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر حفظ التعديلات');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={Boolean(target)} onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="max-w-3xl max-h-[92dvh] overflow-y-auto" dir="rtl">
        <DialogHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <DialogTitle className="flex items-center gap-2 text-base font-extrabold text-[#141714]">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#EDF7DC] text-[#3F6610] border border-[#CBE59E]">
                <Pencil className="h-4 w-4" />
              </span>
              <span>تعديل وتصحيح فاتورة مشتريات ({target?.requestNo})</span>
            </DialogTitle>
            <Badge variant="outline" className="gap-1 text-[11px] bg-[#FAFAF7]">
              <ShieldCheck className="h-3.5 w-3.5 text-[#5C8D1A]" />
              صلاحية مدير النظام
            </Badge>
          </div>
          <DialogDescription className="text-xs leading-relaxed text-[#5C635A]">
            عدّل الكمية أو سعر الوحدة أو احذف بنداً مسجلاً بالخطأ. يقوم النظام تلقائياً بتسوية رصيد المخزون المتاح، متوسط التكلفة، المصروفات، وكشف حساب المورد في خطوة واحدة.
          </DialogDescription>
        </DialogHeader>

        {/* Editable Lines Table */}
        <div className="space-y-2">
          <Label className="text-xs font-bold text-[#141714]">بنود الفاتورة (الكميات والأسعار)</Label>
          <div className="overflow-x-auto rounded-2xl border border-[#E5E7DF] bg-white">
            <table className="w-full min-w-[580px] text-right text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#E5E7DF] bg-[#F7F8F4] text-[12px] font-bold text-[#5C635A]">
                  <th className="px-3.5 py-2.5">الصنف</th>
                  <th className="px-3.5 py-2.5 w-40">الكمية الصحيحة</th>
                  <th className="px-3.5 py-2.5 w-36">سعر الوحدة (ج.م)</th>
                  <th className="px-3.5 py-2.5 text-center w-36">إجمالي البند</th>
                  <th className="px-3 py-2.5 text-center w-12"></th>
                </tr>
              </thead>
              <tbody>
                {lineDrafts.map((row) => {
                  const qtyNum = parseNonNegative(row.quantity);
                  const costNum = parseNonNegative(row.unitCost);
                  const lineTotal = Math.round(qtyNum * costNum * 100) / 100;
                  const oldLineTotal = Math.round(row.oldQuantity * row.oldUnitCost * 100) / 100;
                  const changed =
                    Math.abs(qtyNum - row.oldQuantity) > 0.0001 ||
                    Math.abs(costNum - row.oldUnitCost) > 0.001;

                  return (
                    <tr
                      key={row.lineId}
                      className={cn(
                        'border-b border-[#EFF1EB] last:border-0 transition-colors',
                        changed ? 'bg-[#EDF7DC]/35' : 'hover:bg-[#FAFAF7]',
                      )}
                    >
                      <td className="px-3.5 py-2.5">
                        <div className="font-bold text-[#141714]">{row.itemName}</div>
                        <div className="text-[11px] text-[#7F877C] tabular-nums mt-0.5">
                          السابق: {row.oldQuantity.toLocaleString('en-US')} {row.unitLabel} ×{' '}
                          {formatEGPCurrency(row.oldUnitCost)}
                        </div>
                      </td>

                      <td className="px-3.5 py-2.5">
                        <div className="flex items-center gap-1.5">
                          <Input
                            type="number"
                            step="0.001"
                            min="0.001"
                            aria-label={`الكمية الصحيحة للصنف ${row.itemName}`}
                            value={row.quantity}
                            onChange={(e) => updateLine(row.lineId, 'quantity', e.target.value)}
                            className="h-9 text-xs font-bold tabular-nums"
                          />
                          <span className="text-[11px] font-semibold text-[#5E655C] shrink-0">
                            {row.unitLabel}
                          </span>
                        </div>
                      </td>

                      <td className="px-3.5 py-2.5">
                        <Input
                          type="number"
                          step="0.01"
                          min="0"
                          aria-label={`سعر الوحدة الصحيح للصنف ${row.itemName}`}
                          value={row.unitCost}
                          onChange={(e) => updateLine(row.lineId, 'unitCost', e.target.value)}
                          className="h-9 text-xs font-bold tabular-nums"
                        />
                      </td>

                      <td className="px-3.5 py-2.5 text-center tabular-nums">
                        <div className="font-extrabold text-[#141714]">
                          {formatEGPCurrency(lineTotal)}
                        </div>
                        {changed && (
                          <div className="text-[10px] text-[#5C8D1A] font-semibold line-through opacity-80">
                            {formatEGPCurrency(oldLineTotal)}
                          </div>
                        )}
                      </td>

                      <td className="px-3 py-2.5 text-center">
                        {lineDrafts.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeLine(row.lineId)}
                            title="حذف هذا البند من الفاتورة"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#B42318] hover:bg-[#FDF0EF] transition-colors cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Invoice Financials & Payment Details */}
        <div className="grid gap-3 sm:grid-cols-4 rounded-2xl border border-[#E5E7DF] bg-[#FAFAF7] p-4">
          <div className="space-y-1">
            <Label className="text-[11px] font-semibold text-[#5E655C]">اسم المورد</Label>
            <Input
              value={supplierName}
              onChange={(e) => setSupplierName(e.target.value)}
              placeholder="اختياري"
              className="h-9 text-xs bg-white"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-[11px] font-semibold text-[#5E655C]">الخصم (ج.م)</Label>
            <Input
              type="number"
              min="0"
              step="0.01"
              value={discountAmount}
              onChange={(e) => setDiscountAmount(e.target.value)}
              className="h-9 text-xs bg-white tabular-nums"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-[11px] font-semibold text-[#5E655C]">الضريبة (ج.م)</Label>
            <Input
              type="number"
              min="0"
              step="0.01"
              value={taxAmount}
              onChange={(e) => setTaxAmount(e.target.value)}
              className="h-9 text-xs bg-white tabular-nums"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-[11px] font-semibold text-[#5E655C]">طريقة الدفع</Label>
            <Select
              value={paymentMethod}
              onValueChange={(v) => {
                const m = v as 'cash' | 'bank_transfer' | 'credit';
                setPaymentMethod(m);
                if (m === 'credit') {
                  setSyncPaidToTotal(false);
                  setPaidAmount('0');
                }
              }}
            >
              <SelectTrigger className="h-9 text-xs bg-white">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="cash">نقدي (كاش)</SelectItem>
                <SelectItem value="bank_transfer">تحويل بنكي / محفظة</SelectItem>
                <SelectItem value="credit">آجل (على الحساب)</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="sm:col-span-4 flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E5E7DF]">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#141714] cursor-pointer">
              <input
                type="checkbox"
                checked={syncPaidToTotal}
                onChange={(e) => {
                  setSyncPaidToTotal(e.target.checked);
                  if (e.target.checked) setPaidAmount(String(newTotal));
                }}
                className="h-4 w-4 accent-[#82BD2F] rounded"
              />
              <span>مسددة بالكامل بنفس القيمة الصحيحة الجديدة ({formatEGPCurrency(newTotal)})</span>
            </label>

            {!syncPaidToTotal && (
              <div className="flex items-center gap-2">
                <Label className="text-xs font-semibold text-[#5E655C] shrink-0">المبلغ المدفوع فعلياً:</Label>
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  value={paidAmount}
                  onChange={(e) => setPaidAmount(e.target.value)}
                  className="h-9 w-36 text-xs bg-white tabular-nums"
                />
              </div>
            )}
          </div>
        </div>

        {/* Audit Reason */}
        <div className="space-y-2">
          <Label className="text-xs font-bold text-[#141714]">سبب التصحيح (يوثّق في سجل المراجعة) *</Label>
          <div className="flex flex-wrap gap-1.5">
            {QUICK_REASONS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setReason(preset)}
                className={cn(
                  'rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors cursor-pointer',
                  reason === preset
                    ? 'border-[#141714] bg-[#141714] text-white'
                    : 'border-[#DCE0D5] bg-[#FAFAF7] text-[#5C635A] hover:bg-[#F6F7F2] hover:border-[#82BD2F]',
                )}
              >
                {preset}
              </button>
            ))}
          </div>
          <Input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="اكتب سبب التعديل..."
            className="h-10 text-xs"
          />
        </div>

        {/* Before / After Live Comparison Banner */}
        <div className="rounded-2xl bg-[#141714] border border-[#262C26] px-5 py-3.5 text-white flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-5 text-xs tabular-nums">
            <div>
              <span className="block text-[11px] text-[#9EA79B]">الإجمالي قبل التعديل</span>
              <strong className="text-sm font-bold text-white">{formatEGPCurrency(oldTotal)}</strong>
            </div>
            <span className="text-[#9EA79B]">←</span>
            <div>
              <span className="block text-[11px] text-[#9EA79B]">الإجمالي الصحيح الجديد</span>
              <strong className="text-base font-extrabold text-[#96D43B]">
                {formatEGPCurrency(newTotal)}
              </strong>
            </div>
          </div>

          {Math.abs(totalDiff) > 0.009 && (
            <span
              className={cn(
                'rounded-full px-3 py-1 text-xs font-bold tabular-nums',
                totalDiff < 0
                  ? 'bg-white/[0.08] text-[#96D43B]'
                  : 'bg-[#FEF7E6]/15 text-[#F5D08A]',
              )}
            >
              الفرق: {totalDiff > 0 ? '+' : ''}
              {formatEGPCurrency(totalDiff)}
            </span>
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
            إلغاء
          </Button>
          <Button
            type="button"
            onClick={() => void handleSubmit()}
            disabled={saving || lineDrafts.length === 0 || !reason.trim()}
            className="gap-1.5"
          >
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <CheckCircle2 className="h-4 w-4" />
            )}
            <span>حفظ التصحيح وتحديث المخزون</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
