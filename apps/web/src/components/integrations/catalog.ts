/** What each service does, its icon, and where an admin registers the app it signs in with. */
export interface ServiceInfo {
  icon: string;
  description: string;
  /** Where to create the app (client id and secret). Absent for Teams, which needs no app. */
  console?: { label: string; url: string };
  /** The steps at the provider, in its own words. */
  steps?: string[];
  /** What to do with the webhook address and secret at the provider. */
  webhook?: string;
  /** Slack signs its events with its own signing secret, which is pasted here rather than made here. */
  providerSecret?: string;
}

export const SERVICES: Record<string, ServiceInfo> = {
  google: {
    icon: 'calendar_month',
    description: "Two-way sync of each person's Google Calendar, every 15 minutes.",
    console: { label: 'Google Cloud console', url: 'https://console.cloud.google.com/apis/credentials' },
    steps: ['Turn on the Google Calendar API for the project.', 'Create credentials: an OAuth client ID of type "Web application".', 'Add the redirect address below under "Authorised redirect URIs".', 'On the consent screen, add the scopes below.'],
    webhook: 'Calendar change notifications are signed with this secret as the channel token.',
  },
  microsoft: {
    icon: 'event',
    description: "Two-way sync of each person's Outlook calendar, every 15 minutes.",
    console: { label: 'Microsoft Entra admin centre', url: 'https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade' },
    steps: ['Register an application for accounts in any organisation directory.', 'Under Authentication, add a Web platform with the redirect address below.', 'Under Certificates & secrets, make a client secret.', 'Under API permissions, add the delegated Microsoft Graph permissions below.'],
    webhook: 'Calendar change notifications carry this secret as their client state.',
  },
  github: {
    icon: 'code',
    description: 'Lets each person link their GitHub account; checks the repositories they can see.',
    console: { label: 'GitHub developer settings', url: 'https://github.com/settings/developers' },
    steps: ['Make a new OAuth app (under your organisation, to share it).', 'Set "Authorization callback URL" to the redirect address below.', 'Generate a client secret.'],
    webhook: 'In the repository or organisation, Settings → Webhooks: Payload URL is this address, content type application/json, and Secret is this secret.',
  },
  slack: {
    icon: 'forum',
    description: 'Posts workflow messages to Slack channels and receives Slack events.',
    console: { label: 'Slack app settings', url: 'https://api.slack.com/apps' },
    steps: ['Create an app from scratch in your Slack workspace.', 'Under OAuth & Permissions, add the redirect address below and the bot token scopes below.', 'Copy the client ID and secret from Basic Information.'],
    webhook: 'Under Event Subscriptions, set the Request URL to this address.',
    providerSecret: 'Slack signing secret (Basic Information → App Credentials)',
  },
  teams: {
    icon: 'groups',
    description: 'Posts workflow messages to a Teams channel through an incoming webhook.',
    steps: ['In the Teams channel, open Workflows (or Connectors) and add "Post to a channel when a webhook request is received".', 'Copy the webhook address it gives you and paste it below.'],
  },
  hubspot: {
    icon: 'handshake',
    description: 'Connects your HubSpot CRM; checks that contacts can be read.',
    console: { label: 'HubSpot developer account', url: 'https://developers.hubspot.com/' },
    steps: ['Create a public app (or a legacy app) in your developer account.', 'On the Auth tab, add the redirect address below and the scopes below.', 'Copy the client ID and secret from the Auth tab.'],
    webhook: 'In the app\'s Webhooks settings, set the target URL to this address.',
  },
  salesforce: {
    icon: 'cloud',
    description: 'Connects your Salesforce org.',
    console: { label: 'Salesforce Setup → App Manager', url: 'https://login.salesforce.com/lightning/setup/NavigationMenus/home' },
    steps: ['In App Manager, make a new connected app and enable OAuth settings.', 'Set the callback URL to the redirect address below and add the scopes below.', 'Copy the consumer key (client ID) and consumer secret.'],
    webhook: 'Outbound messages or platform events can be sent to this address.',
  },
  figma: {
    icon: 'design_services',
    description: 'Lets each person link Figma to open design files they can see.',
    console: { label: 'Figma developer apps', url: 'https://www.figma.com/developers/apps' },
    steps: ['Create a new app.', 'Add the redirect address below as a callback.', 'Copy the client ID and secret.'],
    webhook: 'Figma webhooks (set up through its API) can post to this address, with this secret as their passcode.',
  },
  zoom: {
    icon: 'videocam',
    description: "Lets each person link Zoom; checks their upcoming meetings.",
    console: { label: 'Zoom App Marketplace', url: 'https://marketplace.zoom.us/develop/create' },
    steps: ['Build a general app that uses OAuth (user-managed).', 'Add the redirect address below as the OAuth redirect URL and to the allow list.', 'Add the scopes below and copy the client ID and secret.'],
    webhook: 'Under Event Subscriptions, set the event notification endpoint to this address.',
  },
  dropbox: {
    icon: 'folder',
    description: "Lets each person link Dropbox; checks the files they can list.",
    console: { label: 'Dropbox App Console', url: 'https://www.dropbox.com/developers/apps' },
    steps: ['Create an app with scoped access.', 'Under OAuth 2, add the redirect address below.', 'On the Permissions tab, tick the scopes below, then copy the app key (client ID) and secret.'],
    webhook: 'Under Webhooks, add this address.',
  },
};

export const serviceInfo = (id: string): ServiceInfo => SERVICES[id] ?? { icon: 'extension', description: '' };
