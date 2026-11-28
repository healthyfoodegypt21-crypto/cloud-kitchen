-- =============================================================================
-- Owner-Only Purchase Edit & Correction RPC
-- Atomically reconciles purchase lines, warehouse stock balances, FEFO batches,
-- movement audit logs, price history, item cost averages, supplier ledger,
-- expenses (via update trigger), and warehouse notifications.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.inventory_owner_correct_purchase(
  _request_id uuid,
  _lines jsonb,
  _reason text DEFAULT 'تصحيح خطأ إدخال البيانات',
  _tax_amount numeric DEFAULT NULL,
  _discount_amount numeric DEFAULT NULL,
  _paid_amount numeric DEFAULT NULL,
  _payment_method text DEFAULT NULL,
  _supplier_name text DEFAULT NULL,
  _invoice_number text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _actor_id uuid := auth.uid();
  _actor_name text := 'مدير النظام';
  _req public.inventory_purchase_requests%ROWTYPE;
  _old_line public.inventory_purchase_request_lines%ROWTYPE;
  _item public.items_master%ROWTYPE;
  _entry jsonb;
  _kept_ids uuid[] := ARRAY[]::uuid[];
  _line_id uuid;
  _new_qty numeric(14,3);
  _new_cost numeric(14,2);
  _new_received numeric(14,3);
  _factor numeric(14,4);
  _old_usage_qty numeric(14,3);
  _new_usage_qty numeric(14,3);
  _delta_usage_qty numeric(14,3);
  _new_usage_cost numeric(14,2);
  _loc text;
  _hist_avg numeric(14,2);
  _hist_last numeric(14,2);
  _subtotal numeric(14,2);
  _eff_tax numeric(14,2);
  _eff_discount numeric(14,2);
  _new_total numeric(14,2);
  _old_total numeric(14,2);
  _eff_method text;
  _eff_paid numeric(14,2);
  _eff_pay_status text;
  _eff_supplier_name text;
  _eff_invoice_no text;
  _clean_reason text;
  _audit_note text;
  _invoice_id uuid;
  _notif record;
  _notif_payload jsonb;
BEGIN
  IF _actor_id IS NULL OR NOT public.has_role(_actor_id, 'owner') THEN
    RAISE EXCEPTION 'صلاحية تعديل وتصحيح فواتير المشتريات متاحة لمدير النظام فقط.';
  END IF;

  SELECT COALESCE(NULLIF(btrim(display_name), ''), 'مدير النظام')
  INTO _actor_name
  FROM public.profiles
  WHERE id = _actor_id;

  IF _request_id IS NULL THEN
    RAISE EXCEPTION 'معرف الفاتورة مطلوب.';
  END IF;

  IF _lines IS NULL OR jsonb_typeof(_lines) <> 'array' OR jsonb_array_length(_lines) = 0 THEN
    RAISE EXCEPTION 'يجب أن تحتوي الفاتورة على صنف واحد على الأقل. لإلغاء الفاتورة بالكامل استخدم خيار الإلغاء.';
  END IF;

  _clean_reason := COALESCE(NULLIF(btrim(_reason), ''), 'تصحيح خطأ إدخال البيانات');

  SELECT * INTO _req
  FROM public.inventory_purchase_requests
  WHERE id = _request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'فاتورة المشتريات غير موجودة.';
  END IF;

  IF _req.status = 'rejected' THEN
    RAISE EXCEPTION 'لا يمكن تعديل فاتورة ملغاة أو مرتجعة بالكامل.';
  END IF;

  _old_total := COALESCE(_req.total_amount, 0);

  -- Collect kept line IDs and validate input entries
  FOR _entry IN SELECT value FROM jsonb_array_elements(_lines) LOOP
    _line_id := NULLIF(btrim(_entry->>'line_id'), '')::uuid;
    _new_qty := ROUND(COALESCE((_entry->>'quantity')::numeric, 0), 3);
    _new_cost := ROUND(COALESCE((_entry->>'unit_cost')::numeric, -1), 2);

    IF _line_id IS NULL THEN
      RAISE EXCEPTION 'معرف البند مطلوب لتصحيح الفاتورة.';
    END IF;
    IF _new_qty <= 0 THEN
      RAISE EXCEPTION 'يجب أن تكون الكمية أكبر من صفر.';
    END IF;
    IF _new_cost < 0 THEN
      RAISE EXCEPTION 'سعر الوحدة لا يمكن أن يكون سالباً.';
    END IF;

    _kept_ids := array_append(_kept_ids, _line_id);
  END LOOP;

  -- 1. Handle removed lines (reverse stock if already received)
  FOR _old_line IN
    SELECT *
    FROM public.inventory_purchase_request_lines
    WHERE purchase_request_id = _request_id
      AND NOT (id = ANY(_kept_ids))
    FOR UPDATE
  LOOP
    SELECT * INTO _item
    FROM public.items_master
    WHERE id = _old_line.item_id
    FOR UPDATE;

    _factor := GREATEST(COALESCE(_item.conversion_factor, 1), 0.0001);
    _loc := COALESCE(NULLIF(lower(btrim(_old_line.location_name)), ''), 'main');

    IF COALESCE(_old_line.received_quantity, 0) > 0 THEN
      _old_usage_qty := ROUND(_old_line.received_quantity * _factor, 3);

      UPDATE public.inventory_balances
      SET on_hand = GREATEST(0, on_hand - _old_usage_qty),
          updated_by = _actor_id
      WHERE brand_id = _req.brand_id
        AND item_id = _old_line.item_id
        AND lower(location_name) = _loc;

      UPDATE public.inventory_batches
      SET quantity_on_hand = GREATEST(0, quantity_on_hand - _old_usage_qty),
          status = CASE
            WHEN quantity_on_hand - _old_usage_qty <= 0 THEN 'consumed'::public.inventory_batch_status
            ELSE status
          END,
          updated_by = _actor_id
      WHERE brand_id = _req.brand_id
        AND item_id = _old_line.item_id
        AND (
          (COALESCE(_old_line.batch_no, '') <> '' AND batch_no = _old_line.batch_no)
          OR batch_no LIKE 'RCV-' || substr(_request_id::text, 1, 8) || '-' || substr(_old_line.id::text, 1, 8) || '%'
        );

      INSERT INTO public.inventory_movements (
        brand_id, item_id, movement_type, quantity, unit_cost,
        reference_table, reference_id, location_name, notes, created_by
      ) VALUES (
        _req.brand_id,
        _old_line.item_id,
        'adjustment',
        -_old_usage_qty,
        ROUND(COALESCE(_old_line.unit_cost, 0) / _factor, 2),
        'inventory_purchase_requests',
        _request_id::text,
        _loc,
        'تصحيح فاتورة مشتريات (' || _req.request_no || ') — حذف بند مسجل بالخطأ: ' || _clean_reason,
        _actor_id
      );
    END IF;

    IF to_regclass('public.inventory_price_history') IS NOT NULL THEN
      DELETE FROM public.inventory_price_history
      WHERE purchase_request_id = _request_id
        AND item_id = _old_line.item_id;
    END IF;

    DELETE FROM public.inventory_purchase_request_lines
    WHERE id = _old_line.id;

    -- Refresh item price metrics after removal
    SELECT
      ROUND(SUM(l.quantity * l.unit_cost) / NULLIF(SUM(l.quantity * GREATEST(COALESCE(_item.conversion_factor, 1), 0.0001)), 0), 2),
      (
        SELECT l2.unit_cost
        FROM public.inventory_purchase_request_lines l2
        JOIN public.inventory_purchase_requests r2 ON r2.id = l2.purchase_request_id
        WHERE l2.item_id = _old_line.item_id
          AND r2.brand_id = _req.brand_id
          AND r2.status IN ('approved', 'purchased_pending_receipt')
          AND l2.unit_cost > 0
        ORDER BY COALESCE(r2.purchased_at, r2.created_at) DESC
        LIMIT 1
      )
    INTO _hist_avg, _hist_last
    FROM public.inventory_purchase_request_lines l
    JOIN public.inventory_purchase_requests r ON r.id = l.purchase_request_id
    WHERE l.item_id = _old_line.item_id
      AND r.brand_id = _req.brand_id
      AND r.status = 'approved'
      AND l.unit_cost > 0;

    UPDATE public.items_master
    SET last_purchase_price = COALESCE(_hist_last, 0),
        avg_cost = COALESCE(_hist_avg, 0),
        updated_by = _actor_id
    WHERE id = _old_line.item_id;
  END LOOP;

  -- 2. Process kept / edited lines
  FOR _entry IN SELECT value FROM jsonb_array_elements(_lines) LOOP
    _line_id := (_entry->>'line_id')::uuid;
    _new_qty := ROUND((_entry->>'quantity')::numeric, 3);
    _new_cost := ROUND((_entry->>'unit_cost')::numeric, 2);

    SELECT * INTO _old_line
    FROM public.inventory_purchase_request_lines
    WHERE id = _line_id
      AND purchase_request_id = _request_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'أحد البنود المطلوب تعديلها لا ينتمي إلى هذه الفاتورة.';
    END IF;

    SELECT * INTO _item
    FROM public.items_master
    WHERE id = _old_line.item_id
    FOR UPDATE;

    _factor := GREATEST(COALESCE(_item.conversion_factor, 1), 0.0001);
    _loc := COALESCE(NULLIF(lower(btrim(_old_line.location_name)), ''), 'main');
    _new_usage_cost := ROUND(_new_cost / _factor, 2);

    IF COALESCE(_old_line.received_quantity, 0) > 0 THEN
      IF _old_line.received_quantity >= _old_line.quantity - 0.0001 THEN
        _new_received := _new_qty;
      ELSE
        _new_received := LEAST(_old_line.received_quantity, _new_qty);
      END IF;

      _old_usage_qty := ROUND(_old_line.received_quantity * _factor, 3);
      _new_usage_qty := ROUND(_new_received * _factor, 3);
      _delta_usage_qty := _new_usage_qty - _old_usage_qty;

      IF _delta_usage_qty <> 0 THEN
        INSERT INTO public.inventory_balances (brand_id, item_id, location_name, on_hand, created_by, updated_by)
        VALUES (_req.brand_id, _old_line.item_id, _loc, 0, _actor_id, _actor_id)
        ON CONFLICT (brand_id, item_id, location_name) DO NOTHING;

        UPDATE public.inventory_balances
        SET on_hand = GREATEST(0, on_hand + _delta_usage_qty),
            updated_by = _actor_id
        WHERE brand_id = _req.brand_id
          AND item_id = _old_line.item_id
          AND lower(location_name) = _loc;

        INSERT INTO public.inventory_movements (
          brand_id, item_id, movement_type, quantity, unit_cost,
          reference_table, reference_id, location_name, notes, created_by
        ) VALUES (
          _req.brand_id,
          _old_line.item_id,
          'adjustment',
          _delta_usage_qty,
          _new_usage_cost,
          'inventory_purchase_requests',
          _request_id::text,
          _loc,
          'تصحيح كمية فاتورة (' || _req.request_no || ') من ' ||
            trim(trailing '.' from trim(trailing '0' from _old_line.quantity::text)) ||
            ' إلى ' ||
            trim(trailing '.' from trim(trailing '0' from _new_qty::text)) ||
            ': ' || _clean_reason,
          _actor_id
        );
      END IF;

      UPDATE public.inventory_batches
      SET quantity_on_hand = GREATEST(0, quantity_on_hand + _delta_usage_qty),
          unit_cost = _new_usage_cost,
          status = CASE
            WHEN GREATEST(0, quantity_on_hand + _delta_usage_qty) <= 0 THEN 'consumed'::public.inventory_batch_status
            WHEN status = 'consumed'::public.inventory_batch_status AND GREATEST(0, quantity_on_hand + _delta_usage_qty) > 0 THEN 'available'::public.inventory_batch_status
            ELSE status
          END,
          updated_by = _actor_id
      WHERE brand_id = _req.brand_id
        AND item_id = _old_line.item_id
        AND (
          (COALESCE(_old_line.batch_no, '') <> '' AND batch_no = _old_line.batch_no)
          OR batch_no LIKE 'RCV-' || substr(_request_id::text, 1, 8) || '-' || substr(_old_line.id::text, 1, 8) || '%'
        );

      IF to_regclass('public.inventory_price_history') IS NOT NULL THEN
        UPDATE public.inventory_price_history
        SET unit_price = _new_cost,
            quantity = _new_received
        WHERE purchase_request_id = _request_id
          AND item_id = _old_line.item_id;
      END IF;
    ELSE
      _new_received := 0;
    END IF;

    UPDATE public.inventory_purchase_request_lines
    SET quantity = _new_qty,
        unit_cost = _new_cost,
        received_quantity = _new_received,
        rejected_quantity = LEAST(COALESCE(rejected_quantity, 0), GREATEST(0, _new_qty - _new_received))
    WHERE id = _line_id;

    -- Recalculate accurate item last_purchase_price and weighted avg_cost
    SELECT
      ROUND(SUM(l.received_quantity * l.unit_cost) / NULLIF(SUM(l.received_quantity * _factor), 0), 2),
      (
        SELECT l2.unit_cost
        FROM public.inventory_purchase_request_lines l2
        JOIN public.inventory_purchase_requests r2 ON r2.id = l2.purchase_request_id
        WHERE l2.item_id = _old_line.item_id
          AND r2.brand_id = _req.brand_id
          AND r2.status IN ('approved', 'purchased_pending_receipt')
          AND l2.unit_cost > 0
        ORDER BY COALESCE(r2.purchased_at, r2.created_at) DESC
        LIMIT 1
      )
    INTO _hist_avg, _hist_last
    FROM public.inventory_purchase_request_lines l
    JOIN public.inventory_purchase_requests r ON r.id = l.purchase_request_id
    WHERE l.item_id = _old_line.item_id
      AND r.brand_id = _req.brand_id
      AND r.status = 'approved'
      AND l.received_quantity > 0
      AND l.unit_cost > 0;

    UPDATE public.items_master
    SET last_purchase_price = COALESCE(_hist_last, _new_cost),
        avg_cost = COALESCE(_hist_avg, _new_usage_cost),
        updated_by = _actor_id
    WHERE id = _old_line.item_id;
  END LOOP;

  -- 3. Recalculate invoice header totals & payment status
  SELECT ROUND(COALESCE(sum(quantity * unit_cost), 0), 2)
  INTO _subtotal
  FROM public.inventory_purchase_request_lines
  WHERE purchase_request_id = _request_id;

  _eff_tax := GREATEST(0, ROUND(COALESCE(_tax_amount, _req.tax_amount, 0), 2));
  _eff_discount := GREATEST(0, ROUND(COALESCE(_discount_amount, _req.discount_amount, 0), 2));
  _new_total := GREATEST(0, ROUND(_subtotal + _eff_tax - _eff_discount, 2));

  _eff_method := CASE
    WHEN _payment_method IN ('cash', 'bank_transfer', 'credit') THEN _payment_method
    ELSE COALESCE(_req.payment_method, 'cash')
  END;

  IF _paid_amount IS NOT NULL THEN
    _eff_paid := LEAST(GREATEST(0, ROUND(_paid_amount, 2)), _new_total);
  ELSIF _req.payment_status = 'paid' OR COALESCE(_req.paid_amount, 0) >= GREATEST(_old_total - 0.01, 0) THEN
    _eff_paid := _new_total;
  ELSE
    _eff_paid := LEAST(GREATEST(0, COALESCE(_req.paid_amount, 0)), _new_total);
  END IF;

  _eff_pay_status := CASE
    WHEN _new_total = 0 OR _eff_paid >= _new_total - 0.01 THEN 'paid'
    WHEN _eff_paid > 0 THEN 'partial'
    ELSE 'unpaid'
  END;

  _eff_supplier_name := CASE
    WHEN _supplier_name IS NOT NULL THEN btrim(_supplier_name)
    ELSE COALESCE(_req.supplier_name, '')
  END;

  _eff_invoice_no := CASE
    WHEN _invoice_number IS NOT NULL THEN btrim(_invoice_number)
    ELSE COALESCE(_req.invoice_number, '')
  END;

  _audit_note := '[تصحيح بواسطة ' || _actor_name || ': ' || _clean_reason ||
    ' — الإجمالي من ' || trim(trailing '.' from trim(trailing '0' from _old_total::text)) ||
    ' إلى ' || trim(trailing '.' from trim(trailing '0' from _new_total::text)) || ' ج.م]';

  UPDATE public.inventory_purchase_requests
  SET subtotal = _subtotal,
      tax_amount = _eff_tax,
      discount_amount = _eff_discount,
      total_amount = _new_total,
      paid_amount = _eff_paid,
      payment_method = _eff_method,
      payment_status = _eff_pay_status,
      supplier_name = _eff_supplier_name,
      invoice_number = _eff_invoice_no,
      notes = trim(both ' ' FROM CONCAT_WS(' — ', NULLIF(btrim(_req.notes), ''), _audit_note))
  WHERE id = _request_id;

  -- 4. Sync supplier_invoices, supplier_invoice_items, and auto-recorded supplier_payments
  IF to_regclass('public.supplier_invoices') IS NOT NULL THEN
    SELECT id INTO _invoice_id
    FROM public.supplier_invoices
    WHERE purchase_request_id = _request_id
    FOR UPDATE;

    IF _invoice_id IS NOT NULL THEN
      UPDATE public.supplier_invoices
      SET invoice_number = CASE WHEN _eff_invoice_no <> '' THEN _eff_invoice_no ELSE invoice_number END,
          subtotal = _subtotal,
          tax_amount = _eff_tax,
          discount_amount = _eff_discount,
          total_amount = _new_total,
          paid_amount = _eff_paid,
          status = CASE
            WHEN _eff_paid >= _new_total - 0.01 THEN 'paid'::public.invoice_status
            WHEN _eff_paid > 0 THEN 'partially_paid'::public.invoice_status
            ELSE 'issued'::public.invoice_status
          END,
          notes = trim(both ' ' FROM CONCAT_WS(' — ', NULLIF(btrim(notes), ''), _audit_note)),
          updated_by = _actor_id
      WHERE id = _invoice_id;

      DELETE FROM public.supplier_invoice_items
      WHERE supplier_invoice_id = _invoice_id;

      INSERT INTO public.supplier_invoice_items (supplier_invoice_id, item_id, quantity, unit_cost, line_total, notes)
      SELECT _invoice_id, item_id, quantity, unit_cost, ROUND(quantity * unit_cost, 2), COALESCE(notes, '')
      FROM public.inventory_purchase_request_lines
      WHERE purchase_request_id = _request_id;

      UPDATE public.supplier_payments
      SET amount = _eff_paid,
          payment_method = _eff_method
      WHERE supplier_invoice_id = _invoice_id
        AND notes = 'procurement-payment:' || _request_id::text;
    END IF;
  END IF;

  -- 5. Refresh linked supplier_item_prices if supplier is set
  IF _req.supplier_id IS NOT NULL AND to_regclass('public.supplier_item_prices') IS NOT NULL THEN
    INSERT INTO public.supplier_item_prices (brand_id, supplier_id, item_id, last_price, lead_time_days, created_by, updated_by)
    SELECT
      _req.brand_id,
      _req.supplier_id,
      l.item_id,
      ROUND(SUM(l.quantity * l.unit_cost) / NULLIF(SUM(l.quantity), 0), 2),
      COALESCE(s.lead_time_days, 0),
      _actor_id,
      _actor_id
    FROM public.inventory_purchase_request_lines l
    JOIN public.suppliers s ON s.id = _req.supplier_id
    WHERE l.purchase_request_id = _request_id
    GROUP BY l.item_id, s.lead_time_days
    ON CONFLICT (supplier_id, item_id, brand_id)
    DO UPDATE SET last_price = EXCLUDED.last_price, updated_by = _actor_id;
  END IF;

  -- 6. Refresh warehouse notifications text so corrected quantities & prices appear immediately
  IF to_regclass('public.inventory_notifications') IS NOT NULL
    AND to_regprocedure('public.build_purchase_notification_payload(uuid,text)') IS NOT NULL THEN
    FOR _notif IN
      SELECT id, notification_type
      FROM public.inventory_notifications
      WHERE reference_id = _request_id
    LOOP
      _notif_payload := public.build_purchase_notification_payload(_request_id, _notif.notification_type);
      IF _notif_payload IS NOT NULL THEN
        UPDATE public.inventory_notifications
        SET title = COALESCE(_notif_payload->>'title', title),
            message = COALESCE(_notif_payload->>'message', message)
        WHERE id = _notif.id;
      END IF;
    END LOOP;
  END IF;

  RETURN jsonb_build_object(
    'request_id', _request_id,
    'old_total', _old_total,
    'new_total', _new_total,
    'paid_amount', _eff_paid,
    'payment_status', _eff_pay_status
  );
END;
$$;

REVOKE ALL ON FUNCTION public.inventory_owner_correct_purchase(uuid, jsonb, text, numeric, numeric, numeric, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.inventory_owner_correct_purchase(uuid, jsonb, text, numeric, numeric, numeric, text, text, text) TO authenticated;
