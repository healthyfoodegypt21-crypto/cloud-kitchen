import { useMemo } from 'react';
import { Card } from '@/components/ui/card';
import { Order, ACHIEVEMENT_TIERS } from '@/types/order';
import { Trophy, Medal, Award, TrendingUp, Flame, ShieldCheck, CircleDollarSign } from 'lucide-react';
import { Progress } from '@/components/ui/progress';
import { AppLayoutHeaderPortal } from '@/components/AppLayout';
import { cn, formatEGPCurrency } from '@/lib/utils';

interface UserProfile {
  id: string;
  display_name: string;
}

interface Props {
  orders: Order[];
  profiles: UserProfile[];
}

export default function Leaderboard({ orders, profiles }: Props) {
  const month = new Date().toISOString().slice(0, 7);
  const topScoreTarget = 120;

  const leaderboard = useMemo(() => {
    const monthOrders = orders.filter(o => o.created_at.slice(0, 7) === month);
    const agentMap = new Map<string, { orders: number; delivered: number; cancelled: number; sales: number }>();

    monthOrders.forEach(o => {
      if (!o.created_by) return;
      const existing = agentMap.get(o.created_by) || { orders: 0, delivered: 0, cancelled: 0, sales: 0 };
      if (o.status !== 'cancelled') {
        existing.orders++;
        existing.sales += o.price;
      }
      if (o.status === 'delivered') existing.delivered++;
      if (o.status === 'cancelled') existing.cancelled++;
      agentMap.set(o.created_by, existing);
    });

    return Array.from(agentMap.entries())
      .map(([userId, stats]) => {
        const profile = profiles.find(p => p.id === userId);
        const tier = [...ACHIEVEMENT_TIERS].reverse().find(t => stats.orders >= t.threshold);
        const conversionRate = stats.orders > 0 ? (stats.delivered / stats.orders) * 100 : 0;
        const reliabilityRate = (stats.orders + stats.cancelled) > 0 ? (stats.delivered / (stats.orders + stats.cancelled)) * 100 : 0;
        const score = Math.max(0, Math.round((stats.delivered * 8) + (stats.orders * 3) + (stats.sales / 250) - (stats.cancelled * 6)));
        return {
          userId,
          name: profile?.display_name ?? 'غير معروف',
          ...stats,
          conversionRate,
          reliabilityRate,
          score,
          tier,
        };
      })
      .sort((a, b) => b.score - a.score || b.sales - a.sales || b.delivered - a.delivered);
  }, [orders, profiles, month]);

  const podiumIcons = [Trophy, Medal, Award];
  const podiumBadges = [
    'bg-[#1B2E16] text-[#96D43B] border border-[#4E7D1E]',
    'bg-[#FEF7E6] text-[#9A5B04] border border-[#F5D08A]',
    'bg-[#FAFAF7] text-[#5C635A] border border-[#E5E7DF]',
  ];

  return (
    <div className="space-y-5">
      <AppLayoutHeaderPortal>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#141714] border border-[#303730] px-3.5 py-1 text-xs font-bold text-[#96D43B] tabular-nums">
          <Trophy className="h-3.5 w-3.5" />
          <span>ترتيب الشهر الحالي ({leaderboard.length.toLocaleString('en-US')})</span>
        </span>
      </AppLayoutHeaderPortal>

      {leaderboard.length === 0 ? (
        <Card className="border-dashed p-12 text-center text-sm text-[#5C635A]">
          لا يوجد نشاط هذا الشهر حتى الآن. ابدأ بإنشاء طلبات جديدة.
        </Card>
      ) : (
        <div className="space-y-3.5">
          {leaderboard.map((agent, idx) => {
            const PodiumIcon = idx < 3 ? podiumIcons[idx] : TrendingUp;
            const isFirst = idx === 0;
            const iconBoxClass =
              idx < 3
                ? podiumBadges[idx]
                : 'bg-[#F3F5EE] text-[#5C635A]';

            return (
              <Card
                key={agent.userId}
                className={cn(
                  'p-5 sm:p-6 transition-all duration-200',
                  isFirst
                    ? 'bg-[#141714] border-[#303730] text-white shadow-[0_12px_30px_rgba(20,23,20,0.14)]'
                    : 'hover:-translate-y-0.5 hover:border-[#CBE59E]',
                )}
              >
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center">
                  <div className={cn('flex items-center justify-center w-11 h-11 rounded-xl shrink-0', iconBoxClass)}>
                    <PodiumIcon className="h-5 w-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={cn('font-extrabold text-sm tabular-nums', isFirst ? 'text-[#96D43B]' : 'text-[#141714]')}>#{idx + 1}</span>
                      <span className={cn('font-extrabold text-sm', isFirst ? 'text-white' : 'text-[#141714]')}>{agent.name}</span>
                      {agent.tier && (
                        <span
                          className={cn(
                            'text-[11px] px-2.5 py-0.5 rounded-full font-bold border',
                            agent.tier.badge === 'gold' && 'bg-[#FEF7E6] text-[#9A5B04] border-[#F5D08A]',
                            agent.tier.badge === 'silver' && 'bg-[#FAFAF7] text-[#5C635A] border-[#E5E7DF]',
                            agent.tier.badge === 'bronze' && 'bg-[#FEF7E6] text-[#D97706] border-[#F5D08A]',
                          )}
                        >
                          {agent.tier.emoji} {agent.tier.label}
                        </span>
                      )}
                    </div>
                    <div className="mt-3 space-y-1.5">
                      <div className={cn('flex items-center justify-between text-xs', isFirst ? 'text-[#A7B0A4]' : 'text-[#5C635A]')}>
                        <span>تقدم النقاط</span>
                        <span className={cn('font-bold tabular-nums tracking-tight', isFirst ? 'text-[#96D43B]' : 'text-[#141714]')}>{agent.score.toLocaleString('en-US')} نقطة</span>
                      </div>
                      <Progress className={isFirst ? 'bg-[#1F241F]' : undefined} value={Math.min(100, (agent.score / topScoreTarget) * 100)} />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3 text-sm lg:grid-cols-4 shrink-0">
                    <div className={cn('rounded-xl border px-3.5 py-2.5 text-center', isFirst ? 'bg-[#1F241F] border-[#303730]' : 'bg-[#FAFAF7] border-[#E5E7DF]')}>
                      <div className={cn('flex items-center justify-center gap-1 font-extrabold text-sm tabular-nums tracking-tight', isFirst ? 'text-white' : 'text-[#141714]')}><Flame className="h-3.5 w-3.5 text-[#D97706]" />{agent.score.toLocaleString('en-US')}</div>
                      <div className={cn('text-[11px] mt-0.5', isFirst ? 'text-[#A7B0A4]' : 'text-[#5C635A]')}>النقاط</div>
                    </div>
                    <div className={cn('rounded-xl border px-3.5 py-2.5 text-center', isFirst ? 'bg-[#1B2E16] border-[#4E7D1E]' : 'bg-[#FAFAF7] border-[#E5E7DF]')}>
                      <div className={cn('flex items-center justify-center gap-1 font-extrabold text-sm tabular-nums tracking-tight', isFirst ? 'text-[#96D43B]' : 'text-[#3F6610]')}><CircleDollarSign className="h-3.5 w-3.5 text-[#82BD2F]" />{formatEGPCurrency(agent.sales)}</div>
                      <div className={cn('text-[11px] mt-0.5', isFirst ? 'text-[#A7B0A4]' : 'text-[#5C635A]')}>المبيعات</div>
                    </div>
                    <div className={cn('rounded-xl border px-3.5 py-2.5 text-center', isFirst ? 'bg-[#1F241F] border-[#303730]' : 'bg-[#FAFAF7] border-[#E5E7DF]')}>
                      <div className={cn('font-extrabold text-sm tabular-nums tracking-tight', isFirst ? 'text-white' : 'text-[#141714]')}>{agent.conversionRate.toFixed(0)}%</div>
                      <div className={cn('text-[11px] mt-0.5', isFirst ? 'text-[#A7B0A4]' : 'text-[#5C635A]')}>تسليم من الطلبات</div>
                    </div>
                    <div className={cn('rounded-xl border px-3.5 py-2.5 text-center', isFirst ? 'bg-[#1F241F] border-[#303730]' : 'bg-[#FAFAF7] border-[#E5E7DF]')}>
                      <div className={cn('flex items-center justify-center gap-1 font-extrabold text-sm tabular-nums tracking-tight', isFirst ? 'text-white' : 'text-[#141714]')}><ShieldCheck className="h-3.5 w-3.5 text-[#1D4ED8]" />{agent.reliabilityRate.toFixed(0)}%</div>
                      <div className={cn('text-[11px] mt-0.5', isFirst ? 'text-[#A7B0A4]' : 'text-[#5C635A]')}>اعتمادية</div>
                    </div>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
