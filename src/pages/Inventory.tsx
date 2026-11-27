import { useMemo, useState, useEffect } from 'react';
import { AlertTriangle, ArrowUpFromLine, Check, ClipboardCheck, FileSpreadsheet, FileText, GitMerge, Loader2, PackagePlus, Pencil, Plus, Printer, Search, ShoppingCart, Trash2, WalletCards, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { AppLayoutHeaderPortal } from '@/components/AppLayout';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type { Brand } from '@/hooks/useBrands';
import { useAuth } from '@/hooks/useAuth';
import { useOperationalInventory } from '@/hooks/useOperationalInventory';
import { supabase } from '@/integrations/supabase/client';
import { hasPageAccess } from '@/lib/permissions';
import {
  autoConversionFactorBetweenUnits,
  convertInvoiceLineToPurchaseUnit,
  convertWithdrawalToUsageUnit,
  formatEquivalentStockHint,
  formatItemUnitSummary,
  getCompatibleUnitsForItem,
  getUnitLabel,
  isContainerUnit,
  normalizePurchaseUnit,
  type PackMetricUnit,
} from '@/lib/procurementUnits';
import { inferSmartItemCategory } from '@/lib/smartCategoryClassifier';
import { cleanExtractedItemName, matchCatalogItem, matchesSmartItemQuery } from '@/lib/smartPurchaseImport';
import { formatEGPCurrency } from '@/lib/utils';
import { asSupabaseLooseClient } from '@/lib/supabaseLoose';
import PurchaseOrderBuilder, { type PurchaseOrderLine } from '@/components/PurchaseOrderBuilder';
import PurchaseReceiptPanel from '@/components/PurchaseReceiptPanel';
import FefoPanel from '@/components/inventory/FefoPanel';
import InventoryAuditLog from '@/components/inventory/InventoryAuditLog';
import InventoryReports from '@/components/inventory/InventoryReports';
import BarcodeInput from '@/components/inventory/BarcodeInput';
import WithdrawalQuickEntry, { type WithdrawalPlan } from '@/components/inventory/WithdrawalQuickEntry';
import WithdrawalSheetPrintSheet from '@/components/inventory/WithdrawalSheetPrintSheet';
import WithdrawalSheetDialog from '@/components/inventory/WithdrawalSheetDialog';
import { INVENTORY_UNIT_LABELS } from '@/types/inventory';
import type { InventoryNotification, InventoryPurchaseRequest, OperationalInventoryItem } from '@/types/operationalInventory';

type DialogMode = 'item' | 'editItem' | 'category' | 'movement' | 'purchase' | 'withdrawal' | 'count' | 'directPurchase' | null;
type MovementAction = 'deposit' | 'waste';

type DraftLine = { itemId: string; quantity: string; inputUnit?: string; unitCost?: string; locationName: string; reason: string; batchNo: string; expiryDate: string };
type ItemDraft = { name: string; code: string; category: string; purchaseUnit: string; usageUnit: string; conversionFactor: string; packSizeValue: string; packSizeUnit: PackMetricUnit; minStock: string; openingQuantity: string; openingCost: string; locationName: string; notes: string };
const emptyItemDraft: ItemDraft = { name: '', code: '', category: '', purchaseUnit: 'kg', usageUnit: 'kg', conversionFactor: '1', packSizeValue: '', packSizeUnit: 'g', minStock: '0', openingQuantity: '0', openingCost: '0', locationName: 'main', notes: '' };

function number(value: string) { return Number(value || 0); }
function itemCode(name: string) { return `${name.trim().replace(/\s+/g, '-').slice(0, 10).toUpperCase()}-${Date.now().toString().slice(-5)}`; }
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function rpcNumber(result: unknown, key: string): number | null {
  if (!isRecord(result) || !(key in result)) return null;
  const parsed = Number(result[key]);
  return Number.isFinite(parsed) ? parsed : null;
}

export default function Inventory({ brands, brandsLoading, hub }: { brands: Brand[]; brandsLoading: boolean; hub: { id: string; name: string; stockBrandId: string; brandIds: string[] } }) {
  const { role, isDemoMode, pagePermissions, user } = useAuth();
  const brandId = hub.stockBrandId;
  const [activeTab, setActiveTab] = useState('overview');
  const [category, setCategory] = useState('all');
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState<DialogMode>(null);
  const [movementAction, setMovementAction] = useState<MovementAction>('deposit');
  const [itemDraft, setItemDraft] = useState<ItemDraft>(emptyItemDraft);
  const [editingItem, setEditingItem] = useState<OperationalInventoryItem | null>(null);
  const [categoryDraft, setCategoryDraft] = useState({ nameAr: '', nameEn: '', code: '' });
  const [line, setLine] = useState<DraftLine>({ itemId: '', quantity: '', unitCost: '', locationName: 'main', reason: '', batchNo: '', expiryDate: '' });
  const [purchaseItemId, setPurchaseItemId] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [purchaserName, setPurchaserName] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [printSheet, setPrintSheet] = useState(false);
  const [sheetDialogOpen, setSheetDialogOpen] = useState(false);
  const [mergeSourceItem, setMergeSourceItem] = useState<OperationalInventoryItem | null>(null);
  const [mergeTargetId, setMergeTargetId] = useState('');
  const [withdrawalInitialMethod, setWithdrawalInitialMethod] = useState<'manual' | 'text' | 'image'>('manual');

  useEffect(() => {
    if (!printSheet) return;
    const timeoutId = window.setTimeout(() => window.print(), 60);
    return () => window.clearTimeout(timeoutId);
  }, [printSheet]);

  useEffect(() => {
    const resetPrint = () => setPrintSheet(false);
    window.addEventListener('afterprint', resetPrint);
    return () => window.removeEventListener('afterprint', resetPrint);
  }, []);

  const { items, categories, movements, purchaseRequests, withdrawals, batches, countApprovals, locations, itemRequests, notifications, alerts, inventoryValue, loading, partialError, offline, offlineSnapshotAt, hasMoreMovements, loadMoreMovements, invoke, markNotificationRead, markAllNotificationsRead } = useOperationalInventory(brandId, hub.brandIds);
  const canManage = !isDemoMode && hasPageAccess(role, pagePermissions, 'inventory');
  const selectedItem = items.find((item) => item.id === line.itemId);
  const purchaseRequestById = useMemo(
    () => new Map(purchaseRequests.map((req) => [req.id, req])),
    [purchaseRequests],
  );
  const categoryNameByCode = useMemo(
    () => new Map(categories.map((cat) => [cat.code, cat.name_ar])),
    [categories],
  );
  const openInvoiceAttachment = async (storagePath: string) => {
    const { data, error } = await supabase.storage.from('supplier-invoices').createSignedUrl(storagePath, 120);
    if (error || !data?.signedUrl) {
      toast.error(error?.message || 'تعذر فتح ملف الفاتورة');
      return;
    }
    window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
  };

  // Guards every mutating action so a slow RPC can never be submitted twice.
  const runSubmit = async (action: () => Promise<void> | void) => {
    if (submitting) return;
    setSubmitting(true);
    try { await action(); } finally { setSubmitting(false); }
  };

  const isKnownLocation = (code: string) => locations.some((location) => location.code === code);
  const requireValidLocations = (codes: string[]) => {
    if (locations.length === 0) {
      toast.error('لا يوجد مستودع نشط لهذا المخزن. راجع إعدادات المستودعات أولًا.');
      return false;
    }
    if (codes.some((code) => !isKnownLocation(code))) {
      toast.error('اختر موقعًا صالحًا من قائمة المستودعات النشطة.');
      return false;
    }
    return true;
  };

  const visibleItems = useMemo(() => items.filter((item) =>
    (category === 'all' || item.category === category)
      && (!query.trim() || matchesSmartItemQuery(query, item)),
  ), [category, items, query]);
  const lowStockCount = items.filter((item) => item.status === 'active' && item.minStock > 0 && item.availableQuantity <= item.minStock).length;
  const todayWithdrawalValue = withdrawals.filter((entry) => entry.withdrawalDate === new Date().toISOString().slice(0, 10)).reduce((sum, entry) => sum + entry.totalValue, 0);

  const reset = () => { setMode(null); setLine({ itemId: '', quantity: '', unitCost: '', locationName: 'main', reason: '', batchNo: '', expiryDate: '' }); setPurchaseItemId(''); setItemDraft(emptyItemDraft); setEditingItem(null); setSupplierName(''); setPurchaserName(''); setNotes(''); };
  const linesForSubmission = () => (line.itemId && number(line.quantity) > 0 ? [line] : []);

  const startPurchaseRequest = (item: OperationalInventoryItem) => {
    setPurchaseItemId(item.id);
    setMode('purchase');
  };

  const createItem = async () => {
    const cleanedName = cleanExtractedItemName(itemDraft.name);
    const conversionFactor = number(itemDraft.conversionFactor);
    if (!cleanedName || !itemDraft.category || !itemDraft.purchaseUnit || !itemDraft.usageUnit
      || !Number.isFinite(conversionFactor) || conversionFactor <= 0
      || !Number.isFinite(number(itemDraft.minStock)) || number(itemDraft.minStock) < 0
      || !Number.isFinite(number(itemDraft.openingQuantity)) || number(itemDraft.openingQuantity) < 0
      || !Number.isFinite(number(itemDraft.openingCost)) || number(itemDraft.openingCost) < 0
      || (itemDraft.purchaseUnit === itemDraft.usageUnit && conversionFactor !== 1)) {
      toast.error('أدخل الاسم والفئة ووحدتي الشراء والاستخدام ومعامل تحويل صحيحًا');
      return;
    }
    const existingMatch = matchCatalogItem(
      cleanedName,
      items.map((it) => ({ id: it.id, name: it.name, sku: it.code })),
    );
    if (existingMatch.id && existingMatch.confidence >= 0.85) {
      const existing = items.find((it) => it.id === existingMatch.id);
      toast.error(
        `هذا الصنف مسجل بالفعل باسم «${existing?.name ?? cleanedName}» — استخدم حركة مخزون أو تعديل الصنف بدلاً من تكراره.`,
      );
      return;
    }
    const packVal = number(itemDraft.packSizeValue);
    const hasPack = isContainerUnit(itemDraft.usageUnit) && Number.isFinite(packVal) && packVal > 0;
    const result = await invoke('inventory_create_item_v2', {
      _brand_id: brandId, _item_code: itemDraft.code || itemCode(cleanedName), _name: cleanedName, _category: itemDraft.category,
      _purchase_unit: itemDraft.purchaseUnit, _usage_unit: itemDraft.usageUnit, _conversion_factor: conversionFactor,
      _min_stock: number(itemDraft.minStock), _location_name: itemDraft.locationName,
      _opening_quantity: number(itemDraft.openingQuantity), _opening_unit_cost: number(itemDraft.openingCost), _notes: itemDraft.notes,
      _pack_size_value: hasPack ? packVal : null,
      _pack_size_unit: hasPack ? itemDraft.packSizeUnit : null,
    });
    if (result) { toast.success('تم إنشاء الصنف ورصيده الافتتاحي'); reset(); }
  };

  const startEditItem = (item: OperationalInventoryItem) => {
    setEditingItem(item);
    setItemDraft({
      name: item.name, code: item.code, category: item.category, purchaseUnit: item.purchaseUnit,
      usageUnit: item.unit, conversionFactor: String(item.conversionFactor),
      packSizeValue: item.packSizeValue ? String(item.packSizeValue) : '',
      packSizeUnit: (item.packSizeUnit as PackMetricUnit) || 'g',
      minStock: String(item.minStock),
      openingQuantity: '0', openingCost: '0', locationName: item.locationName, notes: item.notes,
    });
    setMode('editItem');
  };

  const updateItem = async () => {
    const conversionFactor = number(itemDraft.conversionFactor);
    if (!editingItem || !itemDraft.name.trim() || !itemDraft.category || !itemDraft.purchaseUnit || !itemDraft.usageUnit
      || !Number.isFinite(conversionFactor) || conversionFactor <= 0
      || !Number.isFinite(number(itemDraft.minStock)) || number(itemDraft.minStock) < 0
      || (itemDraft.purchaseUnit === itemDraft.usageUnit && conversionFactor !== 1)) {
      toast.error('تحقق من الاسم والفئة والوحدات ومعامل التحويل والحد الأدنى');
      return;
    }
    const packVal = number(itemDraft.packSizeValue);
    const hasPack = isContainerUnit(itemDraft.usageUnit) && Number.isFinite(packVal) && packVal > 0;
    const result = await invoke('inventory_update_item', {
      _brand_id: brandId, _item_id: editingItem.id, _item_code: itemDraft.code || editingItem.code,
      _name: itemDraft.name, _category: itemDraft.category, _purchase_unit: itemDraft.purchaseUnit,
      _usage_unit: itemDraft.usageUnit, _conversion_factor: conversionFactor,
      _min_stock: number(itemDraft.minStock), _notes: itemDraft.notes,
      _pack_size_value: hasPack ? packVal : null,
      _pack_size_unit: hasPack ? itemDraft.packSizeUnit : null,
    });
    if (result) { toast.success('تم تحديث بيانات الصنف والوحدات'); reset(); }
  };

  const toggleItemStatus = async (item: OperationalInventoryItem) => {
    const nextStatus = item.status === 'active' ? 'inactive' : 'active';
    const result = await invoke('inventory_set_item_status', { _brand_id: brandId, _item_id: item.id, _status: nextStatus });
    if (result) toast.success(nextStatus === 'inactive' ? 'تمت أرشفة الصنف' : 'تم تفعيل الصنف');
  };

  const createCategory = async () => {
    if (!categoryDraft.nameAr || !categoryDraft.code) { toast.error('اسم الفئة والكود مطلوبان'); return; }
    const { error } = await asSupabaseLooseClient(supabase).from('inventory_categories').insert({ code: categoryDraft.code.trim().toLowerCase(), name_ar: categoryDraft.nameAr, name_en: categoryDraft.nameEn || categoryDraft.nameAr });
    if (error) { toast.error(error.message); return; }
    toast.success('تمت إضافة الفئة'); reset();
  };

  const deleteItem = async (item: OperationalInventoryItem) => {
    if (!window.confirm(`حذف الصنف "${item.name}"؟ لا يمكن حذف صنف مرتبط بحركات أو مستندات سابقة.`)) return;
    const result = await invoke('inventory_delete_item', { _brand_id: brandId, _item_id: item.id });
    if (result) toast.success('تم حذف الصنف');
  };

  const openMergeDialog = (sourceItem: OperationalInventoryItem) => {
    const candidates = items.filter((it) => it.id !== sourceItem.id && it.status === 'active');
    const suggested = matchCatalogItem(
      sourceItem.name,
      candidates.map((it) => ({ id: it.id, name: it.name, sku: it.code })),
    );
    setMergeSourceItem(sourceItem);
    setMergeTargetId(suggested.id || '');
  };

  const confirmMergeItem = async () => {
    if (!mergeSourceItem || !mergeTargetId) {
      toast.error('اختر الصنف الأساسي المراد الدمج فيه');
      return;
    }
    const target = items.find((it) => it.id === mergeTargetId);
    const result = await invoke('inventory_merge_duplicate_item', {
      _brand_id: brandId,
      _source_item_id: mergeSourceItem.id,
      _target_item_id: mergeTargetId,
    });
    if (result) {
      toast.success(
        `تم دمج «${mergeSourceItem.name}» داخل «${target?.name ?? 'الصنف الأساسي'}» وتوحيد الرصيد والسجل بنجاح`,
      );
      setMergeSourceItem(null);
      setMergeTargetId('');
    }
  };

  const postMovement = async () => {
    if (!selectedItem || !line.itemId || !Number.isFinite(number(line.quantity)) || number(line.quantity) <= 0
      || (movementAction === 'deposit' && (!Number.isFinite(number(line.unitCost ?? '')) || number(line.unitCost ?? '') < 0))) {
      toast.error('اختر الصنف وأدخل كمية وتكلفة صحيحتين');
      return;
    }
    if (!requireValidLocations([line.locationName])) return;
    const spec = {
      purchaseUnit: selectedItem.purchaseUnit,
      usageUnit: selectedItem.unit,
      conversionFactor: selectedItem.conversionFactor,
      packSizeValue: selectedItem.packSizeValue,
      packSizeUnit: selectedItem.packSizeUnit,
    };
    const convertedQty = convertWithdrawalToUsageUnit(number(line.quantity), line.inputUnit, spec);
    if (!convertedQty || convertedQty <= 0) {
      toast.error('الوحدة المختارة غير متوافقة مع الصنف');
      return;
    }
    const opt = getCompatibleUnitsForItem(spec).find((o) => o.unit === normalizePurchaseUnit(line.inputUnit));
    const usageUnitCost =
      movementAction === 'deposit'
        ? opt && opt.usageFactor > 0
          ? Math.round((number(line.unitCost || String(selectedItem.averageCost * opt.usageFactor)) / opt.usageFactor) * 100) / 100
          : number(line.unitCost || String(selectedItem.averageCost ?? 0))
        : null;
    const mapping = { deposit: 'purchase_receipt', waste: 'waste' } as const;
    const result = await invoke('inventory_record_manual_movement', {
      _brand_id: brandId, _item_id: line.itemId, _movement_type: mapping[movementAction], _quantity: convertedQty,
      _unit_cost: usageUnitCost,
      _location_name: line.locationName, _notes: line.reason, _batch_no: line.batchNo, _expiry_date: line.expiryDate || null,
    });
    if (result) {
      const value = rpcNumber(result, 'movement_value');
      if (value === null) toast.error('تم تسجيل الحركة لكن تعذر قراءة قيمتها. راجع سجل الحركات.');
      else toast.success(`تم تسجيل ${movementAction === 'deposit' ? 'الإيداع' : 'الهالك'} بقيمة ${formatEGPCurrency(value)}`);
      reset();
    }
  };

  const submitStoreDirectPurchase = async () => {
    const submissionLines = linesForSubmission();
    if (submissionLines.length === 0 || !purchaserName.trim()
      || submissionLines.some((entry) => !Number.isFinite(number(entry.quantity)) || number(entry.quantity) <= 0 || !Number.isFinite(number(entry.unitCost ?? '0')) || number(entry.unitCost ?? '0') < 0)) { toast.error('أدخل اسم المشتري وكمية وسعرًا صحيحين لكل بند'); return; }
    if (!requireValidLocations(submissionLines.map((entry) => entry.locationName))) return;
    const mappedLines = submissionLines.map((entry) => {
      const item = items.find((i) => i.id === entry.itemId);
      const conv = item
        ? convertInvoiceLineToPurchaseUnit(
            number(entry.quantity),
            number(entry.unitCost || '0'),
            entry.inputUnit,
            {
              purchaseUnit: item.purchaseUnit,
              usageUnit: item.unit,
              conversionFactor: item.conversionFactor,
              packSizeValue: item.packSizeValue,
              packSizeUnit: item.packSizeUnit,
            },
          )
        : null;
      return {
        item_id: entry.itemId,
        quantity: conv ? conv.quantity : number(entry.quantity),
        unit_cost: conv ? conv.unitPrice : number(entry.unitCost || '0'),
        location_name: entry.locationName,
        notes: entry.reason,
        batch_no: entry.batchNo,
        expiry_date: entry.expiryDate || null,
      };
    });
    const result = await invoke('inventory_record_store_purchase', { _brand_id: brandId, _supplier_name: supplierName, _purchaser_name: purchaserName, _lines: mappedLines, _notes: notes });
    if (result) { toast.success('تم تسجيل الشراء المباشر وإضافة الكمية فوراً إلى الرصيد المتاح بالمخزن'); reset(); }
  };

  const submitConsolidatedPurchase = async (orderLines: PurchaseOrderLine[], orderSupplier: string, orderNotes: string) => {
    const result = await invoke('inventory_submit_purchase_request', {
      _brand_id: brandId, _supplier_name: orderSupplier,
      _lines: orderLines.map((entry) => ({ item_id: entry.itemId, quantity: number(entry.quantity), unit_cost: number(entry.unitCost || '0'), location_name: entry.locationName, notes: entry.notes })),
      _notes: orderNotes,
    });
    if (result) { toast.success('تم إنشاء أمر الشراء المجمع وإرساله للاعتماد'); reset(); }
  };

  const createPurchaseItem = async (draft: { name: string; code: string; category: string; purchaseUnit: string; usageUnit: string; conversionFactor: string; minStock: string; unitCost: string }) => {
    const result = await invoke('inventory_create_item_v2', {
      _brand_id: brandId, _item_code: draft.code || itemCode(draft.name), _name: draft.name, _category: draft.category,
      _purchase_unit: draft.purchaseUnit, _usage_unit: draft.usageUnit, _conversion_factor: number(draft.conversionFactor),
      _min_stock: number(draft.minStock), _location_name: 'main', _opening_quantity: 0,
      _opening_unit_cost: number(draft.conversionFactor) > 0 ? Math.round((number(draft.unitCost) / number(draft.conversionFactor)) * 100) / 100 : 0,
      _notes: 'أُضيف من أمر شراء مجمع',
    });
    return result ? { id: String(result), code: draft.code || itemCode(draft.name) } : null;
  };

  const postWithdrawal = async () => {
    const submissionLines = linesForSubmission();
    if (submissionLines.length === 0 || submissionLines.some((entry) => !Number.isFinite(number(entry.quantity)) || number(entry.quantity) <= 0)) { toast.error('أدخل كمية موجبة وصحيحة لكل بند'); return; }
    if (!requireValidLocations(submissionLines.map((entry) => entry.locationName))) return;
    const result = await invoke('inventory_post_shared_daily_withdrawal', { _hub_id: hub.id, _consumer_brand_id: brandId, _lines: submissionLines.map((entry) => ({ item_id: entry.itemId, quantity: number(entry.quantity), location_name: entry.locationName, reason: entry.reason || 'تشغيل المطبخ' })), _notes: notes });
    if (result) {
      const value = rpcNumber(result, 'total_value');
      if (value === null) toast.error('تم تسجيل المسحوبات لكن تعذر قراءة إجماليها. راجع سجل المسحوبات.');
      else toast.success(`تم تسجيل مسحوبات اليوم. الإجمالي ${formatEGPCurrency(value)}`);
      reset();
    }
  };

  // Executes the quick-entry plan in order: opening balances for first-time
  // items, the shared withdrawal itself, then waste/count adjustments for any
  // reviewed discrepancies between the sheet and the system balance.
  const submitQuickWithdrawal = async (plan: WithdrawalPlan) => {
    for (const opening of plan.openings) {
      const result = await invoke('inventory_record_manual_movement', {
        _brand_id: brandId, _item_id: opening.itemId, _movement_type: 'purchase_receipt',
        _quantity: opening.quantity, _unit_cost: 0, _location_name: opening.locationName,
        _notes: opening.reason, _batch_no: '', _expiry_date: null,
      });
      if (!result) return false;
    }

    if (plan.withdrawals.length > 0) {
      const result = await invoke('inventory_post_shared_daily_withdrawal', {
        _hub_id: hub.id, _consumer_brand_id: brandId,
        _lines: plan.withdrawals.map((entry) => ({ item_id: entry.itemId, quantity: entry.quantity, location_name: entry.locationName, reason: entry.reason })),
        _notes: plan.notes,
      });
      if (!result) return false;
    }

    for (const waste of plan.waste) {
      const result = await invoke('inventory_record_manual_movement', {
        _brand_id: brandId, _item_id: waste.itemId, _movement_type: 'waste',
        _quantity: waste.quantity, _unit_cost: null, _location_name: waste.locationName,
        _notes: waste.reason, _batch_no: '', _expiry_date: null,
      });
      if (!result) return false;
    }

    for (const count of plan.counts) {
      const result = await invoke('inventory_post_count', {
        _brand_id: brandId, _item_id: count.itemId, _physical_quantity: count.physicalQuantity,
        _location_name: count.locationName, _reason: count.reason,
      });
      if (!result) return false;
    }

    const extras = plan.openings.length + plan.waste.length + plan.counts.length;
    toast.success(extras > 0
      ? `تم تسجيل ${plan.withdrawals.length} سطر سحب مع ${extras} حركة مرتبطة (رصيد أول مدة/هالك/تسوية)`
      : `تم تسجيل ${plan.withdrawals.length} سطر سحب من المخزن`);
    reset();
    return true;
  };

  const postCount = async () => {
    if (!line.itemId || !Number.isFinite(number(line.quantity)) || number(line.quantity) < 0) { toast.error('اختر الصنف وأدخل رصيدًا فعليًا صحيحًا'); return; }
    if (!requireValidLocations([line.locationName])) return;
    const result = await invoke('inventory_post_count', { _brand_id: brandId, _item_id: line.itemId, _physical_quantity: number(line.quantity), _location_name: line.locationName, _reason: line.reason });
    if (result) {
      const variance = rpcNumber(result, 'variance_qty');
      if (variance === null) toast.error('تم إرسال الجرد لكن تعذر قراءة الفرق. راجع سجل الجرد.');
      else toast.success(`تم إرسال الجرد للمراجعة. الفرق المسجل: ${variance}`);
      reset();
    }
  };

  const [countReviewModal, setCountReviewModal] = useState<{ countId: string; approve: boolean; notes: string } | null>(null);

  const reviewCount = async (countId: string, approve: boolean) => {
    setCountReviewModal({ countId, approve, notes: '' });
  };

  const confirmReviewCount = async () => {
    if (!countReviewModal) return;
    const { countId, approve, notes: reviewNotes } = countReviewModal;
    if (!approve && !reviewNotes.trim()) {
      toast.error('يرجى كتابة سبب رفض الجرد');
      return;
    }
    const result = await invoke('inventory_review_count', {
      _count_id: countId,
      _approve: approve,
      _review_notes: approve ? '' : reviewNotes.trim(),
    });
    if (result) {
      toast.success(approve ? 'تم اعتماد الجرد وتطبيق التسوية' : 'تم رفض الجرد');
      setCountReviewModal(null);
    }
  };

  // Generates server-side notifications for low stock, expiring batches,
  // due invoices, and late receipts (one per entity per day).
  const generateAlerts = async () => {
    const result = await invoke('inventory_generate_alerts', { _brand_id: brandId });
    if (result !== null) {
      const created = typeof result === 'number' ? result : 0;
      toast.success(created > 0 ? `تم توليد ${created} تنبيه جديد` : 'لا توجد تنبيهات جديدة حاليًا');
    }
  };

  if (loading || brandsLoading) {
    return (
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-28 w-full rounded-xl" />
          ))}
        </div>
        <Skeleton className="h-72 w-full rounded-xl" />
      </div>
    );
  }

  const pendingReceipts = purchaseRequests.filter((request) => request.status === 'purchased_pending_receipt').length;
  const unreadNotifications = notifications.filter((notification) => !notification.isRead);

  return <div dir="rtl" className={printSheet ? 'space-y-5 print:hidden' : 'space-y-5'}>
    {canManage && (
      <AppLayoutHeaderPortal>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button size="sm" variant="dark" className="text-xs font-semibold gap-1.5" onClick={() => setSheetDialogOpen(true)}>
            <Printer className="h-3.5 w-3.5 text-[#96D43B]" />ورقة مسحوبات
          </Button>
          <Button size="sm" variant="outline" className="text-xs font-semibold gap-1.5" onClick={() => { setWithdrawalInitialMethod('manual'); setMode('withdrawal'); }}>
            <ArrowUpFromLine className="h-3.5 w-3.5 text-[#6FA524]" />سحب من المخزن
          </Button>
          <Button size="sm" variant="outline" className="text-xs font-semibold gap-1.5" onClick={() => setMode('movement')}>
            <Plus className="h-3.5 w-3.5" />حركة مخزون
          </Button>
          <Button size="sm" variant="outline" className="text-xs font-semibold gap-1.5" onClick={() => setMode('directPurchase')}>
            <WalletCards className="h-3.5 w-3.5 text-[#141714]" />شراء مباشر
          </Button>
          <Button size="sm" className="text-xs font-bold gap-1.5" onClick={() => setMode('purchase')}>
            <ShoppingCart className="h-3.5 w-3.5" />طلب شراء
          </Button>
        </div>
      </AppLayoutHeaderPortal>
    )}

    <Card className="p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-2.5">
        <span className="inline-flex items-center rounded-full bg-[#EDF7DC] border border-[#CBE59E] px-3 py-0.5 text-xs font-bold text-[#3F6610] tabular-nums">
          {hub.name} · يخدم {hub.brandIds.length.toLocaleString('en-US')} علامات تجارية
        </span>
        <span className="text-xs text-[#5C635A]">رصيد واحد مشترك للعلامات، مع تسجيل سحب الوجبات المشتركة من المخزن.</span>
        {hub.brandIds.length > 1 && hub.brandIds.map((id) => (
          <Badge key={id} variant="outline" className="text-[11px]">{brands.find((brand) => brand.id === id)?.name ?? 'علامة مرتبطة بالمخزن'}</Badge>
        ))}
      </div>
      {canManage && (
        <Button size="sm" variant="ghost" className="h-9 text-xs font-semibold gap-1.5" onClick={() => void runSubmit(generateAlerts)} disabled={submitting}>
          <AlertTriangle className="h-3.5 w-3.5 text-[#D97706]" />توليد التنبيهات
        </Button>
      )}
    </Card>

    {partialError && <Alert variant="destructive"><AlertTriangle className="h-4 w-4" /><AlertTitle>بعض البيانات غير مكتملة</AlertTitle><AlertDescription>تعذر تحميل بعض القوائم الثانوية ({partialError}). البيانات الأساسية للمخزون ظاهرة بشكل صحيح — أعد تحميل الصفحة لاستكمال الباقي.</AlertDescription></Alert>}

    {offline && <Alert><AlertTriangle className="h-4 w-4" /><AlertTitle>وضع عدم الاتصال</AlertTitle><AlertDescription>يتم عرض آخر نسخة محفوظة من بيانات المخزون{offlineSnapshotAt ? ` (محفوظة في ${new Date(offlineSnapshotAt).toLocaleString('en-US')})` : ''}. لا يمكن تنفيذ عمليات حتى يعود الاتصال.</AlertDescription></Alert>}

    <Sheet open={mode === 'directPurchase'} onOpenChange={(open) => !open && reset()}>
      <SheetContent side="left" className="w-full sm:max-w-lg overflow-y-auto">
        <SheetHeader>
          <SheetTitle>شراء مباشر سجله مدير المخزن</SheetTitle>
          <SheetDescription>تُضاف الكمية فوراً إلى الرصيد المتاح بالمخزن وتُوثق في سجل المشتريات.</SheetDescription>
        </SheetHeader>
        <div className="mt-5 space-y-3">
          <div className="grid gap-3">
            <div className="space-y-1">
              <Label className="text-xs font-semibold">الصنف</Label>
              <select className="h-11 w-full rounded-xl border border-[#DCE0D5] bg-white px-3 text-sm" value={line.itemId} onChange={(event) => { const item = items.find((entry) => entry.id === event.target.value); setLine((current) => ({ ...current, itemId: event.target.value, inputUnit: item?.purchaseUnit || 'kg', unitCost: String(item?.lastPurchasePrice || (item ? item.averageCost * item.conversionFactor : 0)), locationName: item?.locationName || locations[0]?.code || 'main' })); }}>
                <option value="">اختر الصنف</option>
                {items.filter((item) => item.status === 'active').map((item) => <option key={item.id} value={item.id}>{item.name} — {getUnitLabel(item.purchaseUnit)}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-semibold">اسم من قام بالشراء *</Label>
              <Input value={purchaserName} onChange={(event) => setPurchaserName(event.target.value)} />
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">الكمية</Label>
                <Input type="number" min="0" step="0.001" value={line.quantity} onChange={(event) => setLine((current) => ({ ...current, quantity: event.target.value }))} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">الوحدة</Label>
                <select
                  className="h-11 w-full rounded-xl border border-[#DCE0D5] bg-white px-2.5 text-xs font-semibold"
                  value={line.inputUnit || selectedItem?.purchaseUnit || 'kg'}
                  disabled={!selectedItem}
                  onChange={(e) => setLine((current) => ({ ...current, inputUnit: e.target.value }))}
                >
                  {selectedItem ? (
                    getCompatibleUnitsForItem({
                      purchaseUnit: selectedItem.purchaseUnit,
                      usageUnit: selectedItem.unit,
                      conversionFactor: selectedItem.conversionFactor,
                      packSizeValue: selectedItem.packSizeValue,
                      packSizeUnit: selectedItem.packSizeUnit,
                    }).map((opt) => (
                      <option key={opt.unit} value={opt.unit}>
                        {opt.label}
                      </option>
                    ))
                  ) : (
                    <option value="kg">كجم</option>
                  )}
                </select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">سعر الـ {getUnitLabel(line.inputUnit || selectedItem?.purchaseUnit)}</Label>
                <Input type="number" min="0" step="0.01" value={line.unitCost} onChange={(event) => setLine((current) => ({ ...current, unitCost: event.target.value }))} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">الموقع</Label>
                <LocationSelect locations={locations} value={line.locationName} onChange={(value) => setLine((current) => ({ ...current, locationName: value }))} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">رقم الدفعة</Label>
                <Input value={line.batchNo} onChange={(event) => setLine((current) => ({ ...current, batchNo: event.target.value }))} />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-semibold">المورد</Label>
              <Input value={supplierName} onChange={(event) => setSupplierName(event.target.value)} />
            </div>
          </div>
          <Textarea value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="ملاحظات اختيارية" />
          <div className="flex gap-2 pt-2">
            <Button className="flex-1" onClick={() => void runSubmit(submitStoreDirectPurchase)} disabled={submitting}>
              {submitting ? <Loader2 className="ml-2 h-4 w-4 animate-spin" /> : <WalletCards className="ml-2 h-4 w-4" />}تسجيل الشراء
            </Button>
            <Button variant="outline" onClick={reset} disabled={submitting}>إلغاء</Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>

    {pendingReceipts > 0 && (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-[#C7DBFE] bg-[#EEF4FF] p-4 text-sm">
        <div className="space-y-0.5">
          <div className="font-bold text-[#1D4ED8]">
            يوجد {pendingReceipts.toLocaleString('en-US')} شحنة مشتريات بانتظار اعتماد الاستلام في المخزن
          </div>
          <p className="text-xs text-[#1D4ED8]/85">
            الشحنات الآجلة الاستلام لا تدخل في «المتاح / الرصيد» إلا بعد تأكيد استلامها بالمخزن.
          </p>
        </div>
        {canManage && activeTab !== 'activity' && (
          <Button
            size="sm"
            variant="dark"
            className="font-bold text-xs"
            onClick={() => setActiveTab('activity')}
          >
            مراجعة واستلام الشحنات الآن
          </Button>
        )}
      </div>
    )}

    <Tabs value={activeTab} onValueChange={setActiveTab} dir="rtl" className="space-y-4">
      <div className="overflow-x-auto pb-1">
        <TabsList className="inline-flex h-auto min-w-full sm:min-w-0 justify-start gap-1 rounded-xl bg-[#EAECE4] p-1">
          <TabsTrigger value="overview" className="rounded-lg text-xs font-semibold">نظرة عامة</TabsTrigger>
          <TabsTrigger value="items" className="rounded-lg text-xs font-semibold tabular-nums">الأصناف ({items.length.toLocaleString('en-US')})</TabsTrigger>
          <TabsTrigger value="activity" className="rounded-lg text-xs font-semibold gap-1.5">
            <span>الحركات والجرد</span>
            {pendingReceipts > 0 && (
              <span className="rounded-full bg-[#82BD2F] text-[#141714] text-[10px] font-extrabold px-2 py-0.5 tabular-nums">{pendingReceipts}</span>
            )}
          </TabsTrigger>
          <TabsTrigger value="fefo" className="rounded-lg text-xs font-semibold">الصلاحية (FEFO)</TabsTrigger>
          <TabsTrigger value="reports" className="rounded-lg text-xs font-semibold">التقارير</TabsTrigger>
          <TabsTrigger value="audit" className="rounded-lg text-xs font-semibold">سجل التدقيق</TabsTrigger>
        </TabsList>
      </div>
    <TabsContent value="overview" className="space-y-4">
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4 items-stretch">
      <SummaryCard title="أصناف نشطة" value={items.filter((item) => item.status === 'active').length.toLocaleString('en-US')} detail="كتالوج المخزن الموحد" />
      <SummaryCard title="تحتاج إعادة طلب" value={lowStockCount.toLocaleString('en-US')} detail="وصلت إلى حد إعادة الطلب" emphasis={lowStockCount > 0} />
      <SummaryCard title="قيمة الرصيد" value={formatEGPCurrency(inventoryValue)} detail="إجمالي الرصيد × متوسط التكلفة" featured />
      <SummaryCard title="صرف اليوم" value={formatEGPCurrency(todayWithdrawalValue)} detail={`${pendingReceipts.toLocaleString('en-US')} مشتريات تنتظر الاستلام`} />
    </div>

    <PurchaseReceiptPanel brandId={brandId} canManage={canManage} />

    {unreadNotifications.length > 0 && (
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-xl font-bold">إشعارات مدير المخزن وتفاصيل المشتريات</h2>
            <p className="text-sm text-muted-foreground">
              تفاصيل الأصناف المستلمة والكميات والأسعار والمورد لكل شحنة مشتريات.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="destructive">{unreadNotifications.length} جديد</Badge>
            {unreadNotifications.length > 1 && (
              <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => void markAllNotificationsRead()}>
                تأكيد قراءة الكل
              </Button>
            )}
          </div>
        </div>
        <div className="grid gap-3">
          {unreadNotifications.map((notification) => {
            const linkedRequest = notification.referenceId
              ? purchaseRequestById.get(notification.referenceId)
              : undefined;
            return (
              <WarehouseNotificationCard
                key={notification.id}
                notification={notification}
                linkedRequest={linkedRequest}
                categoryNameByCode={categoryNameByCode}
                onMarkRead={() => void markNotificationRead(notification.id)}
                onOpenInvoice={(path) => void openInvoiceAttachment(path)}
                onJumpToReceipt={() => setActiveTab('activity')}
              />
            );
          })}
        </div>
      </section>
    )}

    {canManage && countApprovals.length > 0 && <section><div className="mb-3 flex items-center justify-between"><div><h2 className="text-xl font-bold">جرد بانتظار اعتماد مستقل</h2><p className="text-sm text-muted-foreground">لا تتغير الأرصدة إلا بعد اعتماد مستخدم مختلف عن مُعدّ الجرد، ويُطلب إعادة العد إذا تحرك المخزون بعده.</p></div><Badge variant="secondary">{countApprovals.length}</Badge></div><div className="grid gap-3">{countApprovals.map((count) => <Card key={count.id} className="border-primary/20"><CardContent className="space-y-3 p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div><strong>{count.countNo}</strong><p className="text-sm text-muted-foreground">أُعد بواسطة {count.countedBy === user?.id ? 'أنت' : count.countedBy || 'مستخدم غير معروف'} — {new Date(count.countedAt).toLocaleString('en-US')}</p>{count.notes && <p className="text-sm">{count.notes}</p>}</div><div className="flex gap-2"><Button size="sm" onClick={() => void runSubmit(() => reviewCount(count.id, true))} disabled={submitting || count.countedBy === user?.id}><Check className="ml-1 h-4 w-4" />اعتماد</Button><Button size="sm" variant="outline" className="text-destructive" onClick={() => void runSubmit(() => reviewCount(count.id, false))} disabled={submitting || count.countedBy === user?.id}><X className="ml-1 h-4 w-4" />رفض</Button></div></div><div className="overflow-x-auto"><table className="w-full min-w-[36rem] text-sm"><thead><tr className="border-b text-right text-muted-foreground"><th className="p-2">الصنف</th><th className="p-2">الموقع</th><th className="p-2">الرصيد الدفتري</th><th className="p-2">الفعلي</th><th className="p-2">الفرق</th></tr></thead><tbody>{count.lines.map((entry) => <tr key={entry.id} className="border-b last:border-0"><td className="p-2">{entry.itemName}</td><td className="p-2">{entry.locationName}</td><td className="p-2">{entry.bookQuantity}</td><td className="p-2">{entry.physicalQuantity}</td><td className="p-2 font-semibold">{entry.variance > 0 ? '+' : ''}{entry.variance}</td></tr>)}</tbody></table></div></CardContent></Card>)}</div></section>}

    {alerts.length > 0 && <Alert className="rounded-[20px] border-[#F5D08A] border-r-[3px] border-r-[#D97706] bg-[#FEF7E6] text-[#9A5B04] [&>svg]:text-[#D97706]"><AlertTriangle className="h-4 w-4" /><AlertTitle>تنبيهات المخزون</AlertTitle><AlertDescription>{alerts.slice(0, 4).map((alert) => <p key={alert.id}>{alert.title}: {alert.description}</p>)}</AlertDescription></Alert>}
    </TabsContent>

    <TabsContent value="items" className="space-y-4">
    <div className="flex flex-col gap-3 rounded-[20px] border border-[#E5E7DF] bg-white p-4 sm:flex-row sm:items-center sm:justify-between shadow-[0_2px_12px_rgba(20,23,20,0.03)]">
      <div className="relative w-full sm:max-w-sm"><Search className="absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8A9287]" /><Input className="pr-10" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="ابحث باسم الصنف أو الكود" aria-label="بحث الأصناف" /></div>
      <BarcodeInput onScan={(code) => setQuery(code)} placeholder="امسح الباركود لاختيار الصنف" />
      <div className="flex flex-wrap gap-2"><select aria-label="تصفية حسب الفئة" className="h-11 rounded-xl border border-[#DCE0D5] bg-white px-3.5 text-sm" value={category} onChange={(event) => setCategory(event.target.value)}><option value="all">كل الفئات</option>{categories.map((entry) => <option key={entry.id} value={entry.code}>{entry.name_ar}</option>)}</select>{canManage && <><Button variant="dark" onClick={() => setSheetDialogOpen(true)}><Printer className="ml-1.5 h-4 w-4 text-[#96D43B]" />ورقة مسحوبات</Button><Button variant="outline" onClick={() => setMode('category')}><Plus className="ml-1.5 h-4 w-4" />فئة جديدة</Button><Button onClick={() => setMode('item')}><PackagePlus className="ml-1.5 h-4 w-4" />إضافة صنف</Button></>}</div>
    </div>
    <Card className="overflow-hidden">
      <div className="overflow-x-auto"><table className="w-full min-w-[800px] text-sm">
        <thead className="bg-[#F7F8F4] text-right text-[12px] font-bold text-[#5C635A] border-b border-[#E5E7DF]"><tr><th className="px-4 py-3.5">الصنف</th><th className="px-4 py-3.5">المتاح / الرصيد</th><th className="px-4 py-3.5">حد الطلب</th><th className="px-4 py-3.5">متوسط التكلفة</th><th className="px-4 py-3.5">الحالة</th><th className="px-4 py-3.5">الإجراءات</th></tr></thead>
        <tbody>{visibleItems.map((item) => {
          const low = item.status === 'active' && item.minStock > 0 && item.availableQuantity <= item.minStock;
          const unitSpec = {
            purchaseUnit: item.purchaseUnit,
            usageUnit: item.unit,
            conversionFactor: item.conversionFactor,
            packSizeValue: item.packSizeValue,
            packSizeUnit: item.packSizeUnit,
          };
          const eqHint = formatEquivalentStockHint(item.availableQuantity, unitSpec);
          const unitSpecSummary = formatItemUnitSummary(unitSpec);
          return <tr key={item.id} className="border-b border-[#EFF1EB] last:border-0 transition-colors hover:bg-[#F7FBF0]">
            <td className="px-4 py-3.5">
              <div className="font-bold text-[#141714]">{item.name}</div>
              <div className="text-xs text-[#5C635A]">
                {item.code} · {categories.find((entry) => entry.code === item.category)?.name_ar ?? item.category}
                {unitSpecSummary ? ` · ${unitSpecSummary}` : ''}
              </div>
            </td>
            <td className="px-4 py-3.5">
              <div className="font-bold text-[#141714] tabular-nums">{item.availableQuantity} {getUnitLabel(item.unit)}</div>
              <div className="text-xs text-[#5C635A] tabular-nums">
                {eqHint ? `يعادل ${eqHint} · ` : ''}محجوز {item.reservedQuantity}
              </div>
            </td>
            <td className="px-4 py-3.5 tabular-nums text-[#5C635A]">{item.minStock} {getUnitLabel(item.unit)}</td><td className="px-4 py-3.5 tabular-nums font-bold text-[#141714]">{formatEGPCurrency(item.averageCost)} <span className="text-xs font-normal text-[#5C635A]">/ {getUnitLabel(item.unit)}</span></td>
            <td className="px-4 py-3.5"><Badge variant={item.status === 'inactive' ? 'outline' : low ? 'destructive' : 'success'}>{item.status === 'inactive' ? 'مؤرشف' : low ? 'إعادة طلب' : 'متاح'}</Badge></td>
            <td className="px-4 py-3.5"><div className="flex items-center gap-1">{canManage && <>
              <Button size="icon" variant="ghost" aria-label={`تعديل ${item.name}`} title="تعديل" onClick={() => startEditItem(item)}><Pencil className="h-4 w-4" /></Button>
              <Button size="icon" variant="ghost" aria-label={`سحب ${item.name} من المخزن`} title="سحب من المخزن" onClick={() => { setLine({ itemId: item.id, quantity: '', unitCost: '', locationName: item.locationName, reason: '', batchNo: '', expiryDate: '' }); setMode('withdrawal'); }}><ArrowUpFromLine className="h-4 w-4" /></Button>
              <Button size="icon" variant="ghost" aria-label={`طلب ${item.name}`} title="طلب شراء" onClick={() => startPurchaseRequest(item)}><ShoppingCart className="h-4 w-4" /></Button>
              <Button size="icon" variant="ghost" aria-label={`جرد ${item.name}`} title="بدء جرد" onClick={() => { const balance = item.balances.find((entry) => entry.locationName === item.locationName); setLine({ itemId: item.id, quantity: String(balance?.onHand ?? item.onHand), unitCost: '', locationName: item.locationName, reason: '', batchNo: '', expiryDate: '' }); setMode('count'); }}><ClipboardCheck className="h-4 w-4" /></Button>
              <Button size="icon" variant="ghost" aria-label={`دمج ${item.name} مع صنف آخر`} title="دمج صنف مكرر مع صنف أساسي" disabled={submitting} onClick={() => openMergeDialog(item)}><GitMerge className="h-4 w-4 text-[#1D4ED8]" /></Button>
              <Button size="icon" variant="ghost" aria-label={`${item.status === 'active' ? 'أرشفة' : 'تفعيل'} ${item.name}`} title={item.status === 'active' ? 'أرشفة' : 'تفعيل'} disabled={submitting} onClick={() => void runSubmit(() => toggleItemStatus(item))}><span className="text-xs">{item.status === 'active' ? 'أر' : 'فع'}</span></Button>
              <Button size="icon" variant="ghost" className="text-[#B42318] hover:bg-[#FDF0EF] hover:text-[#B42318]" aria-label={`حذف ${item.name}`} title="حذف" disabled={submitting} onClick={() => void runSubmit(() => deleteItem(item))}><Trash2 className="h-4 w-4" /></Button>
            </>}</div></td>
          </tr>;
        })}</tbody>
      </table></div>
      {visibleItems.length === 0 && <div className="p-10 text-center"><p className="font-bold text-[#141714]">لا توجد أصناف مطابقة</p><p className="mt-1 text-sm text-[#5C635A]">غيّر البحث أو الفئة، أو أضف صنفًا جديدًا.</p></div>}
      <div className="border-t border-[#EFF1EB] bg-[#FAFAF7] px-4 py-2.5 text-xs text-[#5C635A]">عرض {visibleItems.length} من {items.length} صنف في المخزن المركزي</div>
    </Card>

    </TabsContent>

    <TabsContent value="activity" className="space-y-4">
    {itemRequests.length > 0 && <section><h2 className="mb-3 text-xl font-bold">أصناف جديدة بانتظار قبول مدير المخزن</h2><div className="grid gap-3">{itemRequests.map((request) => <Card key={request.id}><CardContent className="flex flex-col gap-3 p-4 md:flex-row md:items-center md:justify-between"><div><strong>{request.itemName}{request.productBrand ? ` — ${request.productBrand}` : ''}</strong><p className="text-sm text-muted-foreground">{request.itemCode} • {request.unit} • حد أدنى {request.minStock}</p></div>{canManage && <div className="flex gap-2"><Button onClick={() => void runSubmit(() => invoke('inventory_review_item_request', { _request_id: request.id, _approve: true, _review_notes: '' }).then(() => undefined))} disabled={submitting}>قبول وإضافة الصنف</Button><Button variant="outline" onClick={() => void runSubmit(() => invoke('inventory_review_item_request', { _request_id: request.id, _approve: false, _review_notes: 'مرفوض من مدير المخزن' }).then(() => undefined))} disabled={submitting}>رفض</Button></div>}</CardContent></Card>)}</div></section>}

    <PurchaseReceiptPanel brandId={brandId} canManage={canManage} />

    {purchaseRequests.filter((r) => r.status === 'approved' && r.lines.length > 0).length > 0 && (
      <Card>
        <CardHeader>
          <CardTitle className="text-base">سجل المشتريات المستلمة والمودعة بالمخزن</CardTitle>
          <CardDescription>بيان كامل بالأصناف والكميات والأسعار التي دخلت رصيد المخزن المركزي.</CardDescription>
        </CardHeader>
        <CardContent className="divide-y divide-[#EFF1EB] p-0">
          {purchaseRequests
            .filter((r) => r.status === 'approved' && r.lines.length > 0)
            .slice(0, 15)
            .map((req) => (
              <div key={req.id} className="space-y-2.5 p-4 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="tabular-nums">{req.requestNo}</strong>
                    <Badge variant="success" className="text-xs">
                      تم الإيداع بالمخزن
                    </Badge>
                    <span className="text-xs text-[#5C635A]">
                      المورد: <strong className="text-[#141714]">{req.supplierName || 'مشتريات نقدية'}</strong>
                    </span>
                    {req.purchaserName && (
                      <span className="text-xs text-[#5C635A]">
                        · المشتري: <strong className="text-[#141714]">{req.purchaserName}</strong>
                      </span>
                    )}
                    {req.invoiceNumber && (
                      <span className="text-xs text-[#5C635A] tabular-nums">
                        · فاتورة #{req.invoiceNumber}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-extrabold text-[#3F6610] tabular-nums">
                      الإجمالي: {formatEGPCurrency(req.totalAmount ?? 0)}
                    </span>
                    {req.invoiceStoragePath && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 gap-1 text-xs"
                        onClick={() => void openInvoiceAttachment(req.invoiceStoragePath!)}
                      >
                        <FileText className="h-3 w-3" />
                        الفاتورة
                      </Button>
                    )}
                  </div>
                </div>
                <PurchaseRequestItemsTable request={req} categoryNameByCode={categoryNameByCode} />
              </div>
            ))}
        </CardContent>
      </Card>
    )}

    <Card><CardHeader><CardTitle className="text-base">سحوبات المخزن</CardTitle><CardDescription>السحب للوجبات المشتركة يُخصم من الرصيد المركزي دون نسبته لعلامة بعينها.</CardDescription></CardHeader><CardContent className="divide-y p-0">{withdrawals.length === 0 ? <p className="p-5 text-sm text-muted-foreground">لا توجد مسحوبات مسجلة.</p> : withdrawals.slice(0, 15).map((withdrawal) => <div key={withdrawal.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"><div><strong>{withdrawal.withdrawalNo}</strong><span className="mx-2 text-muted-foreground">{withdrawal.isShared ? 'سحب مشترك' : brands.find((brand) => brand.id === withdrawal.brandId)?.name ?? 'علامة مرتبطة بالمخزن'}</span><p className="text-xs text-muted-foreground">{withdrawal.withdrawalDate} · {withdrawal.lines.length} أصناف</p></div><span className="font-medium tabular-nums">{formatEGPCurrency(withdrawal.totalValue)}</span></div>)}</CardContent></Card>

    {movements.length > 0 && <section><h2 className="mb-3 text-xl font-bold">آخر الحركات</h2><Card><CardContent className="divide-y p-0">{movements.map((movement) => <div key={movement.id} className="flex items-center justify-between p-3 text-sm"><span><strong>{movement.itemName}</strong> — {movement.type} — {movement.quantity}</span><span>{formatEGPCurrency(movement.value)}</span></div>)}</CardContent></Card>{hasMoreMovements && <Button variant="outline" className="mt-3" onClick={loadMoreMovements}>تحميل حركات أقدم</Button>}</section>}

    </TabsContent>

    <TabsContent value="fefo" className="space-y-4">
      <FefoPanel batches={batches} items={items} onRecordWaste={(batch) => {
        setMovementAction('waste');
        setLine({ itemId: batch.itemId, quantity: String(Math.max(batch.quantityOnHand - batch.reservedQuantity, 0)), unitCost: '', locationName: batch.locationName, reason: `هالك دفعة ${batch.batchNo} منتهية الصلاحية`, batchNo: batch.batchNo, expiryDate: batch.expiryDate ?? '' });
        setMode('movement');
      }} />
    </TabsContent>

    <TabsContent value="reports" className="space-y-4">
      <InventoryReports items={items} movements={movements} withdrawals={withdrawals} batches={batches} />
    </TabsContent>

    <TabsContent value="audit" className="space-y-4">
      <InventoryAuditLog brandId={brandId} />
    </TabsContent>
    </Tabs>

    <Dialog open={mode !== null && mode !== 'directPurchase'} onOpenChange={(open) => !open && reset()}><DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto"><DialogHeader><DialogTitle>{mode === 'item' ? 'إضافة صنف جديد' : mode === 'editItem' ? 'تعديل بيانات الصنف' : mode === 'category' ? 'إضافة فئة' : mode === 'purchase' ? 'طلب شراء للمخزن المركزي' : mode === 'withdrawal' ? 'سحب من المخزن' : mode === 'count' ? 'إرسال جرد للمراجعة' : movementAction === 'deposit' ? 'إيداع في المخزون' : 'تسجيل هالك'}</DialogTitle><DialogDescription>{mode === 'purchase' ? 'لا يتغير الرصيد حتى يتم الاستلام الفعلي.' : mode === 'count' ? 'سيُحفظ الجرد للمراجعة ولا يتغير الرصيد قبل اعتماده من مستخدم آخر.' : mode === 'withdrawal' ? 'يُخصم السحب من المخزن المركزي دون تحديد علامة، لأنه قد يُستخدم في وجبات مشتركة.' : 'هذا المخزن يخدم العلامات المرتبطة به دون فصل الأرصدة.'}</DialogDescription></DialogHeader>
      {(mode === 'item' || mode === 'editItem') && <ItemForm draft={itemDraft} setDraft={setItemDraft} existingItems={items} editingItemId={editingItem?.id} categories={categories} locations={locations} allowOpeningStock={mode === 'item'} onSave={() => void runSubmit(mode === 'item' ? createItem : updateItem)} submitting={submitting} />}
      {mode === 'category' && <div className="space-y-3"><Field label="اسم الفئة بالعربية" value={categoryDraft.nameAr} onChange={(value) => setCategoryDraft((current) => ({ ...current, nameAr: value }))} /><Field label="الكود (إنجليزي بلا مسافات)" value={categoryDraft.code} onChange={(value) => setCategoryDraft((current) => ({ ...current, code: value }))} /><Field label="الاسم بالإنجليزية" value={categoryDraft.nameEn} onChange={(value) => setCategoryDraft((current) => ({ ...current, nameEn: value }))} /><Button className="w-full" onClick={() => void runSubmit(createCategory)} disabled={submitting}>{submitting ? <Loader2 className="ml-2 h-4 w-4 animate-spin" /> : null}حفظ الفئة</Button></div>}
      {mode === 'movement' && <div className="space-y-3"><div className="space-y-1"><Label htmlFor="movement-action">نوع الحركة</Label><select id="movement-action" className="h-10 w-full rounded-md border bg-background px-3" value={movementAction} onChange={(event) => { if (event.target.value === 'deposit' || event.target.value === 'waste') setMovementAction(event.target.value); }}><option value="deposit">إضافة رصيد</option><option value="waste">تسجيل هالك</option></select></div><LineEditor items={items} locations={locations} line={line} setLine={setLine} showCost={movementAction === 'deposit'} /><Button className="w-full" onClick={() => void runSubmit(postMovement)} disabled={submitting}>{submitting ? <Loader2 className="ml-2 h-4 w-4 animate-spin" /> : null}{movementAction === 'deposit' ? 'تأكيد الإيداع' : 'تأكيد الهالك'}</Button></div>}
      {mode === 'count' && <div className="space-y-3"><LineEditor items={items} locations={locations} line={line} setLine={setLine} quantityLabel="الرصيد الفعلي بعد الجرد" /><Button className="w-full" onClick={() => void runSubmit(postCount)} disabled={submitting}>{submitting ? <Loader2 className="ml-2 h-4 w-4 animate-spin" /> : <ClipboardCheck className="ml-2 h-4 w-4" />}إرسال للمراجعة</Button></div>}
      {mode === 'withdrawal' && <WithdrawalQuickEntry items={items} locations={locations} defaultLocation={locations[0]?.code ?? 'main'} submitting={submitting} initialMethod={withdrawalInitialMethod} onOpenPrintSheet={() => setSheetDialogOpen(true)} onSubmit={submitQuickWithdrawal} onCancel={reset} />}
      {mode === 'purchase' && <PurchaseOrderBuilder items={items} categories={categories} locations={locations} initialItemId={purchaseItemId} onSubmit={(orderLines, orderSupplier, orderNotes) => runSubmit(() => submitConsolidatedPurchase(orderLines, orderSupplier, orderNotes))} onCreateNewItem={createPurchaseItem} />}
    </DialogContent></Dialog>
    {printSheet && <WithdrawalSheetPrintSheet hubName={hub.name} items={items} categories={categories} />}
    <WithdrawalSheetDialog
      open={sheetDialogOpen}
      onOpenChange={setSheetDialogOpen}
      hubName={hub.name}
      items={items}
      categories={categories}
    />
    <Dialog open={mergeSourceItem !== null} onOpenChange={(open) => { if (!open) { setMergeSourceItem(null); setMergeTargetId(''); } }}>
      <DialogContent className="max-w-md" dir="rtl">
        <DialogHeader>
          <DialogTitle>دمج صنف مكرر في صنف أساسي</DialogTitle>
          <DialogDescription>
            سيتم نقل رصيد ودفعات وفواتير وحركات «{mergeSourceItem?.name}» بالكامل إلى الصنف الأساسي مع حساب متوسط التكلفة المرجح وحذف الاسم المكرر.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2 py-2">
          <Label>اختر الصنف الأساسي الذي سيبقى في المخزون</Label>
          <select
            className="h-10 w-full rounded-md border bg-background px-3 text-sm"
            value={mergeTargetId}
            onChange={(e) => setMergeTargetId(e.target.value)}
          >
            <option value="">— اختر الصنف الأساسي —</option>
            {items
              .filter((it) => it.id !== mergeSourceItem?.id && it.status === 'active')
              .map((it) => (
                <option key={it.id} value={it.id}>
                  {it.name} — (المتاح: {it.availableQuantity} {it.unit})
                </option>
              ))}
          </select>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => { setMergeSourceItem(null); setMergeTargetId(''); }} disabled={submitting}>
            إلغاء
          </Button>
          <Button
            onClick={() => void runSubmit(confirmMergeItem)}
            disabled={submitting || !mergeTargetId}
          >
            {submitting ? <Loader2 className="ml-2 h-4 w-4 animate-spin" /> : <GitMerge className="ml-2 h-4 w-4" />}
            تأكيد الدمج وتوحيد الرصيد
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <Dialog open={countReviewModal !== null} onOpenChange={(open) => !open && setCountReviewModal(null)}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{countReviewModal?.approve ? 'تأكيد اعتماد الجرد' : 'رفض الجرد المسجل'}</DialogTitle>
          <DialogDescription>
            {countReviewModal?.approve
              ? 'سيتم تطبيق فروق الجرد مباشرةً على الأرصدة والدفعات في المخزن المركزي.'
              : 'أدخل سبب رفض الجرد لإشعار مُعدّ الجرد وإعادة المراجعة.'}
          </DialogDescription>
        </DialogHeader>
        {!countReviewModal?.approve && (
          <Textarea
            value={countReviewModal?.notes ?? ''}
            onChange={(e) => setCountReviewModal((prev) => (prev ? { ...prev, notes: e.target.value } : null))}
            placeholder="اكتب سبب رفض الجرد..."
            rows={3}
          />
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => setCountReviewModal(null)} disabled={submitting}>
            إلغاء
          </Button>
          <Button
            variant={countReviewModal?.approve ? 'default' : 'destructive'}
            onClick={() => void runSubmit(confirmReviewCount)}
            disabled={submitting}
          >
            {submitting ? <Loader2 className="ml-2 h-4 w-4 animate-spin" /> : null}
            {countReviewModal?.approve ? 'اعتماد وتطبيق التسوية' : 'تأكيد الرفض'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>;
}

function SummaryCard({ title, value, detail, emphasis = false, featured = false }: { title: string; value: string; detail: string; emphasis?: boolean; featured?: boolean }) {
  if (featured) {
    return (
      <Card className="p-5 sm:p-6 flex flex-col justify-between h-full bg-[#1B2E16] border-[#4E7D1E] text-white">
        <p className="text-[13px] font-semibold text-[#A7B0A4]">{title}</p>
        <p className="text-[28px] leading-tight font-extrabold tabular-nums tracking-tight my-2 text-[#96D43B]">{value}</p>
        <p className="text-[11px] text-[#A7B0A4]">{detail}</p>
      </Card>
    );
  }
  return (
    <Card className={`p-5 sm:p-6 flex flex-col justify-between h-full ${emphasis ? 'border-[#F5D08A] border-r-[3px] border-r-[#D97706] bg-[#FEF7E6]' : ''}`}>
      <p className={`text-[13px] font-semibold ${emphasis ? 'text-[#9A5B04]' : 'text-[#5C635A]'}`}>{title}</p>
      <p className={`text-[28px] leading-tight font-extrabold tabular-nums tracking-tight my-2 ${emphasis ? 'text-[#9A5B04]' : 'text-[#141714]'}`}>{value}</p>
      <p className={`text-[11px] ${emphasis ? 'text-[#9A5B04]/90' : 'text-[#8A9287]'}`}>{detail}</p>
    </Card>
  );
}
function Field({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) { return <div className="space-y-1"><Label>{label}</Label><Input value={value} onChange={(event) => onChange(event.target.value)} /></div>; }
function LineEditor({ items, locations, line, setLine, showCost = false, quantityLabel = 'الكمية' }: { items: OperationalInventoryItem[]; locations: { code: string; name: string }[]; line: DraftLine; setLine: React.Dispatch<React.SetStateAction<DraftLine>>; showCost?: boolean; quantityLabel?: string }) {
  const selectedItem = items.find((item) => item.id === line.itemId);
  const unitOptions = selectedItem
    ? getCompatibleUnitsForItem({
        purchaseUnit: selectedItem.purchaseUnit,
        usageUnit: selectedItem.unit,
        conversionFactor: selectedItem.conversionFactor,
        packSizeValue: selectedItem.packSizeValue,
        packSizeUnit: selectedItem.packSizeUnit,
      })
    : [];
  const activeUnit = line.inputUnit || selectedItem?.unit || 'kg';
  return <div className="grid gap-3 sm:grid-cols-2">
    <div className="space-y-1"><Label>الصنف</Label><select className="h-10 w-full rounded-md border bg-background px-3" value={line.itemId} onChange={(event) => { const item = items.find((entry) => entry.id === event.target.value); setLine((current) => ({ ...current, itemId: event.target.value, inputUnit: item?.unit ?? 'kg', locationName: item?.locationName ?? locations[0]?.code ?? 'main', unitCost: String(item?.averageCost ?? '') })); }}><option value="">اختر الصنف</option>{items.filter((item) => item.status === 'active').map((item) => <option key={item.id} value={item.id}>{item.name} — المتاح {item.availableQuantity} {getUnitLabel(item.unit)}</option>)}</select></div>
    <div className="space-y-1">
      <Label>{quantityLabel} والوحدة</Label>
      <div className="flex gap-1.5">
        <Input type="number" min="0" step="0.001" className="min-w-0 flex-1" value={line.quantity} onChange={(event) => setLine((current) => ({ ...current, quantity: event.target.value }))} />
        {quantityLabel === 'الكمية' && (
          <select
            aria-label="وحدة الحركة"
            className="h-10 w-32 shrink-0 rounded-md border bg-background px-2 text-xs font-semibold"
            value={activeUnit}
            disabled={!selectedItem}
            onChange={(e) => setLine((current) => ({ ...current, inputUnit: e.target.value }))}
          >
            {unitOptions.length > 0 ? (
              unitOptions.map((opt) => (
                <option key={opt.unit} value={opt.unit}>
                  {opt.label}
                </option>
              ))
            ) : (
              <option value={activeUnit}>{getUnitLabel(activeUnit)}</option>
            )}
          </select>
        )}
      </div>
    </div>
    {showCost && <>
      <div className="space-y-1"><Label>تكلفة الـ {getUnitLabel(activeUnit)}</Label><Input type="number" min="0" step="0.01" value={line.unitCost} onChange={(event) => setLine((current) => ({ ...current, unitCost: event.target.value }))} /></div>
      <div className="space-y-1"><Label>رقم الدفعة</Label><Input value={line.batchNo} placeholder="اختياري" onChange={(event) => setLine((current) => ({ ...current, batchNo: event.target.value }))} /></div>
      <div className="space-y-1"><Label>تاريخ الصلاحية</Label><Input type="date" value={line.expiryDate} onChange={(event) => setLine((current) => ({ ...current, expiryDate: event.target.value }))} /></div>
    </>}
    <div className="space-y-1"><Label>الموقع</Label><LocationSelect locations={locations} value={line.locationName} onChange={(value) => setLine((current) => ({ ...current, locationName: value }))} /></div>
    <div className="space-y-1 sm:col-span-2"><Label>السبب / الملاحظات</Label><Input value={line.reason} onChange={(event) => setLine((current) => ({ ...current, reason: event.target.value }))} /></div>
  </div>;
}
function ItemForm({ draft, setDraft, existingItems = [], editingItemId, categories, locations, allowOpeningStock, onSave, submitting = false }: { draft: ItemDraft; setDraft: React.Dispatch<React.SetStateAction<ItemDraft>>; existingItems?: OperationalInventoryItem[]; editingItemId?: string; categories: { code: string; name_ar: string }[]; locations: { code: string; name: string }[]; allowOpeningStock: boolean; onSave: () => void; submitting?: boolean }) {
  const [categoryManuallySet, setCategoryManuallySet] = useState(Boolean(editingItemId));
  const update = (key: keyof ItemDraft, value: string) => setDraft((current) => ({ ...current, [key]: value }));
  const handleNameChange = (value: string) => {
    setDraft((current) => {
      const next = { ...current, name: value };
      if (!editingItemId && !categoryManuallySet) {
        const inferred = inferSmartItemCategory(value, categories);
        if (categories.some((c) => c.code === inferred)) {
          next.category = inferred;
        }
      }
      return next;
    });
  };
  const duplicateCandidate = useMemo(() => {
    if ( draft.name.trim().length < 2) return null;
    const pool = existingItems
      .filter((it) => it.id !== editingItemId)
      .map((it) => ({ id: it.id, name: it.name, sku: it.code }));
    const res = matchCatalogItem(draft.name, pool);
    if (!res.id || res.confidence < 0.75) return null;
    return existingItems.find((it) => it.id === res.id) ?? null;
  }, [draft.name, editingItemId, existingItems]);
  const updateUnit = (key: 'purchaseUnit' | 'usageUnit', value: string) => setDraft((current) => {
    const purchaseUnit = key === 'purchaseUnit' ? value : current.purchaseUnit;
    const usageUnit = key === 'usageUnit' ? value : current.usageUnit;
    const autoFactor = autoConversionFactorBetweenUnits(purchaseUnit, usageUnit);
    return {
      ...current,
      [key]: value,
      conversionFactor:
        autoFactor !== null
          ? String(autoFactor)
          : current.purchaseUnit === current.usageUnit
            ? ''
            : current.conversionFactor,
    };
  });

  const liveUnitSummary = formatItemUnitSummary({
    purchaseUnit: draft.purchaseUnit,
    usageUnit: draft.usageUnit,
    conversionFactor: number(draft.conversionFactor) || 1,
    packSizeValue: isContainerUnit(draft.usageUnit) && number(draft.packSizeValue) > 0 ? number(draft.packSizeValue) : null,
    packSizeUnit: isContainerUnit(draft.usageUnit) && number(draft.packSizeValue) > 0 ? draft.packSizeUnit : null,
  });

  return <div className="grid gap-3 sm:grid-cols-2">
    <Field label="اسم الصنف" value={draft.name} onChange={handleNameChange} />
    <Field label="كود الصنف (اختياري)" value={draft.code} onChange={(value) => update('code', value)} />
    {duplicateCandidate && (
      <div className="sm:col-span-2 rounded-xl border border-[#F5D08A] border-r-[3px] border-r-[#D97706] bg-[#FEF7E6] px-3.5 py-2.5 text-xs font-semibold text-[#9A5B04]">
        تنبيه ذكي: يوجد صنف مسجل بالفعل باسم «{duplicateCandidate.name}» (المتاح: {duplicateCandidate.availableQuantity} {getUnitLabel(duplicateCandidate.unit)}) — تَفادَ تسجيل اسمين لنفس الصنف.
      </div>
    )}
    <div className="space-y-1"><Label>الفئة (تلقائي)</Label><select className="h-11 w-full rounded-xl border border-[#DCE0D5] bg-white px-3.5" value={draft.category} onChange={(event) => { setCategoryManuallySet(true); update('category', event.target.value); }}><option value="">اختر الفئة</option>{categories.map((category) => <option key={category.code} value={category.code}>{category.name_ar}</option>)}</select></div>
    <UnitField label="وحدة الشراء الأساسية (مثلاً كرتونة / جيركن / كجم)" value={draft.purchaseUnit} onChange={(value) => updateUnit('purchaseUnit', value)} />
    <UnitField label="وحدة التخزين والسحب بالمخزن (مثلاً طبق / كجم / لتر)" value={draft.usageUnit} onChange={(value) => updateUnit('usageUnit', value)} />
    <div className="space-y-1">
      <Label>
        {draft.purchaseUnit !== draft.usageUnit
          ? `كم «${getUnitLabel(draft.usageUnit)}» داخل الـ «${getUnitLabel(draft.purchaseUnit)}» الواحدة؟`
          : 'معامل التحويل'}
      </Label>
      <Input type="number" min="0.001" step="0.001" placeholder="مثال: الكرتونة = 10 أطباق" value={draft.conversionFactor} onChange={(event) => update('conversionFactor', event.target.value)} />
    </div>
    {isContainerUnit(draft.usageUnit) && (
      <div className="space-y-1 sm:col-span-2 rounded-2xl border border-[#CBE59E] bg-[#EDF7DC]/60 p-3.5">
        <Label className="text-xs font-bold text-[#3F6610]">
          صافي الوزن أو السعة للـ «{getUnitLabel(draft.usageUnit)}» الواحد (مثلاً: طبق 200 جرام، أو جيركن 4.24 كجم / 5 لتر)
        </Label>
        <div className="mt-1.5 flex gap-2">
          <Input
            type="number"
            min="0.001"
            step="0.001"
            placeholder="مثال: 200 أو 4.24 أو 5"
            className="bg-white"
            value={draft.packSizeValue}
            onChange={(event) => update('packSizeValue', event.target.value)}
          />
          <select
            aria-label="وحدة وزن أو سعة العبوة"
            className="h-11 w-32 rounded-xl border border-[#DCE0D5] bg-white px-2.5 text-sm font-semibold"
            value={draft.packSizeUnit}
            onChange={(event) => update('packSizeUnit', event.target.value as PackMetricUnit)}
          >
            <option value="g">جرام (g)</option>
            <option value="kg">كجم (kg)</option>
            <option value="ml">مل (ml)</option>
            <option value="l">لتر (l)</option>
          </select>
        </div>
        <p className="mt-1 text-[11px] text-[#3F6610]">
          يتيح لك التبديل الذكي للشراء والسحب بالـ {getUnitLabel(draft.usageUnit)} أو {getUnitLabel(draft.purchaseUnit)} أو بالجرام/الكيلو/اللتر تلقائياً.
        </p>
      </div>
    )}
    {liveUnitSummary && (
      <div className="sm:col-span-2 rounded-xl border border-[#C7DBFE] bg-[#EEF4FF] px-3.5 py-2 text-xs font-semibold text-[#1D4ED8] tabular-nums">
        معادلة التحويل النشطة: {liveUnitSummary}
      </div>
    )}
    <Field label={`حد التنبيه بوحدة ${getUnitLabel(draft.usageUnit)}`} value={draft.minStock} onChange={(value) => update('minStock', value)} />
    {allowOpeningStock && <div className="space-y-1"><Label>موقع الرصيد الافتتاحي</Label><LocationSelect locations={locations} value={draft.locationName} onChange={(value) => update('locationName', value)} /></div>}
    {allowOpeningStock && <Field label={`الرصيد الافتتاحي بوحدة ${getUnitLabel(draft.usageUnit)}`} value={draft.openingQuantity} onChange={(value) => update('openingQuantity', value)} />}
    {allowOpeningStock && <Field label="متوسط تكلفة وحدة الاستخدام" value={draft.openingCost} onChange={(value) => update('openingCost', value)} />}
    <div className="space-y-1 sm:col-span-2"><Label>ملاحظات</Label><Textarea value={draft.notes} onChange={(event) => update('notes', event.target.value)} /></div>
    <Button className="sm:col-span-2" onClick={onSave} disabled={submitting}>{submitting ? <Loader2 className="ml-2 h-4 w-4 animate-spin" /> : null}حفظ الصنف</Button>
  </div>;
}
function LocationSelect({ locations, value, onChange }: { locations: { code: string; name: string }[]; value: string; onChange: (value: string) => void }) {
  const options = locations.some((location) => location.code === value) || !value
    ? locations
    : [...locations, { code: value, name: `${value} (غير مفعّل)` }];
  return <select className="h-10 w-full rounded-md border bg-background px-3" value={value} onChange={(event) => onChange(event.target.value)}>{options.length === 0 && <option value="">{value || 'لا توجد مواقع نشطة'}</option>}{options.map((location) => <option key={location.code} value={location.code}>{location.name}{!locations.some((entry) => entry.code === location.code) ? ' — غير مفعّل' : ''}</option>)}</select>;
}
function UnitField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return <div className="space-y-1"><Label>{label}</Label><select className="h-10 w-full rounded-md border bg-background px-3" value={value} onChange={(event) => onChange(event.target.value)}>{Object.entries(INVENTORY_UNIT_LABELS).map(([unit, unitLabel]) => <option value={unit} key={unit}>{unitLabel} ({unit})</option>)}</select></div>;
}

function paymentMethodArabic(method: string | null | undefined): string {
  if (method === 'bank_transfer') return 'تحويل بنكي / انستاباي';
  if (method === 'credit') return 'آجل';
  return 'نقدي';
}

function PurchaseRequestItemsTable({
  request,
  categoryNameByCode,
}: {
  request: InventoryPurchaseRequest;
  categoryNameByCode: Map<string, string>;
}) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-[#E5E7DF] bg-white">
      <table className="w-full min-w-[540px] text-right text-xs">
        <thead className="border-b border-[#E5E7DF] bg-[#F7F8F4] text-[12px] font-bold text-[#5C635A]">
          <tr>
            <th className="px-3.5 py-2.5">الصنف المستلم</th>
            <th className="px-3.5 py-2.5">الفئة</th>
            <th className="px-3.5 py-2.5">الكمية والوحدة</th>
            <th className="px-3.5 py-2.5">سعر الوحدة</th>
            <th className="px-3.5 py-2.5">إجمالي الصنف</th>
            <th className="px-3.5 py-2.5">حالة الرصيد</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[#EFF1EB]">
          {request.lines.map((line) => {
            const pUnitLbl = getUnitLabel(line.purchaseUnit || line.usageUnit || 'piece');
            const uUnitLbl = getUnitLabel(line.usageUnit || line.purchaseUnit || 'piece');
            const factor = line.conversionFactor && line.conversionFactor > 0 ? line.conversionFactor : 1;
            const lineTotal = Math.round(line.quantity * line.unitCost * 100) / 100;
            const stockAdded = Math.round((line.receivedQuantity || line.quantity) * factor * 1000) / 1000;
            const catLabel = line.itemCategory
              ? categoryNameByCode.get(line.itemCategory) ?? line.itemCategory
              : '—';
            return (
              <tr key={line.id} className="hover:bg-[#F7FBF0] transition-colors">
                <td className="px-3.5 py-2.5 font-bold text-[#141714]">{line.itemName}</td>
                <td className="px-3.5 py-2.5 text-[#5C635A]">{catLabel}</td>
                <td className="px-3.5 py-2.5 font-semibold tabular-nums">
                  {line.quantity} {pUnitLbl}
                  {factor !== 1 && uUnitLbl !== pUnitLbl && (
                    <span className="mr-1 text-[11px] font-normal text-[#5C635A]">
                      (= {Math.round(line.quantity * factor * 1000) / 1000} {uUnitLbl})
                    </span>
                  )}
                </td>
                <td className="px-3.5 py-2.5 tabular-nums font-medium">{formatEGPCurrency(line.unitCost)}</td>
                <td className="px-3.5 py-2.5 tabular-nums font-extrabold text-[#141714]">
                  {formatEGPCurrency(lineTotal)}
                </td>
                <td className="px-3.5 py-2.5">
                  {request.status === 'approved' || line.receivedQuantity > 0 ? (
                    <span className="inline-flex items-center rounded-full border border-[#CBE59E] bg-[#EDF7DC] px-2.5 py-0.5 text-[11px] font-bold text-[#3B630E] tabular-nums">
                      أُضيف +{stockAdded} {uUnitLbl}
                    </span>
                  ) : (
                    <span className="inline-flex items-center rounded-full border border-[#C7DBFE] bg-[#EEF4FF] px-2.5 py-0.5 text-[11px] font-bold text-[#1D4ED8]">
                      بانتظار الاستلام
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function WarehouseNotificationCard({
  notification,
  linkedRequest,
  categoryNameByCode,
  onMarkRead,
  onOpenInvoice,
  onJumpToReceipt,
}: {
  notification: InventoryNotification;
  linkedRequest?: InventoryPurchaseRequest;
  categoryNameByCode: Map<string, string>;
  onMarkRead: () => void;
  onOpenInvoice: (path: string) => void;
  onJumpToReceipt: () => void;
}) {
  const isPendingReceipt = linkedRequest?.status === 'purchased_pending_receipt';
  const remainingDue = linkedRequest
    ? Math.max(0, Math.round(((linkedRequest.totalAmount ?? 0) - (linkedRequest.paidAmount ?? 0)) * 100) / 100)
    : 0;

  return (
    <Card className={isPendingReceipt ? 'border-[#C7DBFE] bg-[#EEF4FF]/30' : 'border-[#F5D08A] border-r-[3px] border-r-[#D97706] bg-[#FEF7E6]/50'}>
      <CardContent className="space-y-3 p-4 sm:p-5">
        <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <strong className="text-base text-[#141714]">{notification.title}</strong>
              {linkedRequest && (
                <Badge
                  variant={
                    linkedRequest.status === 'approved'
                      ? 'success'
                      : linkedRequest.status === 'purchased_pending_receipt'
                        ? 'info'
                        : 'warning'
                  }
                >
                  {linkedRequest.status === 'approved'
                    ? 'تم الإيداع بالرصيد المتاح'
                    : linkedRequest.status === 'purchased_pending_receipt'
                      ? 'بانتظار استلام المخزن'
                      : 'طلب شراء'}
                </Badge>
              )}
              {linkedRequest && (linkedRequest.totalAmount ?? 0) > 0 && (
                <span className="inline-flex items-center rounded-full bg-[#141714] px-3 py-0.5 text-xs font-extrabold text-[#96D43B] tabular-nums">
                  إجمالي المشتريات: {formatEGPCurrency(linkedRequest.totalAmount ?? 0)}
                </span>
              )}
            </div>

            {linkedRequest ? (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#5C635A]">
                <span className="tabular-nums">
                  رقم العملية: <strong className="text-[#141714]">{linkedRequest.requestNo}</strong>
                </span>
                <span>
                  المورد: <strong className="text-[#141714]">{linkedRequest.supplierName || 'مشتريات نقدية مباشرة'}</strong>
                </span>
                {linkedRequest.purchaserName && (
                  <span>
                    اشترى بواسطة: <strong className="text-[#141714]">{linkedRequest.purchaserName}</strong>
                  </span>
                )}
                {linkedRequest.paymentMethod && (
                  <span>
                    السداد: <strong className="text-[#141714]">{paymentMethodArabic(linkedRequest.paymentMethod)}</strong>
                    {remainingDue > 0 ? ` (متبقي آجل: ${formatEGPCurrency(remainingDue)})` : ''}
                  </span>
                )}
                {linkedRequest.invoiceNumber && (
                  <span className="tabular-nums">
                    فاتورة: <strong className="text-[#141714]">#{linkedRequest.invoiceNumber}</strong>
                  </span>
                )}
                {linkedRequest.invoiceDate && (
                  <span className="tabular-nums">تاريخ الفاتورة: {linkedRequest.invoiceDate}</span>
                )}
              </div>
            ) : (
              <p className="text-sm text-[#5C635A]">{notification.message}</p>
            )}

            <p className="text-xs text-[#8A9287] tabular-nums">
              توقيت الإشعار: {new Date(notification.createdAt).toLocaleString('en-US')}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {linkedRequest?.invoiceStoragePath && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="gap-1.5 text-xs"
                onClick={() => onOpenInvoice(linkedRequest.invoiceStoragePath!)}
              >
                <FileText className="h-3.5 w-3.5" />
                عرض صورة الفاتورة
              </Button>
            )}
            {isPendingReceipt && (
              <Button
                type="button"
                size="sm"
                variant="dark"
                className="text-xs font-bold"
                onClick={onJumpToReceipt}
              >
                مراجعة واستلام الآن
              </Button>
            )}
            <Button variant="outline" size="sm" className="text-xs font-semibold" onClick={onMarkRead}>
              تمت المراجعة والقراءة
            </Button>
          </div>
        </div>

        {linkedRequest && linkedRequest.lines.length > 0 && (
          <PurchaseRequestItemsTable request={linkedRequest} categoryNameByCode={categoryNameByCode} />
        )}
      </CardContent>
    </Card>
  );
}

