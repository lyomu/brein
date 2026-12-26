# ADR 0048: Setting up integrations in the app

Status: Accepted (owner, 2026-12-27). Extends ADR 0025 (integrations).

## Context

Every service (Google, Microsoft, GitHub, Slack, HubSpot, Salesforce, Figma, Zoom, Dropbox) signs people in through an OAuth app registered with it. Until now its client ID and secret could only come from the server's environment (`GOOGLE_CLIENT_ID` and so on), so no workspace could set a service up itself. The page put every control inline. Disconnecting deleted only our copy of the tokens: the grant stayed live at the provider.

The owner chose per-workspace setup in a dialog, with the server's settings kept as a fallback.

## Decision

1. **A workspace's own app.**
   - New table `integration_apps` (V79): one row per workspace and service, holding the client ID and the client secret, sealed with `SECRETS_KEY` like tokens are. Row-level security as for every tenant table.
   - Only people who manage the workspace (`org.manage`) save or remove it: `PUT` and `DELETE /api/v1/integrations/{provider}/app`. A first save needs a secret. Later saves may leave it out to keep the saved one. The secret is never returned.
   - Teams has no app: it still connects with an incoming-webhook address.
   - Each save and removal is audited (provider, whether the secret or client changed; never the values).
2. **Which app signs in.** Sign-in, the token exchange, refresh, automatic sync, messages and revocation all use the workspace's app when it has one, else the installation's. The provider list says which (`setup`: workspace, installation, none, not_needed). Managers also get the redirect address to register (`{workspace address}/api/v1/integrations/callback/{provider}`), the scopes asked for, and the workspace's client ID.
3. **Disconnecting withdraws the grant.**
   - Before our copy is deleted, the provider is asked to withdraw it, outside any transaction:
     - Google, Salesforce and Zoom: the revoke address beside their token address.
     - Slack: `auth.revoke`.
     - Dropbox: `auth/token/revoke`.
     - GitHub: deletes the app's grant.
     - HubSpot: deletes the refresh token.
   - Microsoft and Figma have no such call.
   - The answer says what happened (`revoked`, `not_offered`, `failed`) and is audited. A failure there never blocks the disconnect.
4. **The page.**
   - Integrations shows a card per service, grouped Connected, Ready to connect and Needs setup. Each card opens a settings dialog:
     - **Connection:** connect, health, Sync now or Check it works, a test message for Slack and Teams, and Disconnect with a confirmation.
     - **Setup** (managers only): where to make the app, the steps there, the redirect address and scopes with copy buttons, then the client ID and secret.
     - **Webhook:** the address and a secret shown once. For Slack, its signing secret is pasted in.
     - **History.**
   - Back from a sign-in, the service's dialog opens again.

## Consequences

- The environment variables of ADR 0025 are now optional: they set an app every workspace can use until it adds its own.
- Changing a workspace's client ID leaves existing connections on the old app. They fail at their next refresh and show "Needs attention", and people connect again. The dialog warns about this.
- Rotating `SECRETS_KEY` makes saved client secrets unreadable as well as tokens: admins enter them again.
- Nothing here has run against the real providers, only the stand-in server. What is left is registering real apps and trying each sign-in, sync, webhook and disconnect.

## How it was checked

- **API (IntegrationsIT):**
  - members can neither set up an app nor see its details
  - bad client IDs, a first save with no secret, and Teams are refused
  - the secret is sealed in the database and never returned
  - sign-in and token exchange use the workspace's app
  - a change without a secret keeps the saved one through a refresh
  - removing the app falls back to the installation's
  - a service with no installation app becomes connectable once the workspace adds one
  - disconnecting revokes at Google (refresh token), GitHub (with the app's credentials) and Slack
- **TenantIsolationIT:** covers `integration_apps`.
- **Web:** cards and badges; the dialog's sync, webhook, history and disconnect; setup showing the redirect address, scopes and console link and sending the client ID and secret; connect asking for the sign-in address; axe with the dialog open.
- **By eye:** checked in headless Chrome against the local stack.
