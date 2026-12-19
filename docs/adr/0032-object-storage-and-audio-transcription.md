# 0032. Chat files in MinIO, and audio transcription with Whisper

Status: proposed, for the owner to review. Follows your decisions: move chat files to MinIO; self-hosted Whisper; transcripts kept 90 days.

## Decisions

**Chat files now go to MinIO (S3-compatible object storage).**
- New small `storage` module with an `ObjectStore` interface. The MinIO client signs requests with AWS Signature V4 and runs on Java's built-in HTTP client, so **no new dependency was added** (this answers the "adds an S3 client dependency" worry; the official SDK is large and we use three calls: put, get, delete). The signing code is checked against Amazon's own published example, and the whole flow was run against a real MinIO container.
- Object keys start with the workspace id (`<tenant>/chat/<file id>`). Every download still goes through the API and the same permission check as before; MinIO is never exposed to browsers, so channel access rules are unchanged.
- The bytes are sent to MinIO outside any database transaction (a short transaction before and after), per the project rule about outside calls.
- Deleting a message deletes its files from MinIO after the database commit.
- If no endpoint is configured the store is off and files stay in the database, so a bare local setup keeps working. Files uploaded before this change stay in the database and are still served; nothing was migrated automatically.
- The bucket is created on first use. The API uses the MinIO root login from `.env`; a dedicated MinIO user with access only to this bucket would be tidier for production.

**Meeting audio is transcribed by a self-hosted Whisper server.**
- A `whisper` service is in the compose file behind the `transcription` profile (it downloads a model, runs on the CPU and is slow). The API talks to any server with the OpenAI-style route `/audio/transcriptions`, so a hosted provider could replace it by changing one address.
- Only the meeting organiser can upload a recording, and only after every attendee has agreed. Consent is checked **before** the audio is sent anywhere and again when saving, in case someone withdrew meanwhile. Withdrawing consent still erases the transcript.
- The recording is passed through and **never stored**; only the text is kept (marked with source "audio").
- Transcripts, with their summaries, are **deleted after 90 days** by an automatic job (every six hours, each deletion written to the audit log). Change it with `TRANSCRIPT_RETENTION_DAYS`.
- Recordings up to 50 MB. Longer meetings need a split recording until streaming is built.

## Consequences
- Whisper's quality on the small CPU model is modest; use a larger model or a GPU image for real use.
- Audio uploads are synchronous: the request waits for transcription (up to ten minutes). A background job with progress is the better design for long recordings.
- Self-hosting keeps audio on your servers, so d-06 (Anthropic data terms) does not apply to transcription itself; it still applies when a transcript is summarised.

## Not built / not checked
Whisper was tested only against a stand-in server, not the real image. Moving old database files into MinIO, a bucket-limited MinIO user, speaker names, live transcription, and audio longer than 50 MB.
