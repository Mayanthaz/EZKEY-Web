-- ============================================================
-- Migration 016: admin review of Didit "In Review" sessions
-- ============================================================
-- When Didit cannot decide on its own (for example the ID's date of birth does not match what
-- the applicant typed), it puts the session "In Review" and waits for a person. These functions
-- let the admin KYC page do that review without opening the Didit console:
--
--   admin_get_verification_session  which Didit session belongs to an application
--   admin_record_didit_status       store Didit's latest decision on the application
--
-- The backend calls Didit itself (refresh, approve or decline the session) and then records the
-- result here, as the signed-in admin. Both need the 'kyc' permission, like
-- admin_review_verification. They also cover local development, where Didit's webhook cannot
-- reach the server.

BEGIN;

CREATE OR REPLACE FUNCTION public.admin_get_verification_session(p_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_admin public.admins := public.admin_internal_require('kyc');
  v_ver public.seller_verifications;
BEGIN
  SELECT * INTO v_ver FROM public.seller_verifications WHERE id = p_id;
  IF NOT FOUND THEN
    PERFORM public.admin_internal_fail(404, 'NOT_FOUND', 'Verification not found.');
  END IF;
  RETURN jsonb_build_object(
    'id', v_ver.id, 'user_id', v_ver.user_id, 'didit_session_id', v_ver.didit_session_id,
    'workflow_id', v_ver.workflow_id, 'status', v_ver.status,
    'application_status', v_ver.application_status);
END;
$$;

-- p_follow: an open application (pending/submitted) follows Didit's status, the same way the
--   webhook does. The backend passes FALSE when it has just declined a session for an admin
--   rejection, so admin_review_verification can still record the rejection and its reason.
-- p_action: set when the admin approved or declined the session in Didit; it is audited.
CREATE OR REPLACE FUNCTION public.admin_record_didit_status(
  p_id UUID, p_status TEXT, p_decision JSONB DEFAULT NULL, p_follow BOOLEAN DEFAULT TRUE,
  p_action TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_admin public.admins := public.admin_internal_require('kyc');
  v_ver public.seller_verifications;
  v_app TEXT;
BEGIN
  IF NULLIF(p_status, '') IS NULL OR length(p_status) > 40 THEN
    PERFORM public.admin_internal_fail(400, 'BAD_REQUEST', 'A Didit status is required.');
  END IF;
  IF p_action IS NOT NULL
     AND p_action NOT IN ('verification.didit_approved', 'verification.didit_declined') THEN
    PERFORM public.admin_internal_fail(400, 'BAD_REQUEST', 'Unknown action.');
  END IF;
  SELECT * INTO v_ver FROM public.seller_verifications WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM public.admin_internal_fail(404, 'NOT_FOUND', 'Verification not found.');
  END IF;

  -- Same mapping as DiditService.mapDiditStatusToVerificationStatus. Didit can never make an
  -- application 'verified': only admin_review_verification does that.
  v_app := v_ver.application_status;
  IF COALESCE(p_follow, TRUE) AND v_app IN ('pending', 'submitted') THEN
    v_app := CASE
      WHEN p_status IN ('Declined', 'Expired', 'Abandoned', 'Kyc Expired', 'KYC Expired') THEN 'rejected'
      WHEN p_status IN ('Approved', 'In Progress', 'In Review', 'Resubmitted', 'Awaiting User') THEN 'submitted'
      ELSE 'pending'
    END;
  END IF;

  UPDATE public.seller_verifications
     SET status = p_status,
         raw_decision = COALESCE(p_decision, raw_decision),
         application_status = v_app,
         rejected_at = CASE WHEN v_app = 'rejected' AND v_ver.application_status <> 'rejected'
                            THEN NOW() ELSE rejected_at END
   WHERE id = p_id;

  IF p_action IS NOT NULL THEN
    PERFORM public.admin_internal_log(v_admin.id, p_action, 'seller_verification', p_id::TEXT,
      jsonb_build_object('user_id', v_ver.user_id, 'didit_session_id', v_ver.didit_session_id,
                         'didit_status', p_status));
  END IF;

  RETURN jsonb_build_object('ok', TRUE, 'user_id', v_ver.user_id, 'status', p_status,
                            'application_status', v_app);
END;
$$;

-- Same rule as migration 009: only signed-in users may call these (each checks for an active
-- admin with the 'kyc' permission), never anon.
REVOKE ALL ON FUNCTION public.admin_get_verification_session(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_verification_session(UUID) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_record_didit_status(UUID, TEXT, JSONB, BOOLEAN, TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_record_didit_status(UUID, TEXT, JSONB, BOOLEAN, TEXT)
  TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
