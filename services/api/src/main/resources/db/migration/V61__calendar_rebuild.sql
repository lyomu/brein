-- The calendar rebuilt in the style of Google Calendar and Outlook (ADR 0019 update): each person's
-- time zone, events that repeat in their own zone with richer rules, changes to one occurrence,
-- reminders, video links, outside guests and focus blocks.

-- A person's time zone, an IANA name such as Africa/Nairobi; null means "use the browser's".
alter table users add column time_zone text check (time_zone is null or length(time_zone) between 1 and 64);

alter table events
  add column time_zone        text not null default 'UTC' check (length(time_zone) between 1 and 64),
  add column recur_by_day     text[] not null default '{}' check (recur_by_day <@ array['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU']),
  add column recur_month_mode text not null default 'day' check (recur_month_mode in ('day', 'weekday', 'last')),
  add column recur_count      integer check (recur_count is null or recur_count between 1 and 500),
  add column video_url        text check (video_url is null or (length(video_url) <= 500 and video_url like 'https://%')),
  add column reminders        integer[] not null default '{10}' check (cardinality(reminders) <= 5 and reminders <@ array[0, 5, 10, 15, 30, 60, 120, 1440, 2880, 10080]),
  add column kind             text not null default 'event' check (kind in ('event', 'focus')),
  -- iCalendar SEQUENCE, raised on every change, so guests' calendar apps replace the old copy
  add column ics_sequence     integer not null default 0;

-- An attendee can turn an event's reminders off for themselves.
alter table event_attendees add column reminders_off boolean not null default false;

-- One changed occurrence of a repeating event, found by when it would have started.
create table event_overrides (
  tenant_id   uuid not null references tenants (id),
  event_id    uuid not null,
  occurs_at   timestamptz not null,
  starts_at   timestamptz not null,
  ends_at     timestamptz not null,
  title       text check (title is null or length(title) between 1 and 200),
  description text check (description is null or length(description) <= 5000),
  location    text check (location is null or length(location) <= 200),
  video_url   text check (video_url is null or (length(video_url) <= 500 and video_url like 'https://%')),
  updated_at  timestamptz not null default now(),
  primary key (event_id, occurs_at),
  check (ends_at >= starts_at),
  foreign key (tenant_id, event_id) references events (tenant_id, id) on delete cascade
);

-- Which reminders went out, so a reminder is sent once. recipient is a membership or a guest id.
create table event_reminders_sent (
  tenant_id uuid not null references tenants (id),
  event_id  uuid not null,
  occurs_at timestamptz not null,
  recipient uuid not null,
  minutes   integer not null,
  sent_at   timestamptz not null default now(),
  primary key (event_id, occurs_at, recipient, minutes),
  foreign key (tenant_id, event_id) references events (tenant_id, id) on delete cascade
);
create index event_reminders_sent_at on event_reminders_sent (sent_at);

-- People outside the workspace invited by email. Only the hash of their answer link is kept.
create table event_guests (
  id         uuid primary key,
  tenant_id  uuid not null references tenants (id),
  event_id   uuid not null,
  email      text not null check (length(email) between 3 and 254),
  name       text not null default '' check (length(name) <= 120),
  response   text not null default 'pending' check (response in ('pending', 'accepted', 'tentative', 'declined')),
  token_hash text not null,
  invited_at timestamptz not null default now(),
  answered_at timestamptz,
  unique (tenant_id, id),
  unique (token_hash),
  foreign key (tenant_id, event_id) references events (tenant_id, id) on delete cascade
);
create unique index event_guests_email on event_guests (event_id, lower(email));

do $$
declare t text;
begin
  foreach t in array array['event_overrides', 'event_reminders_sent', 'event_guests'] loop
    execute format('alter table %I enable row level security', t);
    execute format(
      'create policy tenant_isolation on %I using (tenant_id = cb_current_tenant()) with check (tenant_id = cb_current_tenant())',
      t);
  end loop;
end $$;
grant select, insert, update, delete on event_overrides, event_reminders_sent, event_guests to ${app_role};
