-- Five subcategories move to the booking workflow that fits them (gap 15, PR #279, 3 Dec 2026).
--
-- Matches packages/contracts/src/data/category-master.json (and the generated
-- packages/booking-config/src/data/subcategory-variants.json):
--
--   holiday_honeymoon_packages  travel_packages (quote)  -> luxury_safaris (dated trip with places)
--   wellness_retreats           travel_packages (quote)  -> workshops (dated session with places)
--   yacht_charters              travel_packages (quote)  -> car_rental (hire from a start to an end)
--   tailoring_alterations       dry_cleaning (laundry)   -> personalized_gifts (made to order by a due date)
--   pet_boarding_daycare        reservations (quote)     -> warehousing (check-in to pick-up across dates)
--
-- 1. category_config: each subcategory's entry (setup fields, workflow hints)
--    is copied again from its new base, under its own id, name, category,
--    group and icon, in the same place in its category. Holiday packages,
--    tailoring and pet boarding keep their own setup fields, as the master
--    list says (`fields`); retreats and yacht charters take their new base's.
-- 2. merchant_application_registry nexg-booking-2026-11-16.1: each takes its
--    new base's setup questions, so an application asks and validates them.
--    The three that keep their fields keep their questions too.
--
-- No merchant used any of the five on 3 Dec 2026, and no application chose
-- them (one application lists Private Dining, which stays as it is). Only the
-- current registry revision lists them; older revisions are unchanged.
--
-- Idempotent: safe to run more than once.

-- workflow: the steps shown for the subcategory where its base's would mislead (a warehouse's shipments).
-- keep_fields: the subcategory keeps its own setup fields and their questions where the new base's would
-- mislead (a tailor's garments, not a gift shop's messages; a kennel, not price per square foot).
create temporary table _moved (id text, base text, workflow text, keep_fields boolean) on commit drop;
insert into _moved values
  ('holiday_honeymoon_packages', 'luxury_safaris', null, true),
  ('wellness_retreats', 'workshops', null, false),
  ('yacht_charters', 'car_rental', null, false),
  ('tailoring_alterations', 'personalized_gifts', null, true),
  ('pet_boarding_daycare', 'warehousing',
   'Choose a place → check-in and pick-up dates → pet details → availability → price → payment → check-in → pick-up', true);

-- Each new base's entry, from whichever category holds it (current or retired).
create temporary table _moved_base on commit drop as
select distinct on (e.value ->> 'id') e.value ->> 'id' as id, e.value as entry
from public.category_config cc,
  jsonb_array_elements(coalesce(cc.subcategories, '[]'::jsonb) || coalesce(cc.retired_subcategories, '[]'::jsonb)) e(value)
where e.value ->> 'id' in (select base from _moved)
order by e.value ->> 'id', (cc.category = e.value ->> 'categoryId') desc;

do $$
declare missing text;
begin
  select string_agg(m.base, ', ') into missing
  from _moved m where not exists (select 1 from _moved_base b where b.id = m.base);
  if missing is not null then
    raise exception 'category_config has no entry for the new bases: %', missing;
  end if;
  select string_agg(m.id, ', ') into missing
  from _moved m
  where not m.keep_fields and not exists (
    select 1 from public.merchant_application_registry r
    where r.revision = 'nexg-booking-2026-11-16.1' and r.profile_questions ? m.base
  );
  if missing is not null then
    raise exception 'The application registry has no questions for the new bases of: %', missing;
  end if;
end $$;

-- 1. category_config.
update public.category_config cc
set subcategories = (
    select jsonb_agg(
      case when m.id is null then e.value
        else b.entry
          - 'group'
          || jsonb_build_object('id', e.value ->> 'id', 'name', e.value ->> 'name', 'categoryId', cc.category)
          || case when e.value ? 'group' then jsonb_build_object('group', e.value -> 'group') else '{}'::jsonb end
          || case when e.value ? 'icon' then jsonb_build_object('icon', e.value -> 'icon') else '{}'::jsonb end
          || case when m.workflow is null then '{}'::jsonb else jsonb_build_object('defaultWorkflow', m.workflow) end
          || case when m.keep_fields and e.value ? 'fields' then jsonb_build_object('fields', e.value -> 'fields') else '{}'::jsonb end
      end
      order by e.ordinality)
    from jsonb_array_elements(cc.subcategories) with ordinality e(value, ordinality)
    left join _moved m on m.id = e.value ->> 'id'
    left join _moved_base b on b.id = m.base
  ),
  updated_at = now()
where jsonb_typeof(cc.subcategories) = 'array'
  and exists (
    select 1 from jsonb_array_elements(cc.subcategories) e(value)
    where e.value ->> 'id' in (select id from _moved)
  );

-- 2. The application registry.
update public.merchant_application_registry r
set profile_questions = r.profile_questions || (
    select jsonb_object_agg(m.id, r.profile_questions -> m.base) from _moved m where not m.keep_fields
  )
where r.revision = 'nexg-booking-2026-11-16.1';
