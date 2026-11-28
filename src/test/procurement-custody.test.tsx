import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ProcurementCustodyPanel from '@/components/procurement/ProcurementCustodyPanel';
import {
  computeCustodyOverview,
  type CustodyEntryRow,
  type CustodyPurchaseItemInput,
  type CustodyStaffMember,
} from '@/lib/procurementCustodyEngine';

const mockRpc = vi.fn();

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    rpc: (...args: unknown[]) => mockRpc(...args),
  },
}));

const STAFF: CustodyStaffMember[] = [
  { userId: 'user-yassen', displayName: 'Yassen', role: 'purchasing' },
  { userId: 'user-beshoy', displayName: 'Beshoy Ashraf', role: 'branch_manager' },
];

describe('Procurement Petty Cash / Custody System', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRpc.mockResolvedValue({ data: 'entry-new', error: null });
  });

  it('isolates custody per user, ignores pre-custody historical invoices, deducts paid amounts, and surfaces negative deficit', () => {
    const entries: CustodyEntryRow[] = [
      {
        id: 'c-1',
        holderUserId: 'user-yassen',
        holderName: 'Yassen',
        entryType: 'handover',
        amount: 5000,
        paymentMethod: 'cash',
        entryDate: '2026-11-28',
        notes: 'عهدة أول الأسبوع',
        recordedBy: 'user-owner',
        recordedByName: 'Maikel',
        createdAt: '2026-11-28T10:00:00.000Z',
      },
      {
        id: 'c-2',
        holderUserId: 'user-beshoy',
        holderName: 'Beshoy Ashraf',
        entryType: 'handover',
        amount: 2000,
        paymentMethod: 'wallet',
        entryDate: '2026-11-28',
        notes: 'عهدة طوارئ',
        recordedBy: 'user-beshoy',
        recordedByName: 'Beshoy Ashraf',
        createdAt: '2026-11-28T11:00:00.000Z',
      },
    ];

    const purchases: CustodyPurchaseItemInput[] = [
      // Historical invoice before custody system (deductFromCustody = false) -> ignored
      {
        id: 'old-req',
        requestNo: 'DIR-OLD-001',
        supplierName: 'مورد قديم',
        purchaserName: 'Yassen',
        requestedBy: 'user-yassen',
        custodyHolderId: 'user-yassen',
        deductFromCustody: false,
        status: 'approved',
        totalAmount: 4650,
        paidAmount: 4650,
        paymentMethod: 'cash',
        effectiveDate: '2026-11-23',
        createdAt: '2026-11-23T09:00:00.000Z',
        purchasedAt: '2026-11-23T09:00:00.000Z',
        itemsSummary: 'صدور دجاج',
      },
      // Active invoice 1 by Yassen -> deducts 1,800 -> remaining 3,200
      {
        id: 'new-req-1',
        requestNo: 'DIR-NEW-001',
        supplierName: 'مزارع الدلتا',
        purchaserName: 'Yassen',
        requestedBy: 'user-yassen',
        custodyHolderId: 'user-yassen',
        deductFromCustody: true,
        status: 'approved',
        totalAmount: 1800,
        paidAmount: 1800,
        paymentMethod: 'cash',
        effectiveDate: '2026-11-28',
        createdAt: '2026-11-28T12:00:00.000Z',
        purchasedAt: '2026-11-28T12:00:00.000Z',
        itemsSummary: 'خضروات طازجة',
      },
      // Active invoice 2 by Yassen exceeding custody -> deducts 3,500 -> remaining -300 (deficit)
      {
        id: 'new-req-2',
        requestNo: 'DIR-NEW-002',
        supplierName: 'مورد اللحوم',
        purchaserName: 'Yassen',
        requestedBy: 'user-yassen',
        custodyHolderId: 'user-yassen',
        deductFromCustody: true,
        status: 'approved',
        totalAmount: 3500,
        paidAmount: 3500,
        paymentMethod: 'cash',
        effectiveDate: '2026-11-28',
        createdAt: '2026-11-28T14:00:00.000Z',
        purchasedAt: '2026-11-28T14:00:00.000Z',
        itemsSummary: 'لحم بقري',
      },
      // Cancelled / returned invoice -> ignored
      {
        id: 'cancelled-req',
        requestNo: 'DIR-CANC-003',
        supplierName: 'مورد ملغي',
        purchaserName: 'Yassen',
        requestedBy: 'user-yassen',
        custodyHolderId: 'user-yassen',
        deductFromCustody: true,
        status: 'rejected',
        totalAmount: 900,
        paidAmount: 900,
        paymentMethod: 'cash',
        effectiveDate: '2026-11-28',
        createdAt: '2026-11-28T15:00:00.000Z',
        purchasedAt: '2026-11-28T15:00:00.000Z',
        itemsSummary: 'جبن',
      },
    ];

    const summary = computeCustodyOverview({ staff: STAFF, entries, purchases });

    const yassen = summary.wallets.find((w) => w.userId === 'user-yassen')!;
    const beshoy = summary.wallets.find((w) => w.userId === 'user-beshoy')!;

    expect(yassen.netCustodyFunded).toBe(5000);
    expect(yassen.totalSpentOnPurchases).toBe(5300);
    expect(yassen.deductedInvoicesCount).toBe(2);
    expect(yassen.currentBalance).toBe(-300);
    expect(yassen.status).toBe('deficit');
    // Chronological running balances (newest first: -300 after req-2, 3200 after req-1, 5000 after handover)
    expect(yassen.statement.map((r) => r.runningBalanceAfter)).toEqual([-300, 3200, 5000]);

    // Beshoy's custody is completely isolated from Yassen's purchases
    expect(beshoy.netCustodyFunded).toBe(2000);
    expect(beshoy.totalSpentOnPurchases).toBe(0);
    expect(beshoy.currentBalance).toBe(2000);
    expect(beshoy.status).toBe('surplus');

    // Executive totals for Owner
    expect(summary.totalFundedAll).toBe(7000);
    expect(summary.totalSpentAll).toBe(5300);
    expect(summary.totalCashWithStaff).toBe(2000);
    expect(summary.totalDeficitOwedToStaff).toBe(300);
  });

  it('lets purchasing officer record their own received custody directly', async () => {
    const emptyOverview = computeCustodyOverview({ staff: [STAFF[0]], entries: [], purchases: [] });
    const onRefresh = vi.fn();

    render(
      <ProcurementCustodyPanel
        brandId="brand-central"
        currentUserId="user-yassen"
        currentUserName="Yassen"
        isOwner={false}
        staff={[STAFF[0]]}
        overview={emptyOverview}
        onRefresh={onRefresh}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /\+ تسجيل استلام عهدة جديدة/i }));

    fireEvent.change(screen.getByLabelText(/المبلغ/i), { target: { value: '3500' } });
    fireEvent.change(screen.getByLabelText(/ملاحظات/i), {
      target: { value: 'عهدة مشتريات اليوم' },
    });

    fireEvent.click(screen.getByRole('button', { name: /حفظ وتحديث العهدة/i }));

    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledTimes(1);
    });

    expect(mockRpc).toHaveBeenCalledWith(
      'procurement_record_custody_entry',
      expect.objectContaining({
        _brand_id: 'brand-central',
        _holder_user_id: 'user-yassen',
        _entry_type: 'handover',
        _amount: 3500,
        _payment_method: 'cash',
        _notes: 'عهدة مشتريات اليوم',
      }),
    );
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });
});
