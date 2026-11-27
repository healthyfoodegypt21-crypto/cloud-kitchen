import { Order, NEXT_STATUS, ORDER_MODE_LABELS, STATUS_LABELS, SOURCE_LABELS, SOURCE_ICONS } from '@/types/order';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import OrderStatusBadge from './OrderStatusBadge';
import { ArrowLeft, CalendarDays, MapPin, Pencil, Phone, X, LocateFixed, ExternalLink } from 'lucide-react';
import { Meal, PackagePlan } from '@/types/menu';
import { getOrderMealCount, resolveOrderMeals } from '@/lib/orderMeals';
import { toast } from 'sonner';
import { Brand } from '@/hooks/useBrands';
import { buildOrderLocationUrl, formatArabicDate, formatEGPCurrency, getArabicWeekday } from '@/lib/utils';

interface Props {
  order: Order;
  onUpdate: () => void;
  updateStatus: (id: string, status: Order['status']) => Promise<void>;
  brands: Brand[];
  meals: Meal[];
  packages: PackagePlan[];
  deliveryUsers?: Array<{ id: string; display_name: string }>;
  onAssign?: (orderId: string, userId: string | null) => Promise<boolean>;
  onRecordLocation?: (orderId: string, locationLink: string) => Promise<boolean>;
  onEdit?: (order: Order) => void;
}

export default function OrderCard({ order, onUpdate, updateStatus, brands, meals, packages, deliveryUsers = [], onAssign, onRecordLocation, onEdit }: Props) {
  const nextStatus = NEXT_STATUS[order.status];
  const brand = brands.find((b) => b.id === order.brand_id);
  const executionDay = getArabicWeekday(order.execution_date);
  const executionDate = formatArabicDate(order.execution_date);
  const mealCount = getOrderMealCount(order, meals, packages);
  const resolvedMeals = resolveOrderMeals(order, meals, packages);
  const mapUrl = buildOrderLocationUrl(order);

  const advance = async () => {
    if (!nextStatus) return;
    await updateStatus(order.id, nextStatus);
    toast.success(`تم نقل الطلب إلى ${STATUS_LABELS[nextStatus]}`);
    onUpdate();
  };

  const cancel = async () => {
    await updateStatus(order.id, 'cancelled');
    toast('تم إلغاء الطلب');
    onUpdate();
  };

  const recordLocation = () => {
    if (!onRecordLocation || !navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (position) => void onRecordLocation(order.id, `geo:${position.coords.latitude},${position.coords.longitude}`),
      () => toast.error('لم نتمكن من قراءة موقع الجهاز. اسمح بالموقع ثم حاول مرة أخرى.'),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 },
    );
  };

  return (
    <Card
      className="p-5 hover:border-[#CBE59E] hover:shadow-[0_8px_24px_rgba(20,23,20,0.06)] transition-all duration-200 border-r-[3px]"
      style={{ borderRightColor: brand?.color ?? '#82BD2F' }}
    >
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div className="min-w-0 flex-1 space-y-2.5">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-extrabold text-sm text-[#141714]">{order.customer_name}</span>
            <OrderStatusBadge status={order.status} />
            {brand && (
              <span
                className="text-[11px] px-2.5 py-0.5 rounded-full font-semibold border"
                style={{
                  backgroundColor: `${brand.color}14`,
                  borderColor: `${brand.color}38`,
                  color: brand.color,
                }}
              >
                {brand.name}
              </span>
            )}
            <span className="text-[11px] font-semibold text-[#8A9287] tabular-nums tracking-tight">
              {order.order_number}
            </span>
          </div>

          <div className="grid gap-1.5 sm:grid-cols-2 text-xs text-[#5C635A]">
            <span className="flex items-center gap-1.5 tabular-nums">
              <Phone className="h-3.5 w-3.5 shrink-0 text-[#8A9287]" />
              <a href={`tel:${order.phone}`} className="hover:text-[#6FA524] font-medium transition-colors">
                {order.phone}
              </a>
              {order.phone_secondary && (
                <span className="text-[#8A9287]">· {order.phone_secondary}</span>
              )}
            </span>
            <span className="flex items-center gap-1.5">
              <CalendarDays className="h-3.5 w-3.5 shrink-0 text-[#8A9287]" />
              <span>التنفيذ: {executionDay} - {executionDate}</span>
            </span>
            <span className="flex items-center gap-1.5 sm:col-span-2">
              <MapPin className="h-3.5 w-3.5 shrink-0 text-[#8A9287]" />
              <span className="truncate">{order.address}</span>
              <a
                href={mapUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-0.5 text-[#3F6610] hover:text-[#6FA524] font-semibold shrink-0"
              >
                <span>الخريطة</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            </span>
          </div>

          <div className="flex items-center gap-2.5 text-xs flex-wrap pt-0.5">
            <span className="font-bold text-[#141714]">
              {order.package} · {ORDER_MODE_LABELS[order.order_mode]}
            </span>
            <span className="rounded-full bg-[#FAFAF7] border border-[#E5E7DF] px-2.5 py-0.5 text-[11px] font-semibold text-[#5C635A] tabular-nums tracking-tight">
              {mealCount.toLocaleString('en-US')} وجبة
            </span>
            <span className="font-extrabold text-sm text-[#3F6610] tabular-nums tracking-tight">
              {formatEGPCurrency(order.price)}
            </span>
            <span className="text-[11px] text-[#8A9287]">
              {SOURCE_ICONS[order.source]} {SOURCE_LABELS[order.source]}
            </span>
          </div>

          {resolvedMeals.length > 0 && (
            <div className="flex flex-wrap gap-1.5 text-[11px]">
              {resolvedMeals.map((meal, index) => (
                <span
                  key={`${meal.customizationKey}-${index}`}
                  className="rounded-full border border-[#E5E7DF] bg-[#FAFAF7] px-2.5 py-0.5 text-[#5C635A] font-medium"
                >
                  {meal.label}
                </span>
              ))}
            </div>
          )}

          {order.notes && (
            <p className="text-xs text-[#9A5B04] bg-[#FEF7E6] border border-[#F5D08A] border-r-[3px] border-r-[#D97706] rounded-xl px-3 py-1.5">
              ملاحظة: {order.notes}
            </p>
          )}

          {order.meal_customizations && order.meal_customizations.length > 0 && (
            <div className="space-y-1 text-xs text-[#5C635A] bg-[#FAFAF7] rounded-xl px-3 py-2 border border-[#E5E7DF]">
              {order.meal_customizations.map((item) => (
                <p key={item.key}>
                  <span className="font-bold text-[#141714]">تعديل {item.label}:</span> {item.notes}
                </p>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-row sm:flex-col flex-wrap gap-1.5 shrink-0">
          {nextStatus && (
            <Button
              size="sm"
              onClick={advance}
              className="gap-1.5 text-xs h-9"
            >
              <span>{STATUS_LABELS[nextStatus]}</span>
              <ArrowLeft className="h-3.5 w-3.5" />
            </Button>
          )}
          {onEdit && (
            <Button size="sm" variant="outline" onClick={() => onEdit(order)} className="gap-1.5 text-xs h-9">
              <Pencil className="h-3.5 w-3.5" />
              <span>تعديل</span>
            </Button>
          )}
          {onAssign && (
            <select
              aria-label="تعيين مندوب"
              className="h-9 rounded-xl border border-[#DCE0D5] bg-white px-3 text-xs font-semibold text-[#141714] focus:outline-none focus:border-[#82BD2F] focus:ring-4 focus:ring-[#82BD2F]/15"
              value={order.assigned_to ?? ''}
              onChange={(event) => void onAssign(order.id, event.target.value || null)}
            >
              <option value="">بدون مندوب</option>
              {deliveryUsers.map((deliveryUser) => (
                <option key={deliveryUser.id} value={deliveryUser.id}>
                  {deliveryUser.display_name}
                </option>
              ))}
            </select>
          )}
          {onRecordLocation && (
            <Button size="sm" variant="outline" onClick={recordLocation} className="gap-1.5 text-xs h-9">
              <LocateFixed className="h-3.5 w-3.5 text-[#6FA524]" />
              <span>تسجيل الموقع</span>
            </Button>
          )}
          {order.status !== 'delivered' && order.status !== 'cancelled' && (
            <Button
              size="sm"
              variant="destructive"
              onClick={cancel}
              className="gap-1 text-xs h-9"
            >
              <X className="h-3.5 w-3.5" />
              <span>إلغاء</span>
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
}
