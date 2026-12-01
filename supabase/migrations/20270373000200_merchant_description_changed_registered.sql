-- merchant.description_changed is registered.
--
-- 20270372000100 (merchant_short_description) logs merchant.description_changed
-- from rpc_merchant_set_short_description, but the action was not added to the
-- registry, so every use would raise an audit.unknown_action alert and
-- supabase/tests/80_merchant_actions_registered.sql fails on main. Info, like
-- merchant.settings_changed: it records that the description changed, not the
-- text, so it lists no PII fields.
--
-- Rollback: delete from audit.action_registry where action = 'merchant.description_changed'.

insert into audit.action_registry (action, module, default_severity, description) values
  ('merchant.description_changed', 'merchants', 'info',
   'Merchant changed its store''s short description. Records that it changed, not the text.')
on conflict (action) do nothing;
