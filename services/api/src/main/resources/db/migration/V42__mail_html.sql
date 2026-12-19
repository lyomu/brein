-- The formatted (HTML) body of a message, kept as received. It is cleaned and shown in the browser inside a sandbox (ADR 0037).
alter table mail_messages add column body_html text;
