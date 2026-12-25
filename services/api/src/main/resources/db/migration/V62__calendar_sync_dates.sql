-- Calendar sync (ADR 0025 update): a link can now point from one changed or cancelled date of an outside
-- series to the local series it changes ('date'), next to whole events coming in ('in') or going out ('out').
alter table external_events drop constraint if exists external_events_direction_check;
alter table external_events add constraint external_events_direction_check check (direction in ('in', 'out', 'date'));
