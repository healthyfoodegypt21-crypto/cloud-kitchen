import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import OwnerPurchaseEditDialog, {
  type EditablePurchaseRequest,
} from '@/components/procurement/OwnerPurchaseEditDialog';

const mockRpc = vi.fn();

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    rpc: (...args: unknown[]) => mockRpc(...args),
  },
}));

const SAMPLE_PURCHASE: EditablePurchaseRequest = {
  id: 'cad3955e-af2b-45a4-903f-1d3c0d8efe01',
  requestNo: 'DIR-20261128-111543-e2ca',
  supplierName: 'مورد الألبان',
  invoiceNumber: 'INV-101',
  status: 'approved',
  subtotalAmount: 122768,
  taxAmount: 0,
  discountAmount: 0,
  totalAmount: 122768,
  paidAmount: 122768,
  paymentMethod: 'cash',
  lines: [
    {
      id: 'line-vanilla',
      itemId: 'item-vanilla',
      itemName: 'فنليا كوكس',
      itemCode: 'فنليا-كوكس-39085',
      unit: 'packet',
      quantity: '2',
      unitCost: '1',
      receivedQuantity: 2,
    },
    {
      id: 'line-cheese',
      itemId: 'item-cheese',
      itemName: 'كنده قريش وزن',
      itemCode: 'كنده-قريش--40506',
      unit: 'kg',
      quantity: '1295',
      unitCost: '94.8',
      receivedQuantity: 1295,
    },
  ],
};

describe('OwnerPurchaseEditDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRpc.mockResolvedValue({ data: { ok: true }, error: null });
  });

  it('allows owner to correct an erroneous purchase quantity and syncs total + paid amount via RPC', async () => {
    const onClose = vi.fn();
    const onSaved = vi.fn();

    render(
      <OwnerPurchaseEditDialog
        target={SAMPLE_PURCHASE}
        onClose={onClose}
        onSaved={onSaved}
      />,
    );

    expect(screen.getByText(/DIR-20261128-111543-e2ca/)).toBeInTheDocument();

    const cheeseQtyInput = screen.getByLabelText('الكمية الصحيحة للصنف كنده قريش وزن');
    fireEvent.change(cheeseQtyInput, { target: { value: '1.295' } });

    fireEvent.click(
      screen.getByRole('button', { name: /حفظ التصحيح وتحديث المخزون/i }),
    );

    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledTimes(1);
    });

    expect(mockRpc).toHaveBeenCalledWith('inventory_owner_correct_purchase', {
      _request_id: 'cad3955e-af2b-45a4-903f-1d3c0d8efe01',
      _lines: [
        {
          line_id: 'line-vanilla',
          item_id: 'item-vanilla',
          quantity: 2,
          unit_cost: 1,
        },
        {
          line_id: 'line-cheese',
          item_id: 'item-cheese',
          quantity: 1.295,
          unit_cost: 94.8,
        },
      ],
      _reason: 'تصحيح خطأ إدخال الكمية',
      _tax_amount: 0,
      _discount_amount: 0,
      _paid_amount: 124.77,
      _payment_method: 'cash',
      _supplier_name: 'مورد الألبان',
      _invoice_number: 'INV-101',
    });

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onSaved).toHaveBeenCalledTimes(1);
  });
});
