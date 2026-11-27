import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ChefHat,
  ClipboardList,
  Repeat,
  Search,
} from 'lucide-react';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@/components/ui/command';

export type CommandNavSection = {
  category: string;
  items: Array<{
    to: string;
    label: string;
    icon: React.ElementType;
  }>;
};

interface Props {
  sections: CommandNavSection[];
  canAccessOrders: boolean;
  canAccessCustomers: boolean;
  canAccessKitchen: boolean;
}

export default function GlobalCommandPalette({
  sections,
  canAccessOrders,
  canAccessCustomers,
  canAccessKitchen,
}: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const navigate = useNavigate();

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen((current) => !current);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const runCommand = (target: string) => {
    setOpen(false);
    setQuery('');
    navigate(target);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="فتح البحث السريع"
        className="group hidden md:inline-flex items-center gap-3 h-10 px-4 rounded-full bg-white hover:bg-[#FAFAF7] border border-[#DCE0D5] hover:border-[#82BD2F] text-xs font-medium text-[#5C635A] hover:text-[#141714] focus-visible:outline-none focus-visible:border-[#82BD2F] focus-visible:ring-4 focus-visible:ring-[#82BD2F]/15 transition-all cursor-pointer shadow-xs"
      >
        <Search className="w-4 h-4 text-[#8A9287] group-hover:text-[#82BD2F] group-focus-visible:text-[#82BD2F] transition-colors" />
        <span>انتقال أو بحث سريع...</span>
        <kbd className="rounded-full bg-[#F5F6F1] border border-[#E5E7DF] px-2 py-0.5 text-[10px] font-bold text-[#5C635A] tabular-nums">
          Ctrl K
        </kbd>
      </button>

      <CommandDialog open={open} onOpenChange={setOpen}>
        <CommandInput
          value={query}
          onValueChange={setQuery}
          placeholder="ابحث عن صفحة، إجراء تشغيلي، أو اكتب رقم هاتف عميل..."
        />
        <CommandList className="max-h-[360px] p-2">
          <CommandEmpty>
            {canAccessOrders && query.trim() ? (
              <button
                type="button"
                onClick={() => runCommand(`/orders?preset=all&q=${encodeURIComponent(query.trim())}`)}
                className="inline-flex items-center gap-2 rounded-full bg-[#82BD2F] px-4 py-2 text-xs font-bold text-white hover:bg-[#6FA524] shadow-[0_6px_18px_rgba(130,189,47,0.28)] transition-all cursor-pointer"
              >
                <span>البحث في كل الطلبات عن "{query.trim()}"</span>
                <ArrowLeft className="w-3.5 h-3.5" />
              </button>
            ) : (
              <span className="text-xs text-[#5C635A]">لا توجد نتائج مطابقة.</span>
            )}
          </CommandEmpty>

          {canAccessOrders && query.trim().length >= 2 && (
            <CommandGroup heading="بحث مباشر في الطلبات">
              <CommandItem
                value={`order-search-${query}`}
                onSelect={() => runCommand(`/orders?preset=all&q=${encodeURIComponent(query.trim())}`)}
                className="flex items-center justify-between gap-2 rounded-xl text-xs cursor-pointer"
              >
                <div className="flex items-center gap-2.5">
                  <Search className="w-4 h-4 text-[#6FA524]" />
                  <span>عرض الطلبات المطابقة لـ "{query.trim()}"</span>
                </div>
                <ArrowLeft className="w-3.5 h-3.5 text-[#8A9287]" />
              </CommandItem>
            </CommandGroup>
          )}

          {(canAccessOrders || canAccessCustomers || canAccessKitchen) && (
            <CommandGroup heading="اختصارات التشغيل السريعة">
              {canAccessOrders && (
                <CommandItem
                  value="طلبات معرضة للتأخير متأخرة"
                  onSelect={() => runCommand('/orders?delayed=1')}
                  className="flex items-center justify-between gap-2 rounded-xl text-xs cursor-pointer"
                >
                  <div className="flex items-center gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-[#D97706]" />
                    <span>مراجعة الطلبات المعرضة للتأخير (+6 ساعات)</span>
                  </div>
                  <ArrowLeft className="w-3.5 h-3.5 text-[#8A9287]" />
                </CommandItem>
              )}
              {canAccessOrders && (
                <CommandItem
                  value="الطلبات النشطة المفتوحة"
                  onSelect={() => runCommand('/orders?status=active')}
                  className="flex items-center justify-between gap-2 rounded-xl text-xs cursor-pointer"
                >
                  <div className="flex items-center gap-2.5">
                    <ClipboardList className="w-4 h-4 text-[#6FA524]" />
                    <span>عرض كل الطلبات النشطة قيد التنفيذ</span>
                  </div>
                  <ArrowLeft className="w-3.5 h-3.5 text-[#8A9287]" />
                </CommandItem>
              )}
              {canAccessKitchen && (
                <CommandItem
                  value="تجهيز المطبخ اليومي طباعة استيكرات"
                  onSelect={() => runCommand('/kitchen')}
                  className="flex items-center justify-between gap-2 rounded-xl text-xs cursor-pointer"
                >
                  <div className="flex items-center gap-2.5">
                    <ChefHat className="w-4 h-4 text-[#141714]" />
                    <span>فتح شاشة التجهيز اليومي للمطبخ</span>
                  </div>
                  <ArrowLeft className="w-3.5 h-3.5 text-[#8A9287]" />
                </CommandItem>
              )}
              {canAccessCustomers && (
                <CommandItem
                  value="فرصة استرجاع عملاء معرضون للانقطاع"
                  onSelect={() => runCommand('/customers?segment=at_risk')}
                  className="flex items-center justify-between gap-2 rounded-xl text-xs cursor-pointer"
                >
                  <div className="flex items-center gap-2.5">
                    <Repeat className="w-4 h-4 text-[#1D4ED8]" />
                    <span>فتح قائمة استرجاع العملاء غير النشطين</span>
                  </div>
                  <ArrowLeft className="w-3.5 h-3.5 text-[#8A9287]" />
                </CommandItem>
              )}
            </CommandGroup>
          )}

          <CommandSeparator />

          {sections.map((section) => (
            <CommandGroup key={section.category} heading={section.category}>
              {section.items.map(({ to, label, icon: Icon }) => (
                <CommandItem
                  key={to}
                  value={`${section.category} ${label}`}
                  onSelect={() => runCommand(to)}
                  className="flex items-center justify-between gap-2 rounded-xl text-xs cursor-pointer"
                >
                  <div className="flex items-center gap-2.5">
                    <Icon className="w-4 h-4 text-[#5C635A]" />
                    <span>{label}</span>
                  </div>
                  <ArrowLeft className="w-3.5 h-3.5 text-[#8A9287]" />
                </CommandItem>
              ))}
            </CommandGroup>
          ))}
        </CommandList>
      </CommandDialog>
    </>
  );
}
