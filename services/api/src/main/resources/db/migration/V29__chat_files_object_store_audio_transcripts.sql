-- ADR 0032: chat files can live in the object store (MinIO); transcripts can come from audio.
alter table chat_files alter column data drop not null;
alter table chat_files add column storage_key text;
alter table chat_files add constraint chat_files_has_bytes check (data is not null or storage_key is not null);

alter table meeting_transcripts drop constraint meeting_transcripts_source_check;
alter table meeting_transcripts add constraint meeting_transcripts_source_check check (source in ('upload', 'provider', 'audio'));
