import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  PackagePlus,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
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
import { Textarea } from '@/components/ui/textarea';
import ProcurementPriceAlert from '@/components/ProcurementPriceAlert';
import { formatCleanUnitLabel } from '@/lib/procurementEngine';
import {
  autoConversionFactorBetweenUnits,
  convertInvoiceLineToPurchaseUnit,
  getCompatibleUnitsForItem,
  getUnitLabel,
  isContainerUnit,
  normalizePurchaseUnit,
  type PackMetricUnit,
} from '@/lib/procurementUnits';
import { inferSmartItemCategory } from '@/lib/smartCategoryClassifier';
import {
  cleanExtractedItemName,
  matchCatalogItem,
  matchesSmartItemQuery,
} from '@/lib/smartPurchaseImport';
import { INVENTORY_CATEGORY_LABELS, INVENTORY_UNIT_LABELS, type InventoryUnit } from '@/types/inventory';
import { cn, formatEGPCurrency } from '@/lib/utils';

export interface DirectPurchaseCatalogItem {
  id: string;
  name: string;
  code: string;
  purchaseUnit: string;
  usageUnit: string;
  conversionFactor: number;
  packSizeValue?: number | null;
  packSizeUnit?: string | null;
  lastPrice: number;
  averageCost: number;
}

export interface DirectPurchaseLinePayload {
  itemId: string;
  newItemName?: string;
  newItemCategory?: string;
  newItemUnit?: InventoryUnit;
  newItemUsageUnit?: InventoryUnit;
  newItemConversionFactor?: number;
  newItemPackSizeValue?: number | null;
  newItemPackSizeUnit?: PackMetricUnit | null;
  quantity: number;
  unitCost: number;
  batchNo: string;
  expiryDate: string;
}

export interface DirectMultiPurchaseSubmission {
  supplierId: string;
  supplierName: string;
  purchaserName: string;
  invoiceNumber: string;
  invoiceDate: string;
  dueDate: string;
  taxAmount: number;
  discountAmount: number;
  paidAmount: number;
  paymentMethod: 'cash' | 'bank_transfer' | 'credit';
  notes: string;
  invoiceFile: File | null;
  autoReceive?: boolean;
  deductFromCustody?: boolean;
  lines: DirectPurchaseLinePayload[];
}

interface LineDraft {
  rowId: string;
  mode: 'existing' | 'new';
  searchQuery: string;
  itemId: string;
  selectedUnit: InventoryUnit;
  newItemName: string;
  newItemCategory: string;
  categoryManuallySet?: boolean;
  newItemUnit: InventoryUnit;
  newItemUsageUnit: InventoryUnit;
  newItemConversionFactor: string;
  newItemPackSizeValue: string;
  newItemPackSizeUnit: PackMetricUnit;
  quantity: string;
  unitCost: string;
  batchNo: string;
  expiryDate: string;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: DirectPurchaseCatalogItem[];
  suppliers: Array<{ id: string; name: string }>;
  categories?: Array<{ code: string; name: string }>;
  authenticatedAccountName: string;
  activeCustodySummary?: {
    hasActiveCustody: boolean;
    currentBalance: number;
    holderName: string;
  } | null;
  onSubmit: (submission: DirectMultiPurchaseSubmission) => Promise<boolean>;
}

const makeRow = (): LineDraft => ({
  rowId: `row-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  mode: 'existing',
  searchQuery: '',
  itemId: '',
  selectedUnit: 'kg',
  newItemName: '',
  newItemCategory: 'other',
  newItemUnit: 'kg',
  newItemUsageUnit: 'kg',
  newItemConversionFactor: '1',
  newItemPackSizeValue: '',
  newItemPackSizeUnit: 'g',
  quantity: '1',
  unitCost: '',
  batchNo: '',
  expiryDate: '',
});

const todayIso = () => new Date().toISOString().slice(0, 10);

export default function DirectMultiPurchaseDialog({
  open,
  onOpenChange,
  items,
  suppliers,
  categories = [],
  authenticatedAccountName,
  activeCustodySummary = null,
  onSubmit,
}: Props) {
  const [supplierId, setSupplierId] = useState('');
  const [customSupplierName, setCustomSupplierName] = useState('');
  const [purchaserName, setPurchaserName] = useState(authenticatedAccountName);
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(todayIso);
  const [dueDate, setDueDate] = useState('');
  const [taxAmount, setTaxAmount] = useState('0');
  const [discountAmount, setDiscountAmount] = useState('0');
  const [paymentMode, setPaymentMode] = useState<'cash' | 'bank_transfer' | 'credit' | 'partial'>('cash');
  const [partialPaidAmount, setPartialPaidAmount] = useState('0');
  const [notes, setNotes] = useState('');
  const [invoiceFile, setInvoiceFile] = useState<File | null>(null);
  const [autoReceive, setAutoReceive] = useState(true);
  const [deductFromCustody, setDeductFromCustody] = useState(true);
  const [lines, setLines] = useState<LineDraft[]>(() => [makeRow()]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setPurchaserName(authenticatedAccountName);
      setDeductFromCustody(Boolean(activeCustodySummary?.hasActiveCustody));
    }
  }, [activeCustodySummary?.hasActiveCustody, authenticatedAccountName, open]);

  const itemMap = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);

  const subtotal = useMemo(
    () =>
      lines.reduce((sum, row) => {
        const q = Number(row.quantity);
        const p = Number(row.unitCost);
        if (!Number.isFinite(q) || q <= 0 || !Number.isFinite(p) || p < 0) return sum;
        return sum + q * p;
      }, 0),
    [lines],
  );

  const taxNum = Math.max(0, Number(taxAmount) || 0);
  const discountNum = Math.max(0, Number(discountAmount) || 0);
  const grandTotal = Math.max(0, Math.round((subtotal + taxNum - discountNum) * 100) / 100);

  const effectivePaidAmount = useMemo(() => {
    if (paymentMode === 'cash' || paymentMode === 'bank_transfer') return grandTotal;
    if (paymentMode === 'credit') return 0;
    return Math.max(0, Math.min(grandTotal, Number(partialPaidAmount) || 0));
  }, [grandTotal, partialPaidAmount, paymentMode]);

  const remainingDue = Math.max(0, Math.round((grandTotal - effectivePaidAmount) * 100) / 100);

  const updateRow = (rowId: string, patch: Partial<LineDraft>) => {
    setLines((prev) =>
      prev.map((r) => (r.rowId === rowId ? { ...r, ...patch } : r)),
    );
  };

  const handleSelectItem = (rowId: string, itemId: string) => {
    const item = itemMap.get(itemId);
    const factor = item && item.conversionFactor > 0 ? item.conversionFactor : 1;
    const defaultCost = item ? item.lastPrice || Math.round(item.averageCost * factor * 100) / 100 : 0;
    const defaultUnit = item ? normalizePurchaseUnit(item.purchaseUnit) ?? 'kg' : 'kg';
    updateRow(rowId, {
      itemId,
      selectedUnit: defaultUnit,
      unitCost: defaultCost > 0 ? String(defaultCost) : '',
    });
  };

  const handleChangeSelectedUnit = (rowId: string, nextUnit: InventoryUnit) => {
    setLines((prev) =>
      prev.map((r) => {
        if (r.rowId !== rowId) return r;
        const item = itemMap.get(r.itemId);
        if (!item) return { ...r, selectedUnit: nextUnit };
        const opts = getCompatibleUnitsForItem(item);
        const prevOpt = opts.find((o) => o.unit === r.selectedUnit);
        const nextOpt = opts.find((o) => o.unit === nextUnit);
        let nextCost = r.unitCost;
        const currentNum = Number(r.unitCost);
        if (Number.isFinite(currentNum) && currentNum > 0 && prevOpt && nextOpt && prevOpt.purchaseFactor > 0) {
          const pricePerPurchaseUnit = currentNum / prevOpt.purchaseFactor;
          const scaled = Math.round(pricePerPurchaseUnit * nextOpt.purchaseFactor * 10000) / 10000;
          nextCost = String(scaled);
        }
        return { ...r, selectedUnit: nextUnit, unitCost: nextCost };
      }),
    );
  };

  const resetForm = () => {
    setSupplierId('');
    setCustomSupplierName('');
    setPurchaserName(authenticatedAccountName);
    setInvoiceNumber('');
    setInvoiceDate(todayIso());
    setDueDate('');
    setTaxAmount('0');
    setDiscountAmount('0');
    setPaymentMode('cash');
    setPartialPaidAmount('0');
    setNotes('');
    setInvoiceFile(null);
    setAutoReceive(true);
    setLines([makeRow()]);
  };

  const handleSubmit = async () => {
    if (lines.length === 0) {
      toast.error('أضف صنفاً واحداً على الأقل للفاتورة');
      return;
    }

    for (const row of lines) {
      const q = Number(row.quantity);
      const p = Number(row.unitCost);
      if (row.mode === 'existing' && !row.itemId) {
        toast.error('اختر الصنف من القائمة أو اضغط «صنف جديد» لتعريفه فوراً');
        return;
      }
      if (row.mode === 'new' && !row.newItemName.trim()) {
        toast.error('اكتب اسم الصنف الجديد');
        return;
      }
      if (!Number.isFinite(q) || q <= 0 || !Number.isFinite(p) || p < 0) {
        toast.error('أدخل كمية وسعر وحدة صحيحين لكل الأصناف');
        return;
      }
    }

    if (remainingDue > 0 && !dueDate) {
      toast.error('حدد تاريخ استحقاق المبلغ المتبقي للمشتريات الآجلة أو الجزئية');
      return;
    }

    const selectedSupplier = suppliers.find((s) => s.id === supplierId);
    const effectivePaymentMethod: 'cash' | 'bank_transfer' | 'credit' =
      paymentMode === 'bank_transfer'
        ? 'bank_transfer'
        : paymentMode === 'credit'
          ? 'credit'
          : 'cash';

    setSaving(true);
    try {
      const ok = await onSubmit({
        supplierId,
        supplierName: selectedSupplier?.name ?? customSupplierName.trim(),
        purchaserName: purchaserName.trim() || authenticatedAccountName || 'مسؤول المشتريات',
        invoiceNumber: invoiceNumber.trim(),
        invoiceDate,
        dueDate: remainingDue > 0 ? dueDate : '',
        taxAmount: taxNum,
        discountAmount: discountNum,
        paidAmount: effectivePaidAmount,
        paymentMethod: effectivePaymentMethod,
        notes: notes.trim(),
        invoiceFile,
        autoReceive,
        ...(activeCustodySummary?.hasActiveCustody ? { deductFromCustody } : {}),
        lines: lines.map((row) => {
          if (row.mode === 'existing') {
            const item = itemMap.get(row.itemId);
            const converted = item
              ? convertInvoiceLineToPurchaseUnit(
                  Number(row.quantity),
                  Number(row.unitCost),
                  row.selectedUnit,
                  item,
                )
              : null;
            return {
              itemId: row.itemId,
              quantity: converted ? converted.quantity : Number(row.quantity),
              unitCost: converted ? converted.unitPrice : Number(row.unitCost),
              batchNo: row.batchNo.trim(),
              expiryDate: row.expiryDate,
            };
          }
          const factorVal = Number(row.newItemConversionFactor) || 1;
          const packVal = Number(row.newItemPackSizeValue);
          return {
            itemId: '',
            newItemName: cleanExtractedItemName(row.newItemName),
            newItemCategory:
              row.newItemCategory && row.newItemCategory !== 'other'
                ? row.newItemCategory
                : inferSmartItemCategory(row.newItemName, categories),
            newItemUnit: row.newItemUnit,
            newItemUsageUnit: row.newItemUsageUnit || row.newItemUnit,
            newItemConversionFactor: row.newItemUnit === row.newItemUsageUnit ? 1 : factorVal > 0 ? factorVal : 1,
            newItemPackSizeValue: Number.isFinite(packVal) && packVal > 0 ? packVal : null,
            newItemPackSizeUnit: Number.isFinite(packVal) && packVal > 0 ? row.newItemPackSizeUnit : null,
            quantity: Number(row.quantity),
            unitCost: Number(row.unitCost),
            batchNo: row.batchNo.trim(),
            expiryDate: row.expiryDate,
          };
        }),
      });
      if (ok) {
        resetForm();
        onOpenChange(false);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-4xl" dir="rtl">
        <DialogHeader className="space-y-2 border-b border-[#E5E7DF] pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <DialogTitle className="flex items-center gap-2 text-lg font-extrabold text-[#141714]">
              <PackagePlus className="h-5 w-5 text-[#6FA524]" />
              تسجيل فاتورة شراء مباشر (متعددة الأصناف)
            </DialogTitle>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EDF7DC] border border-[#CBE59E] px-3 py-1 text-xs font-bold text-[#3F6610]">
              <ShieldCheck className="h-3.5 w-3.5 text-[#6FA524]" />
              مُسجّل العملية تلقائياً: {authenticatedAccountName || 'حسابك الحالي'}
            </span>
          </div>
          <DialogDescription className="text-xs text-[#5C635A]">
            سجّل فاتورة مورد كاملة بصنف واحد أو عدة أصناف دفعة واحدة، مع حساب تلقائي للإجمالي وإضافة الكميات مباشرة للرصيد المتاح بالمخزن.
          </DialogDescription>
        </DialogHeader>

        {/* Supplier & Header Metadata */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 pt-1">
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold">المورد المسجل</Label>
            <select
              className="h-10 w-full rounded-xl border border-[#DCE0D5] bg-white px-3 text-xs font-medium text-[#141714]"
              value={supplierId}
              onChange={(e) => {
                setSupplierId(e.target.value);
                if (e.target.value) setCustomSupplierName('');
              }}
            >
              <option value="">— اختر مورداً أو اكتب اسمه —</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          {!supplierId && (
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">اسم مورد خارجي / نقدي</Label>
              <Input
                className="h-10 text-xs"
                placeholder="مثال: سوق العبور / مورد خضار"
                value={customSupplierName}
                onChange={(e) => setCustomSupplierName(e.target.value)}
              />
            </div>
          )}

          <div className="space-y-1.5">
            <Label className="text-xs font-semibold">القائم بالشراء / المندوب</Label>
            <Input
              className="h-10 text-xs"
              value={purchaserName}
              onChange={(e) => setPurchaserName(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-semibold">رقم الفاتورة (اختياري)</Label>
            <Input
              className="h-10 text-xs"
              placeholder="INV-..."
              value={invoiceNumber}
              onChange={(e) => setInvoiceNumber(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-semibold">تاريخ الفاتورة</Label>
            <Input
              type="date"
              className="h-10 text-xs tabular-nums"
              value={invoiceDate}
              onChange={(e) => setInvoiceDate(e.target.value)}
            />
          </div>
        </div>

        {/* Invoice Lines */}
        <div className="space-y-3 rounded-2xl border border-[#E5E7DF] bg-[#FAFAF7] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-extrabold text-[#141714]">
              بنود وأصناف الفاتورة ({lines.length})
            </h4>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 gap-1.5 bg-white text-xs font-bold border-[#CBE59E] text-[#3F6610] hover:bg-[#EDF7DC]"
              onClick={() => setLines((prev) => [...prev, makeRow()])}
            >
              <Plus className="h-3.5 w-3.5" />
              إضافة صنف آخر للفاتورة
            </Button>
          </div>

          <div className="space-y-2.5">
            {lines.map((row, idx) => {
              const selectedItem = row.mode === 'existing' ? itemMap.get(row.itemId) : undefined;
              const filteredOptions = row.searchQuery.trim()
                ? items.filter((it) => matchesSmartItemQuery(row.searchQuery, it))
                : items;
              const smartExistingMatch =
                row.mode === 'new' && row.newItemName.trim().length >= 2
                  ? matchCatalogItem(
                      row.newItemName,
                      items.map((it) => ({ id: it.id, name: it.name, sku: it.code })),
                    )
                  : { id: '', confidence: 0 };
              const matchedCatalogItem =
                smartExistingMatch.id && smartExistingMatch.confidence >= 0.7
                  ? itemMap.get(smartExistingMatch.id)
                  : undefined;
              const unitInfo = formatCleanUnitLabel(selectedItem?.purchaseUnit ?? row.newItemUnit);
              const lineTotal = (Number(row.quantity) || 0) * (Number(row.unitCost) || 0);

              return (
                <div
                  key={row.rowId}
                  className="rounded-2xl border border-[#E5E7DF] bg-white p-3.5 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#141714] text-[11px] font-bold text-[#96D43B] tabular-nums">
                        {idx + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          updateRow(row.rowId, {
                            mode: row.mode === 'existing' ? 'new' : 'existing',
                          })
                        }
                        className={cn(
                          'rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors cursor-pointer',
                          row.mode === 'new'
                            ? 'border-[#CBE59E] bg-[#EDF7DC] text-[#3F6610]'
                            : 'border-[#DCE0D5] bg-[#FAFAF7] text-[#5C635A] hover:bg-[#F6F7F2]',
                        )}
                      >
                        {row.mode === 'existing' ? '+ تعريف كصنف جديد غير مسجل' : '← اختيار من أصناف المخزن'}
                      </button>
                    </div>

                    {lines.length > 1 && (
                      <Button
                        type="button"
                        variant="destructive"
                        size="icon"
                        className="h-7 w-7 rounded-full"
                        onClick={() => setLines((prev) => prev.filter((r) => r.rowId !== row.rowId))}
                        aria-label="حذف السطر"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>

                  {row.mode === 'existing' ? (
                    <div className="space-y-2">
                      <div className="grid gap-2.5 md:grid-cols-[1.4fr_0.65fr_0.75fr_0.75fr_0.75fr]">
                        <div className="space-y-1">
                          <Label className="text-[11px] font-semibold">الصنف (ابحث واختر)</Label>
                          <div className="space-y-1.5">
                            <div className="relative">
                              <Search className="absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#8A9287]" />
                              <Input
                                className="h-9 pr-8 text-xs"
                                placeholder="ابحث بالاسم أو الكود..."
                                value={row.searchQuery}
                                onChange={(e) => updateRow(row.rowId, { searchQuery: e.target.value })}
                              />
                            </div>
                            <select
                              className="h-10 w-full rounded-xl border border-[#DCE0D5] bg-white px-2.5 text-xs font-semibold"
                              value={row.itemId}
                              onChange={(e) => handleSelectItem(row.rowId, e.target.value)}
                            >
                              <option value="">اختر الصنف ({filteredOptions.length})</option>
                              {filteredOptions.map((it) => {
                                const u = formatCleanUnitLabel(it.purchaseUnit);
                                return (
                                  <option key={it.id} value={it.id}>
                                    {it.name} — ({u.unitShort})
                                  </option>
                                );
                              })}
                            </select>
                          </div>
                        </div>

                        <div className="space-y-1">
                          <Label className="text-[11px] font-semibold">الكمية</Label>
                          <Input
                            type="number"
                            min="0.001"
                            step="0.001"
                            className="h-9 text-xs font-bold tabular-nums"
                            value={row.quantity}
                            onChange={(e) => updateRow(row.rowId, { quantity: e.target.value })}
                          />
                        </div>

                        <div className="space-y-1">
                          <Label className="text-[11px] font-semibold">الوحدة (تبديل ذكي)</Label>
                          <select
                            aria-label="وحدة الشراء في السطر"
                            className="h-9 w-full rounded-xl border border-[#DCE0D5] bg-white px-2 text-xs font-semibold"
                            value={row.selectedUnit}
                            disabled={!selectedItem}
                            onChange={(e) =>
                              handleChangeSelectedUnit(row.rowId, e.target.value as InventoryUnit)
                            }
                          >
                            {selectedItem ? (
                              getCompatibleUnitsForItem(selectedItem).map((opt) => (
                                <option key={opt.unit} value={opt.unit}>
                                  {opt.label}
                                </option>
                              ))
                            ) : (
                              <option value={row.selectedUnit}>{unitInfo.unitShort}</option>
                            )}
                          </select>
                        </div>

                        <div className="space-y-1">
                          <Label className="text-[11px] font-semibold">
                            سعر الـ {selectedItem ? getUnitLabel(row.selectedUnit) : 'وحدة'} (ج.م)
                          </Label>
                          <Input
                            type="number"
                            min="0"
                            step="0.01"
                            className="h-9 text-xs font-bold tabular-nums"
                            placeholder="0.00"
                            value={row.unitCost}
                            onChange={(e) => updateRow(row.rowId, { unitCost: e.target.value })}
                          />
                        </div>

                        <div className="space-y-1">
                          <Label className="text-[11px] font-semibold">إجمالي السطر</Label>
                          <div className="flex h-9 items-center justify-center rounded-xl border border-[#E5E7DF] bg-[#FAFAF7] px-2 text-xs font-extrabold text-[#141714] tabular-nums">
                            {formatEGPCurrency(lineTotal)}
                          </div>
                        </div>
                      </div>
                      {selectedItem && Number(row.quantity) > 0 && (() => {
                        const conv = convertInvoiceLineToPurchaseUnit(
                          Number(row.quantity),
                          Number(row.unitCost || 0),
                          row.selectedUnit,
                          selectedItem,
                        );
                        if (!conv || conv.usageQuantity === undefined) return null;
                        return (
                          <p className="text-[11px] font-medium text-[#3F6610] bg-[#EDF7DC] border border-[#CBE59E] rounded-xl px-3 py-1.5 tabular-nums">
                            سيُضاف لرصيد المخزن: <strong>{conv.usageQuantity.toLocaleString('en-US', { maximumFractionDigits: 4 })} {getUnitLabel(selectedItem.usageUnit)}</strong>
                            {normalizePurchaseUnit(selectedItem.purchaseUnit) !== row.selectedUnit && (
                              <span> (يعادل {conv.quantity.toLocaleString('en-US', { maximumFractionDigits: 4 })} {getUnitLabel(selectedItem.purchaseUnit)})</span>
                            )}
                          </p>
                        );
                      })()}
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      <div className="grid gap-2.5 md:grid-cols-[1.2fr_0.8fr_0.7fr_0.6fr_0.7fr]">
                        <div className="space-y-1">
                          <Label className="text-[11px] font-semibold flex items-center gap-1">
                            <Sparkles className="h-3 w-3 text-[#6FA524]" /> اسم الصنف الجديد *
                          </Label>
                          <Input
                            className="h-9 text-xs"
                            placeholder="مثال: كابوتشا / صوص ديمي جلاس"
                            value={row.newItemName}
                            onChange={(e) => {
                              const nextName = e.target.value;
                              const autoCat = inferSmartItemCategory(nextName, categories);
                              updateRow(row.rowId, {
                                newItemName: nextName,
                                ...(row.categoryManuallySet ? {} : { newItemCategory: autoCat }),
                              });
                            }}
                          />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-[11px] font-semibold">الفئة (تلقائي)</Label>
                          <select
                            className="h-9 w-full rounded-xl border border-[#DCE0D5] bg-white px-2 text-xs"
                            value={row.newItemCategory}
                            onChange={(e) =>
                              updateRow(row.rowId, {
                                newItemCategory: e.target.value,
                                categoryManuallySet: true,
                              })
                            }
                          >
                            {categories.length > 0
                              ? categories.map((c) => (
                                  <option key={c.code} value={c.code}>
                                    {c.name}
                                  </option>
                                ))
                              : Object.entries(INVENTORY_CATEGORY_LABELS).map(([code, label]) => (
                                  <option key={code} value={code}>
                                    {label}
                                  </option>
                                ))}
                          </select>
                        </div>
                        <div className="space-y-1">
                          <Label className="text-[11px] font-semibold">وحدة الشراء</Label>
                          <select
                            className="h-9 w-full rounded-xl border border-[#DCE0D5] bg-white px-2 text-xs"
                            value={row.newItemUnit}
                            onChange={(e) => {
                              const nextPurchase = e.target.value as InventoryUnit;
                              const nextUsage =
                                row.newItemUsageUnit === row.newItemUnit
                                  ? nextPurchase
                                  : row.newItemUsageUnit;
                              const autoFactor = autoConversionFactorBetweenUnits(nextPurchase, nextUsage);
                              updateRow(row.rowId, {
                                newItemUnit: nextPurchase,
                                newItemUsageUnit: nextUsage,
                                newItemConversionFactor:
                                  autoFactor !== null ? String(autoFactor) : row.newItemConversionFactor,
                              });
                            }}
                          >
                            {Object.entries(INVENTORY_UNIT_LABELS).map(([u, label]) => (
                              <option key={u} value={u}>
                                {label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="space-y-1">
                          <Label className="text-[11px] font-semibold">الكمية</Label>
                          <Input
                            type="number"
                            min="0.001"
                            step="0.001"
                            className="h-9 text-xs tabular-nums"
                            value={row.quantity}
                            onChange={(e) => updateRow(row.rowId, { quantity: e.target.value })}
                          />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-[11px] font-semibold">سعر الوحدة</Label>
                          <Input
                            type="number"
                            min="0"
                            step="0.01"
                            className="h-9 text-xs tabular-nums"
                            value={row.unitCost}
                            onChange={(e) => updateRow(row.rowId, { unitCost: e.target.value })}
                          />
                        </div>
                      </div>

                      <div className="grid gap-2.5 rounded-xl border border-[#E5E7DF] bg-[#FAFAF7] p-3 sm:grid-cols-3">
                        <div className="space-y-1">
                          <Label className="text-[11px] font-semibold">وحدة السحب بالمخزن</Label>
                          <select
                            className="h-9 w-full rounded-xl border border-[#DCE0D5] bg-white px-2 text-xs"
                            value={row.newItemUsageUnit}
                            onChange={(e) => {
                              const nextUsage = e.target.value as InventoryUnit;
                              const autoFactor = autoConversionFactorBetweenUnits(row.newItemUnit, nextUsage);
                              updateRow(row.rowId, {
                                newItemUsageUnit: nextUsage,
                                newItemConversionFactor:
                                  autoFactor !== null ? String(autoFactor) : row.newItemConversionFactor === '1' ? '' : row.newItemConversionFactor,
                              });
                            }}
                          >
                            {Object.entries(INVENTORY_UNIT_LABELS).map(([u, label]) => (
                              <option key={u} value={u}>
                                {label}
                              </option>
                            ))}
                          </select>
                        </div>

                        {row.newItemUnit !== row.newItemUsageUnit && (
                          <div className="space-y-1">
                            <Label className="text-[11px] font-semibold">
                              عدد ({getUnitLabel(row.newItemUsageUnit)}) في الـ ({getUnitLabel(row.newItemUnit)})
                            </Label>
                            <Input
                              type="number"
                              min="0.001"
                              step="0.001"
                              placeholder="مثال: 10"
                              className="h-8 text-xs tabular-nums bg-white"
                              value={row.newItemConversionFactor}
                              onChange={(e) =>
                                updateRow(row.rowId, { newItemConversionFactor: e.target.value })
                              }
                            />
                          </div>
                        )}

                        {isContainerUnit(row.newItemUsageUnit) && (
                          <div className="space-y-1">
                            <Label className="text-[11px] font-semibold">
                              وزن/سعة الـ {getUnitLabel(row.newItemUsageUnit)} الواحد (اختياري)
                            </Label>
                            <div className="flex gap-1.5">
                              <Input
                                type="number"
                                min="0.001"
                                step="0.001"
                                placeholder="مثال: 200 أو 4.24"
                                className="h-8 flex-1 text-xs tabular-nums bg-white"
                                value={row.newItemPackSizeValue}
                                onChange={(e) =>
                                  updateRow(row.rowId, { newItemPackSizeValue: e.target.value })
                                }
                              />
                              <select
                                className="h-8 w-20 rounded-xl border border-[#DCE0D5] bg-white px-1.5 text-xs font-semibold"
                                value={row.newItemPackSizeUnit}
                                onChange={(e) =>
                                  updateRow(row.rowId, {
                                    newItemPackSizeUnit: e.target.value as PackMetricUnit,
                                  })
                                }
                              >
                                <option value="g">جرام</option>
                                <option value="kg">كجم</option>
                                <option value="ml">مل</option>
                                <option value="l">لتر</option>
                              </select>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {row.mode === 'new' && matchedCatalogItem && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#F5D08A] border-r-[3px] border-r-[#D97706] bg-[#FEF7E6] px-3 py-2 text-xs">
                      <span className="font-semibold text-[#9A5B04]">
                        تم التعرف تلقائياً على صنف مسجل في المخزن باسم «{matchedCatalogItem.name}» لمنع تكرار الصنف باسمين.
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        className="h-8 text-xs font-bold"
                        onClick={() => {
                          const factor =
                            matchedCatalogItem.conversionFactor > 0
                              ? matchedCatalogItem.conversionFactor
                              : 1;
                          const fallbackCost =
                            matchedCatalogItem.lastPrice ||
                            Math.round(matchedCatalogItem.averageCost * factor * 100) / 100;
                          updateRow(row.rowId, {
                            mode: 'existing',
                            itemId: matchedCatalogItem.id,
                            newItemName: '',
                            unitCost:
                              row.unitCost || (fallbackCost > 0 ? String(fallbackCost) : ''),
                          });
                        }}
                      >
                        استخدام «{matchedCatalogItem.name}»
                      </Button>
                    </div>
                  )}

                  {selectedItem && Number(row.unitCost) > 0 && (
                    <ProcurementPriceAlert
                      itemName={selectedItem.name}
                      currentPrice={Number(row.unitCost)}
                      previousPrice={selectedItem.lastPrice}
                      unit={selectedItem.purchaseUnit}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Totals, Payment Mode & Attachment */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold">نظام السداد</Label>
            <select
              className="h-10 w-full rounded-xl border border-[#DCE0D5] bg-white px-3 text-xs font-bold"
              value={paymentMode}
              onChange={(e) =>
                setPaymentMode(e.target.value as 'cash' | 'bank_transfer' | 'credit' | 'partial')
              }
            >
              <option value="cash">نقداً (مسدد بالكامل)</option>
              <option value="bank_transfer">تحويل بنكي / انستاباي / محفظة</option>
              <option value="credit">آجل (على الحساب للمورد)</option>
              <option value="partial">دفعة جزئية الآن والباقي آجل</option>
            </select>
          </div>

          {paymentMode === 'partial' && (
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">المبلغ المدفوع الآن (ج.م)</Label>
              <Input
                type="number"
                min="0"
                max={grandTotal}
                step="0.01"
                className="h-10 text-xs font-bold tabular-nums"
                value={partialPaidAmount}
                onChange={(e) => setPartialPaidAmount(e.target.value)}
              />
            </div>
          )}

          {remainingDue > 0 && (
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-[#9A5B04]">تاريخ استحقاق الباقي *</Label>
              <Input
                type="date"
                className="h-10 text-xs tabular-nums border-[#F5D08A]"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
              />
            </div>
          )}

          <div className="space-y-1.5">
            <Label className="text-xs font-semibold">الخصم (ج.م)</Label>
            <Input
              type="number"
              min="0"
              step="0.01"
              className="h-10 text-xs tabular-nums"
              value={discountAmount}
              onChange={(e) => setDiscountAmount(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-semibold">الضريبة (ج.م)</Label>
            <Input
              type="number"
              min="0"
              step="0.01"
              className="h-10 text-xs tabular-nums"
              value={taxAmount}
              onChange={(e) => setTaxAmount(e.target.value)}
            />
          </div>

          <div className="space-y-1.5 sm:col-span-2">
            <Label className="text-xs font-semibold flex items-center gap-1">
              <Upload className="h-3.5 w-3.5 text-[#5C635A]" /> إرفاق صورة الفاتورة أو PDF (اختياري)
            </Label>
            <Input
              type="file"
              accept=".pdf,image/jpeg,image/png,image/webp"
              className="h-9 text-xs"
              onChange={(e) => setInvoiceFile(e.target.files?.[0] ?? null)}
            />
          </div>

          <div className="space-y-1.5 sm:col-span-2">
            <Label className="text-xs font-semibold">ملاحظات الفاتورة</Label>
            <Textarea
              rows={1}
              className="min-h-9 text-xs"
              placeholder="أي ملاحظات على التوريد أو الأسعار..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
        </div>

        {/* Summary Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E5E7DF] bg-[#FAFAF7] px-4 py-3.5 text-xs text-[#141714]">
          <div className="flex flex-wrap items-center gap-4 tabular-nums">
            <span className="text-[#5E655C]">
              إجمالي البنود: <strong className="text-[#141714]">{formatEGPCurrency(subtotal)}</strong>
            </span>
            {discountNum > 0 && (
              <span className="text-[#3F6610] font-semibold">خصم: -{formatEGPCurrency(discountNum)}</span>
            )}
            {taxNum > 0 && <span className="text-[#5E655C]">ضريبة: +{formatEGPCurrency(taxNum)}</span>}
          </div>
          <div className="flex flex-wrap items-center gap-3 tabular-nums">
            <Badge variant="success" className="font-extrabold text-xs px-3 py-1">
              الصافي: {formatEGPCurrency(grandTotal)}
            </Badge>
            <Badge variant="success" className="font-bold text-xs px-2.5 py-1">
              مدفوع: {formatEGPCurrency(effectivePaidAmount)}
            </Badge>
            {remainingDue > 0 && (
              <Badge variant="destructive" className="font-bold text-xs px-2.5 py-1">
                متبقي آجل: {formatEGPCurrency(remainingDue)}
              </Badge>
            )}
          </div>
        </div>

        {activeCustodySummary?.hasActiveCustody && effectivePaidAmount > 0 && (
          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl border border-[#E5E7DF] bg-white p-3.5 text-right">
            <div className="flex items-start gap-3">
              <input
                type="checkbox"
                className="mt-1 h-4 w-4 accent-[#82BD2F]"
                checked={deductFromCustody}
                onChange={(e) => setDeductFromCustody(e.target.checked)}
              />
              <div className="space-y-0.5 text-xs">
                <div className="font-bold text-[#141714]">
                  خصم المبلغ المدفوع ({formatEGPCurrency(effectivePaidAmount)}) من عهدة {activeCustodySummary.holderName}
                </div>
                <p className="text-[#5C635A] tabular-nums">
                  رصيد العهدة الحالي: <strong>{formatEGPCurrency(activeCustodySummary.currentBalance)}</strong>
                  {deductFromCustody && (
                    <>
                      {' · '}المتبقي بعد الفاتورة:{' '}
                      <strong
                        className={
                          activeCustodySummary.currentBalance - effectivePaidAmount < 0
                            ? 'text-[#9A5B04]'
                            : 'text-[#3F6610]'
                        }
                      >
                        {formatEGPCurrency(activeCustodySummary.currentBalance - effectivePaidAmount)}
                      </strong>
                    </>
                  )}
                </p>
              </div>
            </div>
          </label>
        )}

        <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-[#CBE59E] bg-[#EDF7DC]/60 p-3.5 text-right">
          <input
            type="checkbox"
            className="mt-1 h-4 w-4 accent-[#82BD2F]"
            checked={autoReceive}
            onChange={(e) => setAutoReceive(e.target.checked)}
          />
          <div className="space-y-0.5 text-xs">
            <div className="font-bold text-[#3F6610]">إضافة الأصناف إلى رصيد المخزون المتاح فوراً عند الحفظ</div>
            <p className="text-[#3F6610]/90">
              تُضاف الكميات المشتراة تلقائياً إلى رصيد المخزن المركزي ومتوسط التكلفة؛ ألغِ التحديد فقط إذا كانت البضاعة لم تصل بعد.
            </p>
          </div>
        </label>

        <DialogFooter className="gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={saving}
          >
            إلغاء
          </Button>
          <Button
            type="button"
            className="gap-1.5 font-bold"
            disabled={saving}
            onClick={() => void handleSubmit()}
          >
            {saving ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> جارٍ الحفظ...
              </>
            ) : (
              <>
                <CheckCircle2 className="h-4 w-4" />{' '}
                {autoReceive ? 'حفظ الفاتورة وإضافة الأصناف للمخزون فوراً' : 'تسجيل الفاتورة بانتظار استلام المخزن'}
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
