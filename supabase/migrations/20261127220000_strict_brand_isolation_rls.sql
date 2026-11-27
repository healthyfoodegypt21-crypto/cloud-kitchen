-- Strict per-user brand isolation across brands, orders, customers, menu hub, HR, and expenses.
-- Central shared warehouse tables continue using public.can_access_brand where brand_id may be NULL.

CREATE OR REPLACE FUNCTION public.has_strict_brand_access(_brand_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.has_role(auth.uid(), 'owner')
    OR (
      _brand_id IS NOT NULL
      AND _brand_id IN (
        SELECT uba.brand_id
        FROM public.user_brand_access AS uba
        WHERE uba.user_id = auth.uid()
      )
    )
$$;

CREATE OR REPLACE FUNCTION public.can_access_menu_company(_company_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.has_role(auth.uid(), 'owner')
    OR EXISTS (
      SELECT 1
      FROM public.menu_companies AS mc
      JOIN public.brands AS b
        ON lower(btrim(b.name)) = lower(btrim(mc.name))
      JOIN public.user_brand_access AS uba
        ON uba.brand_id = b.id
      WHERE mc.id = _company_id
        AND uba.user_id = auth.uid()
    )
$$;

-- 1. Brands: non-owner users only see brands explicitly granted in user_brand_access
DROP POLICY IF EXISTS "Authenticated users can view brands" ON public.brands;
DROP POLICY IF EXISTS "Authenticated users can view accessible brands" ON public.brands;
CREATE POLICY "Authenticated users can view accessible brands"
  ON public.brands FOR SELECT TO authenticated
  USING (public.has_strict_brand_access(id));

-- 2. Orders: strict brand isolation (no NULL brand_id leakage to non-owners)
DROP POLICY IF EXISTS "Users can view orders for their brands" ON public.orders;
DROP POLICY IF EXISTS "Users can create orders" ON public.orders;
DROP POLICY IF EXISTS "Users can update orders" ON public.orders;
DROP POLICY IF EXISTS "Users can view assigned or accessible orders" ON public.orders;
DROP POLICY IF EXISTS "Users can insert orders for accessible brands" ON public.orders;
DROP POLICY IF EXISTS "Users can update assigned or accessible orders" ON public.orders;

CREATE POLICY "Users can view assigned or accessible orders"
  ON public.orders FOR SELECT TO authenticated
  USING (
    assigned_to = auth.uid()
    OR public.has_role(auth.uid(), 'owner')
    OR (NOT public.has_role(auth.uid(), 'delivery') AND public.has_strict_brand_access(brand_id))
  );

CREATE POLICY "Users can insert orders for accessible brands"
  ON public.orders FOR INSERT TO authenticated
  WITH CHECK (public.has_strict_brand_access(brand_id));

CREATE POLICY "Users can update assigned or accessible orders"
  ON public.orders FOR UPDATE TO authenticated
  USING (
    assigned_to = auth.uid()
    OR public.has_role(auth.uid(), 'owner')
    OR (NOT public.has_role(auth.uid(), 'delivery') AND public.has_strict_brand_access(brand_id))
  )
  WITH CHECK (
    assigned_to = auth.uid()
    OR public.has_role(auth.uid(), 'owner')
    OR (NOT public.has_role(auth.uid(), 'delivery') AND public.has_strict_brand_access(brand_id))
  );

-- 3. Customers: strict brand isolation
DROP POLICY IF EXISTS "Users can view customers for their brands" ON public.customers;
DROP POLICY IF EXISTS "Users can create customers" ON public.customers;
DROP POLICY IF EXISTS "Users can update customers" ON public.customers;

CREATE POLICY "Users can view customers for their brands"
  ON public.customers FOR SELECT TO authenticated
  USING (public.has_strict_brand_access(brand_id));

CREATE POLICY "Users can create customers"
  ON public.customers FOR INSERT TO authenticated
  WITH CHECK (public.has_strict_brand_access(brand_id));

CREATE POLICY "Users can update customers"
  ON public.customers FOR UPDATE TO authenticated
  USING (public.has_strict_brand_access(brand_id))
  WITH CHECK (public.has_strict_brand_access(brand_id));

-- 4. HR & Employees: strict brand isolation
DO $$
BEGIN
  IF to_regclass('public.employees') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Users can view employees" ON public.employees;
    DROP POLICY IF EXISTS "Users can manage employees" ON public.employees;
    CREATE POLICY "Users can view employees"
      ON public.employees FOR SELECT TO authenticated
      USING (public.has_strict_brand_access(brand_id));
    CREATE POLICY "Users can manage employees"
      ON public.employees FOR ALL TO authenticated
      USING (public.has_strict_brand_access(brand_id))
      WITH CHECK (public.has_strict_brand_access(brand_id));
  END IF;

  IF to_regclass('public.hr_settings') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Users can view HR settings" ON public.hr_settings;
    DROP POLICY IF EXISTS "Users can manage HR settings" ON public.hr_settings;
    CREATE POLICY "Users can view HR settings"
      ON public.hr_settings FOR SELECT TO authenticated
      USING (public.has_strict_brand_access(brand_id));
    CREATE POLICY "Users can manage HR settings"
      ON public.hr_settings FOR ALL TO authenticated
      USING (public.has_strict_brand_access(brand_id))
      WITH CHECK (public.has_strict_brand_access(brand_id));
  END IF;

  IF to_regclass('public.hr_month_locks') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Users can view HR month locks" ON public.hr_month_locks;
    DROP POLICY IF EXISTS "Users can manage HR month locks" ON public.hr_month_locks;
    CREATE POLICY "Users can view HR month locks"
      ON public.hr_month_locks FOR SELECT TO authenticated
      USING (public.has_strict_brand_access(brand_id));
    CREATE POLICY "Users can manage HR month locks"
      ON public.hr_month_locks FOR ALL TO authenticated
      USING (public.has_strict_brand_access(brand_id))
      WITH CHECK (public.has_strict_brand_access(brand_id));
  END IF;

  IF to_regclass('public.hr_advances') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Users can view HR advances" ON public.hr_advances;
    DROP POLICY IF EXISTS "Users can manage HR advances" ON public.hr_advances;
    CREATE POLICY "Users can view HR advances"
      ON public.hr_advances FOR SELECT TO authenticated
      USING (EXISTS (SELECT 1 FROM public.employees e WHERE e.id = employee_id AND public.has_strict_brand_access(e.brand_id)));
    CREATE POLICY "Users can manage HR advances"
      ON public.hr_advances FOR ALL TO authenticated
      USING (EXISTS (SELECT 1 FROM public.employees e WHERE e.id = employee_id AND public.has_strict_brand_access(e.brand_id)))
      WITH CHECK (EXISTS (SELECT 1 FROM public.employees e WHERE e.id = employee_id AND public.has_strict_brand_access(e.brand_id)));
  END IF;

  IF to_regclass('public.hr_deductions') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Users can view HR deductions" ON public.hr_deductions;
    DROP POLICY IF EXISTS "Users can manage HR deductions" ON public.hr_deductions;
    CREATE POLICY "Users can view HR deductions"
      ON public.hr_deductions FOR SELECT TO authenticated
      USING (EXISTS (SELECT 1 FROM public.employees e WHERE e.id = employee_id AND public.has_strict_brand_access(e.brand_id)));
    CREATE POLICY "Users can manage HR deductions"
      ON public.hr_deductions FOR ALL TO authenticated
      USING (EXISTS (SELECT 1 FROM public.employees e WHERE e.id = employee_id AND public.has_strict_brand_access(e.brand_id)))
      WITH CHECK (EXISTS (SELECT 1 FROM public.employees e WHERE e.id = employee_id AND public.has_strict_brand_access(e.brand_id)));
  END IF;

  IF to_regclass('public.hr_bonuses') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Users can view HR bonuses" ON public.hr_bonuses;
    DROP POLICY IF EXISTS "Users can manage HR bonuses" ON public.hr_bonuses;
    CREATE POLICY "Users can view HR bonuses"
      ON public.hr_bonuses FOR SELECT TO authenticated
      USING (EXISTS (SELECT 1 FROM public.employees e WHERE e.id = employee_id AND public.has_strict_brand_access(e.brand_id)));
    CREATE POLICY "Users can manage HR bonuses"
      ON public.hr_bonuses FOR ALL TO authenticated
      USING (EXISTS (SELECT 1 FROM public.employees e WHERE e.id = employee_id AND public.has_strict_brand_access(e.brand_id)))
      WITH CHECK (EXISTS (SELECT 1 FROM public.employees e WHERE e.id = employee_id AND public.has_strict_brand_access(e.brand_id)));
  END IF;
END;
$$;

-- 5. Expenses & Finance: strict brand isolation for non-owners
DO $$
BEGIN
  IF to_regclass('public.expenses') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Users can view expenses" ON public.expenses;
    DROP POLICY IF EXISTS "Users can manage expenses" ON public.expenses;
    DROP POLICY IF EXISTS "Finance users view expenses" ON public.expenses;
    DROP POLICY IF EXISTS "Finance users manage expenses" ON public.expenses;

    CREATE POLICY "Users can view expenses"
      ON public.expenses FOR SELECT TO authenticated
      USING (public.has_strict_brand_access(brand_id));

    CREATE POLICY "Users can manage expenses"
      ON public.expenses FOR ALL TO authenticated
      USING (public.has_strict_brand_access(brand_id))
      WITH CHECK (public.has_strict_brand_access(brand_id));
  END IF;

  IF to_regclass('public.expense_allocations') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Finance users view allocations" ON public.expense_allocations;
    DROP POLICY IF EXISTS "Finance users manage allocations" ON public.expense_allocations;

    CREATE POLICY "Finance users view allocations"
      ON public.expense_allocations FOR SELECT TO authenticated
      USING (public.has_strict_brand_access(company_id));

    CREATE POLICY "Finance users manage allocations"
      ON public.expense_allocations FOR ALL TO authenticated
      USING (public.has_strict_brand_access(company_id))
      WITH CHECK (public.has_strict_brand_access(company_id));
  END IF;

  IF to_regclass('public.recurring_expenses') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Finance users view recurring expenses" ON public.recurring_expenses;
    DROP POLICY IF EXISTS "Finance users manage recurring expenses" ON public.recurring_expenses;

    CREATE POLICY "Finance users view recurring expenses"
      ON public.recurring_expenses FOR SELECT TO authenticated
      USING (public.has_strict_brand_access(company_id));

    CREATE POLICY "Finance users manage recurring expenses"
      ON public.recurring_expenses FOR ALL TO authenticated
      USING (public.has_strict_brand_access(company_id))
      WITH CHECK (public.has_strict_brand_access(company_id));
  END IF;
END;
$$;

-- 6. Menu Companies & Child Tables: scoped to accessible brands
DO $$
BEGIN
  IF to_regclass('public.menu_companies') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Companies menus page access can view companies" ON public.menu_companies;
    DROP POLICY IF EXISTS "Companies menus page access can manage companies" ON public.menu_companies;
    DROP POLICY IF EXISTS "Unified menu hub can view companies" ON public.menu_companies;
    DROP POLICY IF EXISTS "Unified menu hub can manage companies" ON public.menu_companies;

    CREATE POLICY "Unified menu hub can view companies"
      ON public.menu_companies FOR SELECT TO authenticated
      USING (
        public.has_role(auth.uid(), 'owner')
        OR (
          (
            public.has_page_permission(auth.uid(), 'menu-packages')
            OR public.has_page_permission(auth.uid(), 'companies-menus')
            OR public.has_page_permission(auth.uid(), 'kitchen')
          )
          AND public.can_access_menu_company(id)
        )
      );

    CREATE POLICY "Unified menu hub can manage companies"
      ON public.menu_companies FOR ALL TO authenticated
      USING (
        public.has_role(auth.uid(), 'owner')
        OR (
          (
            public.has_page_permission(auth.uid(), 'menu-packages')
            OR public.has_page_permission(auth.uid(), 'companies-menus')
          )
          AND public.can_access_menu_company(id)
        )
      )
      WITH CHECK (
        public.has_role(auth.uid(), 'owner')
        OR (
          (
            public.has_page_permission(auth.uid(), 'menu-packages')
            OR public.has_page_permission(auth.uid(), 'companies-menus')
          )
          AND (
            EXISTS (
              SELECT 1
              FROM public.brands AS b
              JOIN public.user_brand_access AS uba ON uba.brand_id = b.id
              WHERE uba.user_id = auth.uid()
                AND lower(btrim(b.name)) = lower(btrim(name))
            )
          )
        )
      );
  END IF;

  IF to_regclass('public.menu_company_categories') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Companies menus page access can view categories" ON public.menu_company_categories;
    DROP POLICY IF EXISTS "Companies menus page access can manage categories" ON public.menu_company_categories;
    DROP POLICY IF EXISTS "Unified menu hub can view categories" ON public.menu_company_categories;
    DROP POLICY IF EXISTS "Unified menu hub can manage categories" ON public.menu_company_categories;

    CREATE POLICY "Unified menu hub can view categories"
      ON public.menu_company_categories FOR SELECT TO authenticated
      USING (public.can_access_menu_company(company_id));

    CREATE POLICY "Unified menu hub can manage categories"
      ON public.menu_company_categories FOR ALL TO authenticated
      USING (
        public.has_role(auth.uid(), 'owner')
        OR (
          (
            public.has_page_permission(auth.uid(), 'menu-packages')
            OR public.has_page_permission(auth.uid(), 'companies-menus')
          )
          AND public.can_access_menu_company(company_id)
        )
      )
      WITH CHECK (
        public.has_role(auth.uid(), 'owner')
        OR (
          (
            public.has_page_permission(auth.uid(), 'menu-packages')
            OR public.has_page_permission(auth.uid(), 'companies-menus')
          )
          AND public.can_access_menu_company(company_id)
        )
      );
  END IF;

  IF to_regclass('public.menu_company_meals') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Companies menus page access can view meals" ON public.menu_company_meals;
    DROP POLICY IF EXISTS "Companies menus page access can manage meals" ON public.menu_company_meals;
    DROP POLICY IF EXISTS "Unified menu hub can view meals" ON public.menu_company_meals;
    DROP POLICY IF EXISTS "Unified menu hub can manage meals" ON public.menu_company_meals;

    CREATE POLICY "Unified menu hub can view meals"
      ON public.menu_company_meals FOR SELECT TO authenticated
      USING (public.can_access_menu_company(company_id));

    CREATE POLICY "Unified menu hub can manage meals"
      ON public.menu_company_meals FOR ALL TO authenticated
      USING (
        public.has_role(auth.uid(), 'owner')
        OR (
          (
            public.has_page_permission(auth.uid(), 'menu-packages')
            OR public.has_page_permission(auth.uid(), 'companies-menus')
          )
          AND public.can_access_menu_company(company_id)
        )
      )
      WITH CHECK (
        public.has_role(auth.uid(), 'owner')
        OR (
          (
            public.has_page_permission(auth.uid(), 'menu-packages')
            OR public.has_page_permission(auth.uid(), 'companies-menus')
          )
          AND public.can_access_menu_company(company_id)
        )
      );
  END IF;

  IF to_regclass('public.menu_ingredients') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Companies menus page access can view ingredients" ON public.menu_ingredients;
    DROP POLICY IF EXISTS "Companies menus page access can manage ingredients" ON public.menu_ingredients;
    DROP POLICY IF EXISTS "Unified menu hub can view ingredients" ON public.menu_ingredients;
    DROP POLICY IF EXISTS "Unified menu hub can manage ingredients" ON public.menu_ingredients;

    CREATE POLICY "Unified menu hub can view ingredients"
      ON public.menu_ingredients FOR SELECT TO authenticated
      USING (public.can_access_menu_company(company_id));

    CREATE POLICY "Unified menu hub can manage ingredients"
      ON public.menu_ingredients FOR ALL TO authenticated
      USING (
        public.has_role(auth.uid(), 'owner')
        OR (
          (
            public.has_page_permission(auth.uid(), 'menu-packages')
            OR public.has_page_permission(auth.uid(), 'companies-menus')
          )
          AND public.can_access_menu_company(company_id)
        )
      )
      WITH CHECK (
        public.has_role(auth.uid(), 'owner')
        OR (
          (
            public.has_page_permission(auth.uid(), 'menu-packages')
            OR public.has_page_permission(auth.uid(), 'companies-menus')
          )
          AND public.can_access_menu_company(company_id)
        )
      );
  END IF;

  IF to_regclass('public.menu_meal_ingredients') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Companies menus page access can view meal ingredients" ON public.menu_meal_ingredients;
    DROP POLICY IF EXISTS "Companies menus page access can manage meal ingredients" ON public.menu_meal_ingredients;
    DROP POLICY IF EXISTS "Unified menu hub can view meal ingredients" ON public.menu_meal_ingredients;
    DROP POLICY IF EXISTS "Unified menu hub can manage meal ingredients" ON public.menu_meal_ingredients;

    CREATE POLICY "Unified menu hub can view meal ingredients"
      ON public.menu_meal_ingredients FOR SELECT TO authenticated
      USING (
        EXISTS (
          SELECT 1
          FROM public.menu_company_meals AS mcm
          WHERE mcm.id = meal_id
            AND public.can_access_menu_company(mcm.company_id)
        )
      );

    CREATE POLICY "Unified menu hub can manage meal ingredients"
      ON public.menu_meal_ingredients FOR ALL TO authenticated
      USING (
        public.has_role(auth.uid(), 'owner')
        OR (
          (
            public.has_page_permission(auth.uid(), 'menu-packages')
            OR public.has_page_permission(auth.uid(), 'companies-menus')
          )
          AND EXISTS (
            SELECT 1
            FROM public.menu_company_meals AS mcm
            WHERE mcm.id = meal_id
              AND public.can_access_menu_company(mcm.company_id)
          )
        )
      )
      WITH CHECK (
        public.has_role(auth.uid(), 'owner')
        OR (
          (
            public.has_page_permission(auth.uid(), 'menu-packages')
            OR public.has_page_permission(auth.uid(), 'companies-menus')
          )
          AND EXISTS (
            SELECT 1
            FROM public.menu_company_meals AS mcm
            WHERE mcm.id = meal_id
              AND public.can_access_menu_company(mcm.company_id)
          )
        )
      );
  END IF;
END;
$$;
