-- ============================================================
-- LocumStaff: locum credentials, shifts, and WhatsApp shift offers.
--
-- The rules that must not be bypassed live here, not in the app:
-- who may be offered a shift, and that only one locum can hold it.
-- ============================================================

-- Lets the tables below prove "same account" with a plain foreign key.
CREATE UNIQUE INDEX IF NOT EXISTS contacts_id_account_key ON contacts (id, account_id);

CREATE TABLE IF NOT EXISTS locum_profiles (
  contact_id UUID PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  profession TEXT NOT NULL CHECK (profession IN ('gp', 'nurse', 'pharmacist', 'dentist', 'specialist')),
  council TEXT NOT NULL CHECK (council IN ('HPCSA', 'SANC', 'SAPC')),
  registration_number TEXT NOT NULL CHECK (btrim(registration_number) <> ''),
  -- When a staff member last looked this person up on the council register.
  registration_checked_on DATE,
  registration_expires_on DATE,
  indemnity_expires_on DATE,
  province TEXT NOT NULL CHECK (province IN (
    'Eastern Cape', 'Free State', 'Gauteng', 'KwaZulu-Natal', 'Limpopo',
    'Mpumalanga', 'North West', 'Northern Cape', 'Western Cape')),
  city TEXT NOT NULL DEFAULT '',
  opted_in_at TIMESTAMPTZ,
  opted_out_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (contact_id, account_id) REFERENCES contacts (id, account_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_locum_profiles_account ON locum_profiles (account_id);

CREATE TABLE IF NOT EXISTS shifts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  facility TEXT NOT NULL CHECK (btrim(facility) <> ''),
  profession TEXT NOT NULL CHECK (profession IN ('gp', 'nurse', 'pharmacist', 'dentist', 'specialist')),
  province TEXT NOT NULL CHECK (province IN (
    'Eastern Cape', 'Free State', 'Gauteng', 'KwaZulu-Natal', 'Limpopo',
    'Mpumalanga', 'North West', 'Northern Cape', 'Western Cape')),
  city TEXT NOT NULL CHECK (btrim(city) <> ''),
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  -- Address, parking, who to ask for. Sent to the locum on confirmation.
  arrival_notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'offered', 'held', 'filled', 'cancelled')),
  locum_contact_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (ends_at > starts_at),
  UNIQUE (id, account_id),
  FOREIGN KEY (locum_contact_id, account_id) REFERENCES contacts (id, account_id)
    ON DELETE SET NULL (locum_contact_id)
);
CREATE INDEX IF NOT EXISTS idx_shifts_account_starts ON shifts (account_id, starts_at);
CREATE INDEX IF NOT EXISTS idx_shifts_locum ON shifts (locum_contact_id) WHERE locum_contact_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS shift_offers (
  shift_id UUID NOT NULL,
  contact_id UUID NOT NULL,
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  -- taken: said yes after someone else. released: held it, then lost it.
  status TEXT NOT NULL DEFAULT 'sending'
    CHECK (status IN ('sending', 'sent', 'failed', 'accepted', 'declined', 'taken', 'released')),
  whatsapp_message_id TEXT,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (shift_id, contact_id),
  FOREIGN KEY (shift_id, account_id) REFERENCES shifts (id, account_id) ON DELETE CASCADE,
  FOREIGN KEY (contact_id, account_id) REFERENCES contacts (id, account_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_shift_offers_contact ON shift_offers (contact_id, status);

DROP TRIGGER IF EXISTS set_updated_at ON locum_profiles;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON locum_profiles
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
DROP TRIGGER IF EXISTS set_updated_at ON shifts;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON shifts
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
DROP TRIGGER IF EXISTS set_updated_at ON shift_offers;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON shift_offers
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- ------------------------------------------------------------
-- Access. Members read; agents edit locums and add open shifts.
-- Every later change to a shift or offer goes through the server.
-- ------------------------------------------------------------
ALTER TABLE locum_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE shifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE shift_offers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS locum_profiles_select ON locum_profiles;
CREATE POLICY locum_profiles_select ON locum_profiles FOR SELECT USING (is_account_member(account_id));
DROP POLICY IF EXISTS locum_profiles_insert ON locum_profiles;
CREATE POLICY locum_profiles_insert ON locum_profiles FOR INSERT WITH CHECK (is_account_member(account_id, 'agent'));
DROP POLICY IF EXISTS locum_profiles_update ON locum_profiles;
CREATE POLICY locum_profiles_update ON locum_profiles FOR UPDATE
  USING (is_account_member(account_id, 'agent')) WITH CHECK (is_account_member(account_id, 'agent'));
DROP POLICY IF EXISTS locum_profiles_delete ON locum_profiles;
CREATE POLICY locum_profiles_delete ON locum_profiles FOR DELETE USING (is_account_member(account_id, 'agent'));

DROP POLICY IF EXISTS shifts_select ON shifts;
CREATE POLICY shifts_select ON shifts FOR SELECT USING (is_account_member(account_id));
DROP POLICY IF EXISTS shifts_insert ON shifts;
CREATE POLICY shifts_insert ON shifts FOR INSERT WITH CHECK (
  is_account_member(account_id, 'agent') AND created_by = auth.uid()
  AND status = 'open' AND locum_contact_id IS NULL);
DROP POLICY IF EXISTS shift_offers_select ON shift_offers;
CREATE POLICY shift_offers_select ON shift_offers FOR SELECT USING (is_account_member(account_id));

GRANT SELECT, INSERT, UPDATE, DELETE ON locum_profiles TO authenticated;
GRANT SELECT, INSERT ON shifts TO authenticated;
GRANT SELECT ON shift_offers TO authenticated;
REVOKE UPDATE, DELETE ON shifts FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON shift_offers FROM authenticated;
REVOKE ALL ON locum_profiles, shifts, shift_offers FROM anon;
GRANT ALL ON locum_profiles, shifts, shift_offers TO service_role;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (SELECT 1 FROM pg_publication_tables
                     WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'shifts') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE shifts, shift_offers;
  END IF;
END $$;

-- ------------------------------------------------------------
-- Why this locum cannot work this shift. Empty array = can.
-- Dates are judged on the day the shift ends, in South Africa.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.locum_blockers(p_locum locum_profiles, p_shift shifts)
RETURNS TEXT[]
LANGUAGE sql STABLE
SET search_path = public
AS $$
  SELECT array_remove(ARRAY[
    CASE WHEN p_locum.profession <> p_shift.profession THEN 'profession' END,
    CASE WHEN p_locum.province <> p_shift.province THEN 'province' END,
    CASE WHEN p_locum.registration_checked_on IS NULL THEN 'registration_unchecked' END,
    CASE WHEN COALESCE(p_locum.registration_expires_on, '-infinity') < (p_shift.ends_at AT TIME ZONE 'Africa/Johannesburg')::date
      THEN 'registration_expired' END,
    CASE WHEN COALESCE(p_locum.indemnity_expires_on, '-infinity') < (p_shift.ends_at AT TIME ZONE 'Africa/Johannesburg')::date
      THEN 'indemnity_expired' END,
    CASE WHEN p_locum.opted_in_at IS NULL THEN 'not_opted_in' END,
    CASE WHEN EXISTS (
      SELECT 1 FROM shifts o
      WHERE o.locum_contact_id = p_locum.contact_id AND o.id <> p_shift.id
        AND o.status IN ('held', 'filled')
        AND o.starts_at < p_shift.ends_at AND o.ends_at > p_shift.starts_at
    ) THEN 'overlap' END
  ], NULL);
$$;

-- Runs as the caller, so row-level security keeps it to their account.
CREATE OR REPLACE FUNCTION public.shift_candidates(p_shift_id UUID)
RETURNS TABLE (contact_id UUID, name TEXT, profession TEXT, city TEXT, blockers TEXT[], offer_status TEXT, offer_error TEXT)
LANGUAGE sql STABLE
SET search_path = public
AS $$
  SELECT l.contact_id, COALESCE(NULLIF(c.name, ''), c.phone), l.profession, l.city,
         locum_blockers(l, s), o.status, o.error
  FROM shifts s
  JOIN locum_profiles l ON l.account_id = s.account_id
  JOIN contacts c ON c.id = l.contact_id
  LEFT JOIN shift_offers o ON o.shift_id = s.id AND o.contact_id = l.contact_id
  WHERE s.id = p_shift_id
  ORDER BY cardinality(locum_blockers(l, s)), 2;
$$;

-- Reserve offers before sending. Returns only the people who may be
-- messaged now, so a double click or a lapsed credential sends nothing.
CREATE OR REPLACE FUNCTION public.start_shift_offers(p_account_id UUID, p_shift_id UUID, p_contact_ids UUID[])
RETURNS SETOF UUID
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_shift shifts;
BEGIN
  SELECT * INTO v_shift FROM shifts
  WHERE id = p_shift_id AND account_id = p_account_id FOR UPDATE;
  IF NOT FOUND OR v_shift.status NOT IN ('open', 'offered') OR v_shift.starts_at <= now() THEN
    RETURN;
  END IF;

  RETURN QUERY
  INSERT INTO shift_offers AS o (shift_id, contact_id, account_id)
  SELECT p_shift_id, l.contact_id, p_account_id
  FROM locum_profiles l
  WHERE l.account_id = p_account_id AND l.contact_id = ANY (p_contact_ids)
    AND cardinality(locum_blockers(l, v_shift)) = 0
  ON CONFLICT (shift_id, contact_id) DO UPDATE
    SET status = 'sending', error = NULL, whatsapp_message_id = NULL
    WHERE o.status IN ('failed', 'taken')
       OR (o.status = 'sending' AND o.updated_at < now() - interval '5 minutes')
  RETURNING o.contact_id;

  IF FOUND THEN
    UPDATE shifts SET status = 'offered' WHERE id = p_shift_id;
  END IF;
END;
$$;

-- ------------------------------------------------------------
-- A locum answered. Returns {result, shift_id}:
--   held         first yes, the shift is theirs to confirm
--   taken        someone else was first, or the shift closed
--   declined     said no
--   ambiguous    a bare yes/no with several offers open
--   needs_staff  a person has to look at it
--   already      repeat of an answer we have
--   none         not an answer to an offer
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.answer_shift_offer(
  p_account_id UUID, p_contact_id UUID, p_yes BOOLEAN, p_reply_to TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_locum locum_profiles;
  v_offer shift_offers;
  v_shift shifts;
  v_open INTEGER;
  v_last_sent TEXT;
BEGIN
  -- Locks this locum, so two quick answers cannot hold clashing shifts.
  SELECT * INTO v_locum FROM locum_profiles
  WHERE contact_id = p_contact_id AND account_id = p_account_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('result', 'none'); END IF;

  IF p_reply_to IS NOT NULL THEN
    SELECT * INTO v_offer FROM shift_offers
    WHERE contact_id = p_contact_id AND account_id = p_account_id AND whatsapp_message_id = p_reply_to;
    IF NOT FOUND THEN RETURN jsonb_build_object('result', 'none'); END IF;
  ELSE
    SELECT count(*) INTO v_open FROM shift_offers o JOIN shifts s ON s.id = o.shift_id
    WHERE o.contact_id = p_contact_id AND o.status = 'sent' AND s.status IN ('offered', 'held', 'filled') AND s.starts_at > now();
    IF v_open = 0 THEN RETURN jsonb_build_object('result', 'none'); END IF;

    -- A bare "yes" only counts straight after an offer.
    SELECT m.message_id INTO v_last_sent
    FROM messages m JOIN conversations c ON c.id = m.conversation_id
    WHERE c.contact_id = p_contact_id AND c.account_id = p_account_id AND m.sender_type <> 'customer'
    ORDER BY m.created_at DESC LIMIT 1;
    SELECT * INTO v_offer FROM shift_offers
    WHERE contact_id = p_contact_id AND account_id = p_account_id AND status = 'sent' AND whatsapp_message_id = v_last_sent;
    IF NOT FOUND THEN RETURN jsonb_build_object('result', 'none'); END IF;
    IF v_open > 1 THEN RETURN jsonb_build_object('result', 'ambiguous'); END IF;
  END IF;

  IF NOT p_yes THEN
    IF v_offer.status = 'accepted' THEN
      RETURN jsonb_build_object('result', 'needs_staff', 'shift_id', v_offer.shift_id);
    ELSIF v_offer.status = 'declined' THEN
      RETURN jsonb_build_object('result', 'already', 'shift_id', v_offer.shift_id);
    END IF;
    UPDATE shift_offers SET status = 'declined' WHERE shift_id = v_offer.shift_id AND contact_id = p_contact_id;
    RETURN jsonb_build_object('result', 'declined', 'shift_id', v_offer.shift_id);
  END IF;

  IF v_offer.status = 'accepted' THEN
    RETURN jsonb_build_object('result', 'already', 'shift_id', v_offer.shift_id);
  ELSIF v_offer.status = 'released' THEN
    RETURN jsonb_build_object('result', 'needs_staff', 'shift_id', v_offer.shift_id);
  END IF;

  -- Things change between offer and answer: check the credentials again.
  SELECT * INTO v_shift FROM shifts WHERE id = v_offer.shift_id;
  IF v_shift.status = 'offered' AND cardinality(locum_blockers(v_locum, v_shift)) > 0 THEN
    RETURN jsonb_build_object('result', 'needs_staff', 'shift_id', v_offer.shift_id);
  END IF;

  -- The race is decided here. A second yes waits for this row, then
  -- finds the status is no longer 'offered'.
  UPDATE shifts SET status = 'held', locum_contact_id = p_contact_id
  WHERE id = v_offer.shift_id AND status = 'offered' AND starts_at > now();
  IF FOUND THEN
    UPDATE shift_offers SET status = 'accepted' WHERE shift_id = v_offer.shift_id AND contact_id = p_contact_id;
    RETURN jsonb_build_object('result', 'held', 'shift_id', v_offer.shift_id);
  END IF;

  UPDATE shift_offers SET status = 'taken' WHERE shift_id = v_offer.shift_id AND contact_id = p_contact_id;
  RETURN jsonb_build_object('result', 'taken', 'shift_id', v_offer.shift_id);
END;
$$;

-- Put a held or filled shift back on offer. Returns who had it.
CREATE OR REPLACE FUNCTION public.release_shift(p_account_id UUID, p_shift_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_contact UUID;
BEGIN
  SELECT locum_contact_id INTO v_contact FROM shifts
  WHERE id = p_shift_id AND account_id = p_account_id AND status IN ('held', 'filled') FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'shift is not held or filled' USING ERRCODE = 'P0002'; END IF;
  UPDATE shifts SET status = 'offered', locum_contact_id = NULL WHERE id = p_shift_id;
  UPDATE shift_offers SET status = 'released' WHERE shift_id = p_shift_id AND contact_id = v_contact;
  RETURN v_contact;
END;
$$;

REVOKE ALL ON FUNCTION public.locum_blockers(locum_profiles, shifts) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.shift_candidates(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.start_shift_offers(UUID, UUID, UUID[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.answer_shift_offer(UUID, UUID, BOOLEAN, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.release_shift(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.locum_blockers(locum_profiles, shifts), public.shift_candidates(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.start_shift_offers(UUID, UUID, UUID[]), public.answer_shift_offer(UUID, UUID, BOOLEAN, TEXT),
  public.release_shift(UUID, UUID) TO service_role;

-- ------------------------------------------------------------
-- Joining another team deletes the caller's old account if it is
-- empty. Same function as 047, but shifts and locums count as data.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.redeem_invitation(
  p_token_hash TEXT
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_inv account_invitations%ROWTYPE;
  v_old_account_id UUID;
  v_old_account_owner UUID;
  v_has_other_members BOOLEAN;
  v_has_data BOOLEAN;
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_inv
  FROM account_invitations
  WHERE token_hash = p_token_hash
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invitation not found' USING ERRCODE = '22023';
  END IF;
  IF v_inv.accepted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Invitation has already been redeemed'
      USING ERRCODE = '22023';
  END IF;
  IF v_inv.expires_at <= NOW() THEN
    RAISE EXCEPTION 'Invitation has expired' USING ERRCODE = '22023';
  END IF;

  SELECT p.account_id, a.owner_user_id
  INTO v_old_account_id, v_old_account_owner
  FROM profiles p
  JOIN accounts a ON a.id = p.account_id
  WHERE p.user_id = v_caller_id
  FOR UPDATE OF p, a;

  IF v_old_account_id IS NULL THEN
    RAISE EXCEPTION 'Caller has no profile' USING ERRCODE = '42501';
  END IF;

  IF v_old_account_id = v_inv.account_id THEN
    RAISE EXCEPTION 'You are already a member of this account'
      USING ERRCODE = '23505';
  END IF;

  IF v_old_account_owner <> v_caller_id THEN
    RAISE EXCEPTION 'You are already in a shared account; sign up with a different email to join this one'
      USING ERRCODE = '23505';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM profiles
    WHERE account_id = v_old_account_id
      AND user_id <> v_caller_id
  ) INTO v_has_other_members;

  IF v_has_other_members THEN
    RAISE EXCEPTION 'Your account has other members; remove them or transfer ownership before joining another account'
      USING ERRCODE = '23505';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM contacts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM conversations WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM broadcasts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automations WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automation_logs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automation_pending_executions WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM flows WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM flow_runs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM pipelines WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM deals WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM message_templates WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM tags WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM custom_fields WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM contact_notes WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM whatsapp_config WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM api_keys WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM webhook_endpoints WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM quick_replies WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM notifications WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_configs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_knowledge_documents WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_knowledge_chunks WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_usage_log WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM locum_profiles WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM shifts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM shift_offers WHERE account_id = v_old_account_id
    LIMIT 1
  ) INTO v_has_data;

  IF v_has_data THEN
    RAISE EXCEPTION 'Your account already contains data; sign up with a different email to join this one'
      USING ERRCODE = '23505';
  END IF;

  UPDATE profiles
  SET account_id = v_inv.account_id,
      account_role = v_inv.role
  WHERE user_id = v_caller_id;

  UPDATE account_invitations
  SET accepted_at = NOW(),
      accepted_by_user_id = v_caller_id
  WHERE id = v_inv.id;

  DELETE FROM accounts WHERE id = v_old_account_id;

  RETURN v_inv.account_id;
END;
$$;
