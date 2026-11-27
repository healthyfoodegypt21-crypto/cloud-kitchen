import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import OrdersPage from '@/pages/Orders';
import KitchenPage from '@/pages/Kitchen';
import { getTodayDateValue } from '@/lib/utils';
import type { Order } from '@/types/order';
import type { Brand } from '@/hooks/useBrands';

const mockUseAuth = vi.fn();

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock('@/components/NewOrderDialog', () => ({
  default: () => <button type="button">إضافة أوردر جديد</button>,
}));

vi.mock('@/components/OrderSheetImportDialog', () => ({
  default: () => <button type="button">استيراد طلبات</button>,
}));

const today = getTodayDateValue();

const BRANDS: Brand[] = [
  { id: 'brand-hf', name: 'Healthy Food', color: '#22c55e' },
  { id: 'brand-hs', name: 'Healthy Station', color: '#3b82f6' },
  { id: 'brand-pb', name: 'Protein Box', color: '#f59e0b' },
];

const SAMPLE_ORDERS: Order[] = [
  {
    id: 'ord-hs',
    order_number: 'ORD-HS-1',
    customer_name: 'عميل هيلثي ستيشن',
    phone: '01011111111',
    phone_secondary: '',
    address: 'مدينة نصر',
    address_house_number: '',
    address_street: '',
    address_area: '',
    address_floor: '',
    address_apartment: '',
    execution_date: today,
    order_mode: 'package',
    package: 'باقة الغداء',
    package_plan_id: null,
    meal_type: 'lunch',
    notes: '',
    status: 'new',
    created_at: `${today}T09:00:00.000Z`,
    price: 500,
    selected_meal_ids: [],
    source: 'website',
    brand_id: 'brand-hs',
    created_by: null,
  },
  {
    id: 'ord-pb',
    order_number: 'ORD-PB-1',
    customer_name: 'عميل بروتين بوكس',
    phone: '01022222222',
    phone_secondary: '',
    address: 'التجمع',
    address_house_number: '',
    address_street: '',
    address_area: '',
    address_floor: '',
    address_apartment: '',
    execution_date: today,
    order_mode: 'package',
    package: 'باقة ضخامة',
    package_plan_id: null,
    meal_type: 'full_day',
    notes: '',
    status: 'new',
    created_at: `${today}T10:00:00.000Z`,
    price: 900,
    selected_meal_ids: [],
    source: 'instagram',
    brand_id: 'brand-pb',
    created_by: null,
  },
  {
    id: 'ord-null',
    order_number: 'ORD-NULL-1',
    customer_name: 'عميل بدون براند',
    phone: '01033333333',
    phone_secondary: '',
    address: 'المعادي',
    address_house_number: '',
    address_street: '',
    address_area: '',
    address_floor: '',
    address_apartment: '',
    execution_date: today,
    order_mode: 'package',
    package: 'باقة تجريبية',
    package_plan_id: null,
    meal_type: 'lunch',
    notes: '',
    status: 'new',
    created_at: `${today}T11:00:00.000Z`,
    price: 400,
    selected_meal_ids: [],
    source: 'other',
    brand_id: null,
    created_by: null,
  },
];

describe('Strict Brand Isolation across pages', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('locks single-brand call center user to their assigned brand on Orders and hides All-Brands & other-brand orders', () => {
    mockUseAuth.mockReturnValue({
      user: { id: 'user-mona' },
      role: 'Call-Center',
      brandIds: ['brand-hs'],
      pagePermissions: ['orders'],
      isDemoMode: false,
    });

    render(
      <MemoryRouter>
        <OrdersPage
          orders={SAMPLE_ORDERS}
          loading={false}
          onRefresh={vi.fn()}
          addOrder={vi.fn()}
          saveImportedOrder={vi.fn()}
          updateOrder={vi.fn()}
          updateStatus={vi.fn()}
          updateOrdersStatus={vi.fn()}
          seedDemoOrders={vi.fn()}
          brands={[BRANDS[1]]}
          meals={[]}
          packages={[]}
        />
      </MemoryRouter>,
    );

    expect(screen.getAllByText('Healthy Station').length).toBeGreaterThan(0);
    expect(screen.queryByText('كل العلامات')).not.toBeInTheDocument();
    expect(screen.queryByText('Healthy Food')).not.toBeInTheDocument();
    expect(screen.queryByText('Protein Box')).not.toBeInTheDocument();

    expect(screen.getAllByText('عميل هيلثي ستيشن').length).toBeGreaterThan(0);
    expect(screen.queryByText('عميل بروتين بوكس')).not.toBeInTheDocument();
    expect(screen.queryByText('عميل بدون براند')).not.toBeInTheDocument();
  });

  it('locks single-brand user on Kitchen and hides All-Brands / combined-company options', () => {
    mockUseAuth.mockReturnValue({
      user: { id: 'user-mona' },
      role: 'kitchen',
      brandIds: ['brand-hs'],
      pagePermissions: ['kitchen'],
      isDemoMode: false,
    });

    render(
      <MemoryRouter>
        <KitchenPage
          brands={[BRANDS[1]]}
          brandsLoading={false}
          orders={SAMPLE_ORDERS}
          ordersLoading={false}
          meals={[]}
          packages={[]}
          catalogLoading={false}
          seedDemoOrders={vi.fn()}
        />
      </MemoryRouter>,
    );

    expect(screen.getAllByText('Healthy Station').length).toBeGreaterThan(0);
    expect(screen.queryByText('كل البراندات')).not.toBeInTheDocument();
    expect(screen.queryByText('مجمع كل الشركات')).not.toBeInTheDocument();
  });

  it('keeps All-Brands selector and cross-brand visibility for owner accounts', () => {
    mockUseAuth.mockReturnValue({
      user: { id: 'user-owner' },
      role: 'owner',
      brandIds: [],
      pagePermissions: ['orders'],
      isDemoMode: false,
    });

    render(
      <MemoryRouter>
        <OrdersPage
          orders={SAMPLE_ORDERS}
          loading={false}
          onRefresh={vi.fn()}
          addOrder={vi.fn()}
          saveImportedOrder={vi.fn()}
          updateOrder={vi.fn()}
          updateStatus={vi.fn()}
          updateOrdersStatus={vi.fn()}
          seedDemoOrders={vi.fn()}
          brands={BRANDS}
          meals={[]}
          packages={[]}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText('كل العلامات')).toBeInTheDocument();
    expect(screen.getAllByText('عميل هيلثي ستيشن').length).toBeGreaterThan(0);
    expect(screen.getAllByText('عميل بروتين بوكس').length).toBeGreaterThan(0);
    expect(screen.getAllByText('عميل بدون براند').length).toBeGreaterThan(0);
  });
});
