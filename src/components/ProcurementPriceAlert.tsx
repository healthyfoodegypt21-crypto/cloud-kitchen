import { AlertTriangle, TrendingDown } from 'lucide-react';
import { getProcurementPriceChange } from '@/lib/procurementPriceChanges';

type Props = {
  itemName: string;
  currentPrice: number;
  previousPrice: number;
  unit: string;
};

const money = (value: number) => value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const percentage = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 2 });

export default function ProcurementPriceAlert({ itemName, currentPrice, previousPrice, unit }: Props) {
  const change = getProcurementPriceChange(currentPrice, previousPrice);
  if (!change) {
    return null;
  }

  const increased = change.direction === 'increase';
  const Icon = increased ? AlertTriangle : TrendingDown;

  return (
    <div
      role="status"
      dir="rtl"
      className={`flex items-start gap-2 rounded-xl border p-2.5 text-xs ${
        increased
          ? 'border-[#F5D08A] border-r-[3px] border-r-[#D97706] bg-[#FEF7E6] text-[#9A5B04]'
          : 'border-[#C7DBFE] bg-[#EEF4FF] text-[#1D4ED8]'
      }`}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <span>
        <strong>تنبيه Allie:</strong> {increased ? 'ارتفع' : 'انخفض'} سعر {itemName} بنسبة {percentage(change.percentage)}%
        {' '}عن آخر شراء ({money(previousPrice)} ← {money(currentPrice)} ج.م/{unit}).
      </span>
    </div>
  );
}
