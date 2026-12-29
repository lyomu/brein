-- Companies no longer have addresses of their own: every company is at app.<domain>/w/<company> (ADR 0052, d-20).
-- The custom domains tool (V56, ADR 0043) is removed, and with it its table. It never reached production hosting:
-- domains could only be proven, never used. When this was written the table held no rows on any install we run.
drop index if exists platform.platform_custom_domains_workspace;
drop table if exists platform.custom_domains;
