-- Self-reviews (V65) sit beside the manager's review of the same person in the same cycle,
-- so a cycle holds one review per person per kind rather than one per person.
alter table reviews drop constraint reviews_cycle_id_reviewee_id_key;
alter table reviews add constraint reviews_cycle_reviewee_kind_key unique (cycle_id, reviewee_id, kind);
