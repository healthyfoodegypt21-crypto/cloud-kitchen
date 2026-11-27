import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { isSupabaseNetworkError, isSupabaseUnavailable, markSupabaseUnavailable } from '@/integrationssupabase/runtime';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/hooks/useAuth';
import { useTargets } from '@/hooks/useTargets';
import { AppLayoutHeaderPortal } from '@/components/AppLayout';
import AiVisionStatusControl from '@/components/AiVisionStatusControl';
import { Loader2, KeyRound, Sparkles, Target, TrendingUp, CircleDollarSign } from 'lucide-react';
import { toast } from 'sonner';

const TARGET_FIELDS = [
  { key: 'daily_orders', label: 'هدف طلبات اليوم', hint: 'عدد الأوردرات المطلوب الوصول له يوميًا.', icon: Target },
  { key: 'daily_sales', label: 'هدف مبيعات اليوم', hint: 'المبلغ الذي تريد إقفاله يوميًا.', icon: CircleDollarSign },
  { key: 'monthly_orders', label: 'هدف طلبات الشهر', hint: 'حجم الطلبات الشهري المستهدف.', icon: TrendingUp },
  { key: 'monthly_sales', label: 'هدف مبيعات الشهر', hint: 'إيراد الشهر الذي تريد اللعب للوصول له.', icon: CircleDollarSign },
] as const;

type TargetFieldKey = typeof TARGET_FIELDS[number]['key'];
type TargetFormState = Record<TargetFieldKey, string>;

const EMPTY_TARGET_FORM: TargetFormState = {
  daily_orders: '',
  daily_sales: '',
  monthly_orders: '',
  monthly_sales: '',
};

export default function Settings() {
  const { displayName } = useAuth();
  const { targets, getTarget, updateTarget } = useTargets();
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordLoading, setPasswordLoading] = useState(false);
  const [targetsLoading, setTargetsLoading] = useState(false);
  const [targetValues, setTargetValues] = useState<TargetFormState>(EMPTY_TARGET_FORM);

  useEffect(() => {
    setTargetValues({
      daily_orders: String(getTarget('daily_orders') || ''),
      daily_sales: String(getTarget('daily_sales') || ''),
      monthly_orders: String(getTarget('monthly_orders') || ''),
      monthly_sales: String(getTarget('monthly_sales') || ''),
    });
  }, [targets, getTarget]);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPassword || !confirmPassword) {
      toast.error('يرجى ملء الحقلين');
      return;
    }
    if (newPassword.length < 6) {
      toast.error('يجب ألا تقل كلمة المرور عن 6 أحرف');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error('كلمتا المرور غير متطابقتين');
      return;
    }

    if (isSupabaseUnavailable()) {
      toast.error('تغيير كلمة المرور غير متاح في الوضع المحلي.');
      return;
    }

    setPasswordLoading(true);
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    setPasswordLoading(false);
    if (error) {
      if (isSupabaseNetworkError(error)) {
        markSupabaseUnavailable();
        toast.error('تغيير كلمة المرور غير متاح في الوضع المحلي.');
        return;
      }

      toast.error(error.message);
    } else {
      toast.success('تم تحديث كلمة المرور بنجاح');
      setNewPassword('');
      setConfirmPassword('');
    }
  };

  const handleTargetValueChange = (key: TargetFieldKey, value: string) => {
    setTargetValues((current) => ({ ...current, [key]: value }));
  };

  const handleSaveTargets = async (e: React.FormEvent) => {
    e.preventDefault();

    const normalizedEntries = TARGET_FIELDS.map(({ key, label }) => {
      const rawValue = targetValues[key].trim();
      const parsedValue = Number(rawValue);
      return { key, label, rawValue, parsedValue };
    });

    const invalidEntry = normalizedEntries.find(({ rawValue, parsedValue }) => rawValue === '' || !Number.isFinite(parsedValue) || parsedValue < 0);
    if (invalidEntry) {
      toast.error(`أدخل رقمًا صحيحًا في ${invalidEntry.label}`);
      return;
    }

    setTargetsLoading(true);

    for (const entry of normalizedEntries) {
      await updateTarget(entry.key, entry.parsedValue);
    }

    setTargetsLoading(false);
    toast.success('تم تحديث أهداف التشغيل بنجاح');
  };

  return (
    <div className="space-y-5">
      <AppLayoutHeaderPortal>
        <span className="inline-flex items-center rounded-full bg-[#FAFAF7] border border-[#E5E7DF] px-3.5 py-1 text-xs font-semibold text-[#5C635A]">
          الحساب: {displayName || 'مستخدم'}
        </span>
      </AppLayoutHeaderPortal>

      <div className="grid gap-4 lg:grid-cols-12 items-stretch">
        <Card className="lg:col-span-7 p-5 sm:p-6 flex flex-col justify-between">
          <div>
            <div className="mb-4 flex items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-xl bg-[#F3F5EE] flex items-center justify-center text-[#6FA524]">
                    <Target className="h-5 w-5" />
                  </div>
                  <h2 className="text-base font-bold text-[#141714]">أهداف التشغيل والربح</h2>
                </div>
                <p className="mt-1.5 text-xs text-[#5C635A]">غيّر الأهداف التي تتحرك عليها لوحة التحكم ولوحة الصدارة حتى يظل الفريق يلعب على أرقام حقيقية.</p>
              </div>
            </div>

            <form id="targets-form" onSubmit={handleSaveTargets} className="space-y-4">
              <div className="grid gap-3.5 md:grid-cols-2">
                {TARGET_FIELDS.map(({ key, label, hint, icon: Icon }) => (
                  <div key={key} className="rounded-2xl border border-[#E5E7DF] bg-[#FAFAF7] p-4 space-y-2">
                    <div className="flex items-center gap-2">
                      <Icon className="h-4 w-4 text-[#6FA524]" />
                      <Label htmlFor={key} className="text-xs font-bold text-[#141714]">{label}</Label>
                    </div>
                    <Input
                      id={key}
                      inputMode="numeric"
                      min="0"
                      step="1"
                      className="bg-white tabular-nums tracking-tight font-bold"
                      value={targetValues[key]}
                      onChange={(e) => handleTargetValueChange(key, e.target.value)}
                      placeholder="0"
                    />
                    <p className="text-[11px] leading-relaxed text-[#5C635A]">{hint}</p>
                  </div>
                ))}
              </div>
              <Button type="submit" disabled={targetsLoading}>
                {targetsLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'حفظ أهداف التشغيل'}
              </Button>
            </form>
          </div>
        </Card>

        <Card className="lg:col-span-5 p-5 sm:p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2.5 mb-3">
              <div className="w-10 h-10 rounded-xl bg-[#F3F5EE] flex items-center justify-center text-[#141714]">
                <KeyRound className="h-5 w-5" />
              </div>
              <h2 className="text-base font-bold text-[#141714]">تغيير كلمة المرور</h2>
            </div>
            <p className="text-xs text-[#5C635A] mb-4">مسجل الدخول باسم <strong className="text-[#141714]">{displayName}</strong></p>
            <form onSubmit={handleChangePassword} className="space-y-4">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-[#141714]">كلمة المرور الجديدة</Label>
                <Input type="password" dir="ltr" className="text-left" value={newPassword} onChange={e => setNewPassword(e.target.value)} placeholder="6 أحرف على الأقل" />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-[#141714]">تأكيد كلمة المرور</Label>
                <Input type="password" dir="ltr" className="text-left" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} placeholder="أعد كتابة كلمة المرور" />
              </div>
              <Button type="submit" variant="dark" disabled={passwordLoading}>
                {passwordLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'تحديث كلمة المرور'}
              </Button>
            </form>
          </div>
        </Card>
      </div>

      <Card className="p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-xl bg-[#EDF7DC] border border-[#CBE59E] flex items-center justify-center text-[#3F6610]">
                <Sparkles className="h-5 w-5" />
              </div>
              <h2 className="text-base font-bold text-[#141714]">محرك الذكاء الاصطناعي للإدخال السريع وقراءة خط اليد (AI Vision)</h2>
            </div>
            <p className="mt-1.5 text-xs text-[#5C635A]">
              يُستخدم في فواتير المشتريات، استيراد الطلبات من الصور، وورقة مسحوبات المخزن المكتوبة بخط اليد لرفع دقة التعرف على الأصناف والأرقام إلى أقصى درجة.
            </p>
          </div>
          <AiVisionStatusControl compact={false} />
        </div>
      </Card>
    </div>
  );
}
