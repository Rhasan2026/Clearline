-- Phase P1 Blueprint Artifact: Cross-tenant RLS verification test (Supabase / PostgreSQL reference)
-- Run with: supabase test db
begin;
select plan(3);

-- Setup two isolated tenants (Org A and Org B)
insert into organizations (id, name) values
  ('11111111-1111-1111-1111-111111111111', 'Org Alpha'),
  ('22222222-2222-2222-2222-222222222222', 'Org Beta');

insert into crm_contacts (id, org_id, display_name, source, trigger_event_id) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111', 'Alpha Lead', 'comment_trigger', gen_random_uuid()),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '22222222-2222-2222-2222-222222222222', 'Beta Lead', 'comment_trigger', gen_random_uuid());

-- Simulate authenticated JWT for Org Alpha using app_metadata (NOT user_metadata)
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000001","app_metadata":{"org_id":"11111111-1111-1111-1111-111111111111","role":"owner"}}';

select is(
  (select count(*)::int from crm_contacts where org_id = '22222222-2222-2222-2222-222222222222'),
  0,
  'INV-7: Org Alpha sees zero rows from Org Beta'
);

select throws_ok(
  $$insert into crm_contacts (org_id, display_name, source) values ('22222222-2222-2222-2222-222222222222', 'Spoofed', 'manual')$$,
  '42501',
  null,
  'INV-7: Cross-tenant insert rejected by WITH CHECK'
);

select is(
  (select count(*)::int from crm_contacts),
  1,
  'INV-7: Org Alpha sees only its own tenant rows'
);

select * from finish();
rollback;
