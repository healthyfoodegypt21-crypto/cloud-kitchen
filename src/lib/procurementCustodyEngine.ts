import { toCairoDateString } from '@/lib/procurementEngine';

export type CustodyEntryType = 'handover' | 'reimbursement' | 'return_to_treasury';
export type CustodyPaymentMethod = 'cash' | 'bank_transfer' | 'wallet';

export const CUSTODY_ENTRY_TYPE_LABELS: Record<CustodyEntryType, string> = {
  handover: 'استلام عهدة جديدة',
  reimbursement: 'تعويض فرق عجز عهدة',
  return_to_treasury: 'رد فائض عهدة للخزينة',
};

export const CUSTODY_PAYMENT_METHOD_LABELS: Record<CustodyPaymentMethod, string> = {
  cash: 'نقدي (كاش)',
  bank_transfer: 'تحويل بنكي',
  wallet: 'محفظة إلكترونية / إنستاباي',
};

export interface CustodyStaffMember {
  userId: string;
  displayName: string;
  role: string;
}

export interface CustodyEntryRow {
  id: string;
  holderUserId: string;
  holderName: string;
  entryType: CustodyEntryType;
  amount: number;
  paymentMethod: CustodyPaymentMethod;
  entryDate: string;
  notes: string;
  recordedBy: string;
  recordedByName: string;
  createdAt: string;
}

export interface CustodyPurchaseItemInput {
  id: string;
  requestNo: string;
  supplierName: string;
  purchaserName: string;
  requestedBy: string;
  custodyHolderId: string;
  deductFromCustody: boolean;
  status: string;
  totalAmount: number;
  paidAmount: number;
  paymentMethod: string;
  effectiveDate: string;
  createdAt: string;
  purchasedAt: string;
  itemsSummary: string;
}

export interface CustodyStatementRow {
  id: string;
  kind: 'custody_entry' | 'purchase_deduction';
  holderUserId: string;
  holderName: string;
  timestamp: string;
  effectiveDate: string;
  title: string;
  subtitle: string;
  signedAmount: number; // + for custody in, - for purchase or treasury return
  absoluteAmount: number;
  runningBalanceAfter: number;
  paymentMethodLabel: string;
  recordedByName: string;
  entryRef?: CustodyEntryRow;
  purchaseRequestId?: string;
  purchaseRequestNo?: string;
}

export interface CustodyHolderWallet {
  userId: string;
  displayName: string;
  role: string;
  hasActiveCustody: boolean;
  firstCustodyAt: string | null;
  totalReceived: number;
  totalReturned: number;
  netCustodyFunded: number;
  totalSpentOnPurchases: number;
  deductedInvoicesCount: number;
  currentBalance: number; // Positive = cash remaining with employee, Negative = deficit owed TO employee
  status: 'inactive' | 'surplus' | 'settled' | 'deficit';
  statement: CustodyStatementRow[];
}

export interface CustodyOverviewSummary {
  wallets: CustodyHolderWallet[];
  activeWalletsCount: number;
  totalFundedAll: number;
  totalSpentAll: number;
  netBalanceAll: number;
  totalDeficitOwedToStaff: number;
  totalCashWithStaff: number;
  combinedStatement: CustodyStatementRow[];
}

const round2 = (n: number) => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;

export function getCustodyEntrySignedDelta(entryType: CustodyEntryType, amount: number): number {
  const clean = Math.abs(round2(amount));
  return entryType === 'return_to_treasury' ? -clean : clean;
}

export function computeCustodyOverview(params: {
  staff: CustodyStaffMember[];
  entries: CustodyEntryRow[];
  purchases: CustodyPurchaseItemInput[];
}): CustodyOverviewSummary {
  const { staff, entries, purchases } = params;

  const holderMap = new Map<string, CustodyStaffMember>();
  for (const s of staff) {
    if (s.userId) {
      holderMap.set(s.userId, s);
    }
  }
  for (const e of entries) {
    if (e.holderUserId && !holderMap.has(e.holderUserId)) {
      holderMap.set(e.holderUserId, {
        userId: e.holderUserId,
        displayName: e.holderName || 'مسؤول المشتريات',
        role: 'purchasing',
      });
    }
  }
  for (const p of purchases) {
    const holderId = p.custodyHolderId || p.requestedBy;
    if (p.deductFromCustody && holderId && !holderMap.has(holderId)) {
      holderMap.set(holderId, {
        userId: holderId,
        displayName: p.purchaserName || 'مسؤول المشتريات',
        role: 'purchasing',
      });
    }
  }

  const wallets: CustodyHolderWallet[] = [];
  const allStatements: CustodyStatementRow[] = [];

  for (const member of holderMap.values()) {
    const userEntries = entries.filter((e) => e.holderUserId === member.userId);
    const firstCustodyAt =
      userEntries.length > 0
        ? userEntries.reduce(
            (min, cur) => (!min || cur.createdAt < min ? cur.createdAt : min),
            '',
          )
        : null;

    const userPurchases = purchases.filter((p) => {
      if (!p.deductFromCustody) return false;
      if (p.status !== 'purchased_pending_receipt' && p.status !== 'approved') return false;
      if (round2(p.paidAmount) <= 0) return false;
      const attributedHolder = p.custodyHolderId || p.requestedBy;
      return attributedHolder === member.userId;
    });

    const hasActiveCustody = userEntries.length > 0 || userPurchases.length > 0;

    let totalReceived = 0;
    let totalReturned = 0;
    for (const e of userEntries) {
      if (e.entryType === 'return_to_treasury') {
        totalReturned = round2(totalReturned + e.amount);
      } else {
        totalReceived = round2(totalReceived + e.amount);
      }
    }

    const totalSpentOnPurchases = round2(
      userPurchases.reduce((sum, p) => sum + Math.max(0, round2(p.paidAmount)), 0),
    );
    const netCustodyFunded = round2(totalReceived - totalReturned);
    const currentBalance = round2(netCustodyFunded - totalSpentOnPurchases);

    // Build chronological events (oldest -> newest) for accurate running balance
    const rawEvents: Array<Omit<CustodyStatementRow, 'runningBalanceAfter'>> = [];

    for (const e of userEntries) {
      const signed = getCustodyEntrySignedDelta(e.entryType, e.amount);
      rawEvents.push({
        id: `entry-${e.id}`,
        kind: 'custody_entry',
        holderUserId: member.userId,
        holderName: member.displayName,
        timestamp: e.createdAt,
        effectiveDate: e.entryDate || toCairoDateString(e.createdAt),
        title: CUSTODY_ENTRY_TYPE_LABELS[e.entryType],
        subtitle: e.notes || `سُجلت بواسطة: ${e.recordedByName || member.displayName}`,
        signedAmount: signed,
        absoluteAmount: Math.abs(signed),
        paymentMethodLabel: CUSTODY_PAYMENT_METHOD_LABELS[e.paymentMethod] ?? e.paymentMethod,
        recordedByName: e.recordedByName || member.displayName,
        entryRef: e,
      });
    }

    for (const p of userPurchases) {
      const paid = round2(Math.max(0, p.paidAmount));
      const txTimestamp = p.purchasedAt || p.createdAt;
      const methodLabel =
        p.paymentMethod === 'bank_transfer'
          ? 'تحويل بنكي'
          : p.paymentMethod === 'credit'
            ? 'دفعة مقدمة'
            : 'نقدي (من العهدة)';
      rawEvents.push({
        id: `pur-${p.id}`,
        kind: 'purchase_deduction',
        holderUserId: member.userId,
        holderName: member.displayName,
        timestamp: txTimestamp,
        effectiveDate: p.effectiveDate || toCairoDateString(txTimestamp),
        title: `خصم فاتورة مشتريات (${p.requestNo})`,
        subtitle: [p.supplierName ? `المورد: ${p.supplierName}` : '', p.itemsSummary]
          .filter(Boolean)
          .join(' · '),
        signedAmount: -paid,
        absoluteAmount: paid,
        paymentMethodLabel: methodLabel,
        recordedByName: p.purchaserName || member.displayName,
        purchaseRequestId: p.id,
        purchaseRequestNo: p.requestNo,
      });
    }

    rawEvents.sort((a, b) => a.timestamp.localeCompare(b.timestamp));

    let running = 0;
    const chronologicalWithBalance: CustodyStatementRow[] = rawEvents.map((ev) => {
      running = round2(running + ev.signedAmount);
      return {
        ...ev,
        runningBalanceAfter: running,
      };
    });

    const newestFirstStatement = [...chronologicalWithBalance].reverse();
    allStatements.push(...newestFirstStatement);

    const status: CustodyHolderWallet['status'] = !hasActiveCustody
      ? 'inactive'
      : currentBalance < -0.009
        ? 'deficit'
        : currentBalance > 0.009
          ? 'surplus'
          : 'settled';

    wallets.push({
      userId: member.userId,
      displayName: member.displayName,
      role: member.role,
      hasActiveCustody,
      firstCustodyAt,
      totalReceived,
      totalReturned,
      netCustodyFunded,
      totalSpentOnPurchases,
      deductedInvoicesCount: userPurchases.length,
      currentBalance,
      status,
      statement: newestFirstStatement,
    });
  }

  // Sort wallets: active ones first, then by absolute balance desc, then name
  wallets.sort((a, b) => {
    if (a.hasActiveCustody !== b.hasActiveCustody) {
      return a.hasActiveCustody ? -1 : 1;
    }
    if (Math.abs(b.currentBalance) !== Math.abs(a.currentBalance)) {
      return Math.abs(b.currentBalance) - Math.abs(a.currentBalance);
    }
    return a.displayName.localeCompare(b.displayName, 'ar');
  });

  allStatements.sort((a, b) => b.timestamp.localeCompare(a.timestamp));

  const activeWallets = wallets.filter((w) => w.hasActiveCustody);
  const totalFundedAll = round2(activeWallets.reduce((s, w) => s + w.netCustodyFunded, 0));
  const totalSpentAll = round2(activeWallets.reduce((s, w) => s + w.totalSpentOnPurchases, 0));
  const netBalanceAll = round2(activeWallets.reduce((s, w) => s + w.currentBalance, 0));
  const totalDeficitOwedToStaff = round2(
    activeWallets
      .filter((w) => w.currentBalance < 0)
      .reduce((s, w) => s + Math.abs(w.currentBalance), 0),
  );
  const totalCashWithStaff = round2(
    activeWallets
      .filter((w) => w.currentBalance > 0)
      .reduce((s, w) => s + w.currentBalance, 0),
  );

  return {
    wallets,
    activeWalletsCount: activeWallets.length,
    totalFundedAll,
    totalSpentAll,
    netBalanceAll,
    totalDeficitOwedToStaff,
    totalCashWithStaff,
    combinedStatement: allStatements,
  };
}
