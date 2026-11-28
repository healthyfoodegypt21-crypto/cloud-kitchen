-- =============================================================================
-- Per-User Procurement Petty Cash / Custody System (نظام عهدة المشتريات)
-- - Each purchasing employee has an isolated custody wallet (Owner sees all).
-- - Both Owner and the Purchasing Officer can record received custody.
-- - Purchases executed after the employee's first custody entry automatically
--   deduct their paid_amount from that employee's custody (historical invoices
--   prior to first custody remain untouched).
-- - Over-spending is permitted and surfaces a negative balance (employee reimbursement due).
-- =============================================================================

-- 1. Custody Entries Table (Handovers, Deficit Reimbursements, Treasury Returns)
CREATE TABLE IF NOT EXISTS public.procurement_custody_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id uuid NOT NULL REFERENCES public.brands(id) ON DELETE CASCADE,
  holder_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  holder_name text NOT NULL DEFAULT '',
  entry_type text NOT NULL DEFAULT 'handover'
    CHECK (entry_type IN ('handover', 'reimbursement', 'return_to_treasury')),
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  payment_method text NOT NULL DEFAULT 'cash'
    CHECK (payment_method IN ('cash', 'bank_transfer', 'wallet')),
  entry_date date NOT NULL DEFAULT CURRENT_DATE,
  notes text NOT NULL DEFAULT '',
  recorded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  recorded_by_name text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_procurement_custody_brand_holder_created
  ON public.procurement_custody_entries (brand_id, holder_user_id, created_at DESC);

ALTER TABLE public.procurement_custody_entries ENABLE ROW LEVEL SECURITY;

DROP TRIGGER IF EXISTS set_procurement_custody_entries_updated_at ON public.procurement_custody_entries;
CREATE TRIGGER set_procurement_custody_entries_updated_at
  BEFORE UPDATE ON public.procurement_custody_entries
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS audit_procurement_custody_entries ON public.procurement_custody_entries;
CREATE TRIGGER audit_procurement_custody_entries
  AFTER INSERT OR UPDATE OR DELETE ON public.procurement_custody_entries
  FOR EACH ROW EXECUTE FUNCTION public.erp_audit_log();

DROP POLICY IF EXISTS "Custody view policy" ON public.procurement_custody_entries;
CREATE POLICY "Custody view policy"
  ON public.procurement_custody_entries FOR SELECT TO authenticated
  USING (
    public.has_role(auth.uid(), 'owner')
    OR (
      holder_user_id = auth.uid()
      AND public.can_operate_procurement_or_inventory(brand_id)
    )
  );

-- Enable Realtime on procurement_custody_entries
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_rel pr
    JOIN pg_class c ON c.oid = pr.prrelid
    JOIN pg_publication p ON p.oid = pr.prpubid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE p.pubname = 'supabase_realtime'
      AND n.nspname = 'public'
      AND c.relname = 'procurement_custody_entries'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.procurement_custody_entries;
  END IF;
END;
$$;

-- 2. Link Purchases to Custody Holders (Clean Cutoff: Historical Invoices = false)
ALTER TABLE public.inventory_purchase_requests
  ADD COLUMN IF NOT EXISTS custody_holder_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS deduct_from_custody boolean;

UPDATE public.inventory_purchase_requests
SET deduct_from_custody = false
WHERE deduct_from_custody IS NULL;

CREATE INDEX IF NOT EXISTS idx_inventory_purchase_requests_custody
  ON public.inventory_purchase_requests (brand_id, custody_holder_id)
  WHERE deduct_from_custody = true;

CREATE OR REPLACE FUNCTION public.assign_purchase_custody_trg_fn()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _buyer_id uuid;
  _matched_profile_id uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    _buyer_id := COALESCE(NEW.custody_holder_id, auth.uid(), NEW.requested_by);

    -- If Owner records a purchase typing a purchasing officer's name who has an active custody wallet, attribute to that officer
    IF _buyer_id IS NOT NULL
      AND public.has_role(_buyer_id, 'owner')
      AND NOT EXISTS (
        SELECT 1 FROM public.procurement_custody_entries c
        WHERE c.brand_id = NEW.brand_id AND c.holder_user_id = _buyer_id
      )
      AND btrim(COALESCE(NEW.purchaser_name, '')) <> '' THEN
      SELECT p.id INTO _matched_profile_id
      FROM public.profiles p
      WHERE lower(btrim(p.display_name)) = lower(btrim(NEW.purchaser_name))
        AND EXISTS (
          SELECT 1 FROM public.procurement_custody_entries c
          WHERE c.brand_id = NEW.brand_id AND c.holder_user_id = p.id
        )
      LIMIT 1;

      IF _matched_profile_id IS NOT NULL THEN
        _buyer_id := _matched_profile_id;
      END IF;
    END IF;

    IF NEW.status IN ('purchased_pending_receipt', 'approved') THEN
      NEW.custody_holder_id := COALESCE(NEW.custody_holder_id, _buyer_id);
      IF NEW.deduct_from_custody IS NULL THEN
        NEW.deduct_from_custody := (
          NEW.custody_holder_id IS NOT NULL
          AND EXISTS (
            SELECT 1
            FROM public.procurement_custody_entries c
            WHERE c.brand_id = NEW.brand_id
              AND c.holder_user_id = NEW.custody_holder_id
          )
        );
      END IF;
    ELSE
      NEW.deduct_from_custody := COALESCE(NEW.deduct_from_custody, false);
    END IF;

    RETURN NEW;
  END IF;

  -- TG_OP = 'UPDATE'
  IF OLD.status IN ('pending_procurement', 'pending_store_approval')
    AND NEW.status IN ('purchased_pending_receipt', 'approved') THEN
    _buyer_id := COALESCE(NEW.custody_holder_id, auth.uid(), NEW.requested_by);

    IF _buyer_id IS NOT NULL
      AND public.has_role(_buyer_id, 'owner')
      AND NOT EXISTS (
        SELECT 1 FROM public.procurement_custody_entries c
        WHERE c.brand_id = NEW.brand_id AND c.holder_user_id = _buyer_id
      )
      AND btrim(COALESCE(NEW.purchaser_name, '')) <> '' THEN
      SELECT p.id INTO _matched_profile_id
      FROM public.profiles p
      WHERE lower(btrim(p.display_name)) = lower(btrim(NEW.purchaser_name))
        AND EXISTS (
          SELECT 1 FROM public.procurement_custody_entries c
          WHERE c.brand_id = NEW.brand_id AND c.holder_user_id = p.id
        )
      LIMIT 1;

      IF _matched_profile_id IS NOT NULL THEN
        _buyer_id := _matched_profile_id;
      END IF;
    END IF;

    NEW.custody_holder_id := _buyer_id;
    NEW.deduct_from_custody := (
      _buyer_id IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM public.procurement_custody_entries c
        WHERE c.brand_id = NEW.brand_id
          AND c.holder_user_id = _buyer_id
      )
    );
  ELSE
    NEW.deduct_from_custody := COALESCE(NEW.deduct_from_custody, OLD.deduct_from_custody, false);
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_assign_purchase_custody ON public.inventory_purchase_requests;
CREATE TRIGGER trg_assign_purchase_custody
  BEFORE INSERT OR UPDATE ON public.inventory_purchase_requests
  FOR EACH ROW EXECUTE FUNCTION public.assign_purchase_custody_trg_fn();

ALTER TABLE public.inventory_purchase_requests
  ALTER COLUMN deduct_from_custody SET NOT NULL;

-- 3. RPC: List Eligible Custody Staff (Owner sees all purchasing/warehouse staff; Officer sees self)
CREATE OR REPLACE FUNCTION public.procurement_list_custody_staff(_brand_id uuid)
RETURNS TABLE (
  user_id uuid,
  display_name text,
  role text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT DISTINCT
    p.id AS user_id,
    COALESCE(NULLIF(btrim(p.display_name), ''), 'مستخدم النظام') AS display_name,
    COALESCE(ur.role::text, 'purchasing') AS role
  FROM public.profiles p
  LEFT JOIN public.user_roles ur ON ur.user_id = p.id
  LEFT JOIN public.user_page_permissions upp ON upp.user_id = p.id
  WHERE COALESCE(p.status, 'active') = 'active'
    AND public.can_operate_procurement_or_inventory(_brand_id)
    AND (
      CASE
        WHEN public.has_role(auth.uid(), 'owner') THEN
          ur.role::text IN ('owner', 'purchasing', 'inventory_manager', 'branch_manager', 'Back Office')
          OR upp.page IN ('purchases', 'inventory')
          OR EXISTS (
            SELECT 1 FROM public.procurement_custody_entries c
            WHERE c.brand_id = _brand_id AND c.holder_user_id = p.id
          )
        ELSE
          p.id = auth.uid()
      END
    )
  ORDER BY display_name ASC;
$$;

-- 4. RPC: Record Custody Entry (Owner for any staff, or Officer for themselves)
CREATE OR REPLACE FUNCTION public.procurement_record_custody_entry(
  _brand_id uuid,
  _holder_user_id uuid DEFAULT NULL,
  _entry_type text DEFAULT 'handover',
  _amount numeric DEFAULT 0,
  _payment_method text DEFAULT 'cash',
  _entry_date date DEFAULT CURRENT_DATE,
  _notes text DEFAULT ''
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _actor_id uuid := auth.uid();
  _target_holder uuid;
  _holder_name text := 'مسؤول المشتريات';
  _actor_name text := 'مستخدم النظام';
  _clean_amount numeric(14,2);
  _entry_id uuid;
BEGIN
  IF _actor_id IS NULL OR NOT public.can_operate_procurement_or_inventory(_brand_id) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية لتسجيل حركة عهدة المشتريات.';
  END IF;

  _target_holder := COALESCE(_holder_user_id, _actor_id);

  IF NOT public.has_role(_actor_id, 'owner') AND _target_holder <> _actor_id THEN
    RAISE EXCEPTION 'يمكنك تسجيل العهدة لحسابك الشخصي فقط.';
  END IF;

  IF COALESCE(_entry_type, '') NOT IN ('handover', 'reimbursement', 'return_to_treasury') THEN
    RAISE EXCEPTION 'نوع حركة العهدة غير صالح.';
  END IF;

  _clean_amount := ROUND(COALESCE(_amount, 0), 2);
  IF _clean_amount <= 0 THEN
    RAISE EXCEPTION 'يجب أن تكون قيمة العهدة أكبر من صفر.';
  END IF;

  IF COALESCE(_payment_method, '') NOT IN ('cash', 'bank_transfer', 'wallet') THEN
    RAISE EXCEPTION 'طريقة الاستلام غير صالحة.';
  END IF;

  SELECT COALESCE(NULLIF(btrim(display_name), ''), 'مسؤول المشتريات')
  INTO _holder_name
  FROM public.profiles
  WHERE id = _target_holder;

  SELECT COALESCE(NULLIF(btrim(display_name), ''), 'مستخدم النظام')
  INTO _actor_name
  FROM public.profiles
  WHERE id = _actor_id;

  INSERT INTO public.procurement_custody_entries (
    brand_id,
    holder_user_id,
    holder_name,
    entry_type,
    amount,
    payment_method,
    entry_date,
    notes,
    recorded_by,
    recorded_by_name
  ) VALUES (
    _brand_id,
    _target_holder,
    COALESCE(_holder_name, 'مسؤول المشتريات'),
    _entry_type,
    _clean_amount,
    _payment_method,
    COALESCE(_entry_date, CURRENT_DATE),
    btrim(COALESCE(_notes, '')),
    _actor_id,
    COALESCE(_actor_name, 'مستخدم النظام')
  )
  RETURNING id INTO _entry_id;

  RETURN _entry_id;
END;
$$;

-- 5. RPC: Owner Update Custody Entry
CREATE OR REPLACE FUNCTION public.procurement_update_custody_entry(
  _entry_id uuid,
  _entry_type text,
  _amount numeric,
  _payment_method text DEFAULT 'cash',
  _entry_date date DEFAULT CURRENT_DATE,
  _notes text DEFAULT ''
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _clean_amount numeric(14,2);
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'owner') THEN
    RAISE EXCEPTION 'تعديل سجل العهدة متاح لمدير النظام فقط.';
  END IF;

  IF COALESCE(_entry_type, '') NOT IN ('handover', 'reimbursement', 'return_to_treasury') THEN
    RAISE EXCEPTION 'نوع حركة العهدة غير صالح.';
  END IF;

  _clean_amount := ROUND(COALESCE(_amount, 0), 2);
  IF _clean_amount <= 0 THEN
    RAISE EXCEPTION 'يجب أن تكون قيمة العهدة أكبر من صفر.';
  END IF;

  IF COALESCE(_payment_method, '') NOT IN ('cash', 'bank_transfer', 'wallet') THEN
    RAISE EXCEPTION 'طريقة الاستلام غير صالحة.';
  END IF;

  UPDATE public.procurement_custody_entries
  SET entry_type = _entry_type,
      amount = _clean_amount,
      payment_method = _payment_method,
      entry_date = COALESCE(_entry_date, entry_date),
      notes = btrim(COALESCE(_notes, ''))
  WHERE id = _entry_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'سجل العهدة غير موجود.';
  END IF;
END;
$$;

-- 6. RPC: Owner Delete Custody Entry
CREATE OR REPLACE FUNCTION public.procurement_delete_custody_entry(_entry_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'owner') THEN
    RAISE EXCEPTION 'حذف سجل العهدة متاح لمدير النظام فقط.';
  END IF;

  DELETE FROM public.procurement_custody_entries
  WHERE id = _entry_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'سجل العهدة غير موجود.';
  END IF;
END;
$$;

-- 7. RPC: Link or Unlink a Specific Purchase Invoice from Custody
CREATE OR REPLACE FUNCTION public.procurement_set_purchase_custody_link(
  _request_id uuid,
  _deduct boolean,
  _holder_user_id uuid DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _req public.inventory_purchase_requests%ROWTYPE;
  _actor_id uuid := auth.uid();
  _target_holder uuid;
BEGIN
  SELECT * INTO _req
  FROM public.inventory_purchase_requests
  WHERE id = _request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'فاتورة المشتريات غير موجودة.';
  END IF;

  IF _actor_id IS NULL OR NOT public.can_operate_procurement_or_inventory(_req.brand_id) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية لتعديل ربط الفاتورة بالعهدة.';
  END IF;

  _target_holder := COALESCE(_holder_user_id, _req.custody_holder_id, _actor_id);

  IF NOT public.has_role(_actor_id, 'owner')
    AND _target_holder <> _actor_id
    AND COALESCE(_req.requested_by, _actor_id) <> _actor_id THEN
    RAISE EXCEPTION 'يمكنك تعديل ربط الفواتير الخاصة بعهدتك فقط.';
  END IF;

  UPDATE public.inventory_purchase_requests
  SET deduct_from_custody = COALESCE(_deduct, false),
      custody_holder_id = CASE WHEN COALESCE(_deduct, false) THEN _target_holder ELSE custody_holder_id END
  WHERE id = _request_id;
END;
$$;

REVOKE ALL ON FUNCTION
  public.procurement_list_custody_staff(uuid),
  public.procurement_record_custody_entry(uuid, uuid, text, numeric, text, date, text),
  public.procurement_update_custody_entry(uuid, text, numeric, text, date, text),
  public.procurement_delete_custody_entry(uuid),
  public.procurement_set_purchase_custody_link(uuid, boolean, uuid)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION
  public.procurement_list_custody_staff(uuid),
  public.procurement_record_custody_entry(uuid, uuid, text, numeric, text, date, text),
  public.procurement_update_custody_entry(uuid, text, numeric, text, date, text),
  public.procurement_delete_custody_entry(uuid),
  public.procurement_set_purchase_custody_link(uuid, boolean, uuid)
TO authenticated;
