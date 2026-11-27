import { useState } from 'react';
import { ImagePlus, MessageSquareText, Sparkles, WandSparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';

type Props = {
  displayName: string;
  onStartImport: (source: 'message' | 'image') => void;
};

export default function PurchasesAssistant({ displayName, onStartImport }: Props) {
  const [showGuide, setShowGuide] = useState(false);

  return (
    <section
      dir="rtl"
      className="rounded-[20px] border border-[#303730] bg-[#141714] p-5 text-white shadow-[0_12px_28px_rgba(20,23,20,0.12)]"
      aria-labelledby="purchases-assistant-title"
    >
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-start gap-3 min-w-0">
          <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-2xl border border-[#4E7D1E] bg-[#1B2E16] flex items-center justify-center">
            <img
              src="/images/allie-purchases.png"
              alt="Allie"
              className="h-10 w-10 object-contain"
            />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 id="purchases-assistant-title" className="text-sm font-extrabold text-white">
                {displayName ? `أهلًا ${displayName} — استيراد ذكي عبر Allie` : 'استيراد الفواتير الذكي عبر Allie'}
              </h2>
              <span className="inline-flex items-center gap-1 rounded-full bg-[#1B2E16] border border-[#4E7D1E] px-2.5 py-0.5 text-[11px] font-bold text-[#96D43B]">
                <Sparkles className="h-3 w-3" />
                تحليل تلقائي + كشف تغيّر الأسعار
              </span>
            </div>
            <p className="mt-1 text-xs text-[#A7B0A4]">
              حوّل رسالة المورد النصية أو صورة الفاتورة مباشرةً إلى مسودة شراء جاهزة للمراجعة ومربوطة بأصناف المخزن.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            size="sm"
            className="gap-1.5 text-xs font-bold"
            onClick={() => onStartImport('message')}
          >
            <MessageSquareText className="h-3.5 w-3.5" />
            <span>ألصق رسالة المورد</span>
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="gap-1.5 text-xs font-semibold bg-[#1F241F] border-[#303730] text-white hover:bg-[#262C26] hover:border-[#82BD2F] hover:text-white"
            onClick={() => onStartImport('image')}
          >
            <ImagePlus className="h-3.5 w-3.5 text-[#96D43B]" />
            <span>ارفع صورة فاتورة</span>
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="gap-1 text-xs font-medium text-[#A7B0A4] hover:bg-[#1F241F] hover:text-white"
            aria-expanded={showGuide}
            onClick={() => setShowGuide((current) => !current)}
          >
            <WandSparkles className="h-3.5 w-3.5 text-[#96D43B]" />
            <span>{showGuide ? 'إخفاء الخطوات' : 'الخطوات'}</span>
          </Button>
        </div>
      </div>

      {showGuide ? (
        <div className="mt-4 grid gap-3 border-t border-[#262C26] pt-4 text-xs sm:grid-cols-3">
          <GuideStep number="1" title="أرسل المصدر" description="الصق رسالة واتساب أو اختر صورة واضحة للفاتورة." />
          <GuideStep number="2" title="راجع التفاصيل" description="طابق الأصناف وتأكد من الوحدات والكميات والأسعار." />
          <GuideStep number="3" title="أكمل الاستلام" description="أرسل الشراء للمخزن؛ يُضاف الرصيد بعد اعتماد الاستلام." />
        </div>
      ) : null}
    </section>
  );
}

function GuideStep({ number, title, description }: { number: string; title: string; description: string }) {
  return (
    <div className="flex items-start gap-2.5 rounded-xl bg-[#1F241F] border border-[#303730] p-3">
      <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[#82BD2F] text-[11px] font-extrabold text-[#141714] tabular-nums">
        {number}
      </span>
      <div>
        <div className="font-bold text-white">{title}</div>
        <p className="mt-0.5 leading-relaxed text-[#A7B0A4]">{description}</p>
      </div>
    </div>
  );
}
