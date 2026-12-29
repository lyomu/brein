# ADR 0043: Platform admin extensions built ahead of their triggers

Status: Accepted (owner, 2026-12-25). Extends ADR 0041 (stage 6 of the platform admin build plan).

## Context

The build plan held six console features until something outside the code was ready: production hosting, real payments, the first self-hosted customer, and stages 4 and 5. The owner chose to build four of them now against stand-ins. The status page, break-glass access and support sessions that can make changes still wait for stages 4 and 5.

## Decisions

1. **Revenue** is monthly recurring revenue by plan (seats billed × the price each workspace pays, for subscriptions that are active or past due), with churn and trial conversion by month. One row per plan per day is saved in `platform.revenue_daily`, hourly and whenever the page is opened, so a past month keeps its figure when prices change. A month before the first saved day shows a dash. Churn is the month's cancellations against subscriptions at the end of the month before; conversion is the share of that month's new workspaces that have ever subscribed. Subscription events are read from each workspace's audit log through `cb_billing_events`, kind and time only. The figures are only as real as the payment provider's events; today that is the stand-in.
2. **Licences stay signed offline.** The console records a licence only if the install's own public key (`LICENCE_PUBLIC_KEY`) verifies it, and reads customer, seats and end date from it. The signing key never comes to the server. Recording a licence makes a check-in token, shown once; only its hash is kept. Retiring a licence refuses its installs' check-ins; the install itself goes on working until the licence ends.
3. **Check-in is off by default and sends almost nothing.** A self-hosted install checks in only when both `INSTALL_CHECK_IN_URL` and `INSTALL_CHECK_IN_TOKEN` are set: once a day, or when an Owner asks. It sends a random install id, its version and how many workspaces and people it has, and nothing else. The reply is the newest published release and its notes, which the install shows. Check-ins arrive at `/api/v1/webhooks/install-check-in`, with the token as the only credential; a self-hosted install answers 404 there.
4. **Custom domains stop at proving ownership.** *Dropped by the owner on 2026-12-29 (ADR 0052), and removed the same day: migration V85 drops its table, which held no rows.* Staff add a domain to a workspace with a reason. It is verified when a TXT record at `_companybrain.<domain>` carries the token shown; pending domains are checked every hour for a week, then marked not verified, and a verified one that loses its record is marked not verified. A domain belongs to one workspace, a workspace has five at most, and our own domain can't be added. Certificates, and using the domain for sign-in, links and chat, wait for production hosting.
5. **One console, two deployments.** `@DeploymentOnly` marks endpoints that exist only on our cloud (billing, credits, payment steps, revenue, licences, installs, releases) or only on a self-hosted install (its check-in). Elsewhere they answer 404, checked after the role. `LICENCE_REQUIRED=true` is what makes an install self-hosted. The console hides the same pages, and a workspace's Billing tab, using `selfHosted` from `/auth/me`. Support access is cloud-only too: the marker also goes on a whole controller, and outside the console a second guard answers 404 (ADR 0050), so a self-hosted install has no support sessions, requests, repairs or break-glass.

## Consequences

- Migration V56 adds `platform.revenue_daily`, `platform.licences`, `platform.installs`, `platform.releases`, `platform.install_identity` and `platform.custom_domains`, all reachable only by the console's login, and `cb_billing_events`.
- New settings: `CB_VERSION`, `INSTALL_CHECK_IN_URL`, `INSTALL_CHECK_IN_TOKEN`.
- Not tried with a real payment provider, a real self-hosted customer or real DNS; tests use a stand-in vendor and a stand-in DNS answer.
