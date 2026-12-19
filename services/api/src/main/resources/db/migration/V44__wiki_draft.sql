-- A wiki page can be a draft: visible only to the person who created it until they publish it
-- (ADR 0038). Existing pages stay published.
alter table wiki_pages add column draft boolean not null default false;
create index wiki_pages_drafts on wiki_pages (created_by) where draft and archived_at is null;
