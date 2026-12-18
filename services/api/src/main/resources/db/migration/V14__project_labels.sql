-- Free-form tags on a project, so people can group and find projects (for example "Q1" or "Customer").
alter table projects add column labels text[] not null default '{}';
