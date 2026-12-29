import type { Guide } from '../types';

export const connectAMailbox: Guide = {
  slug: 'connect-a-mailbox',
  title: 'Connect a mailbox',
  summary: 'Bring your email into Company Brain, or set up an inbox your team shares, such as support@.',
  category: 'communication-and-mail',
  searchWords: [
    'email', 'e-mail', 'inbox', 'add email', 'email account', 'mail account', 'gmail', 'google mail', 'yahoo', 'icloud',
    'apple mail', 'outlook', 'hotmail', 'imap', 'smtp', 'app password', 'shared inbox', 'support inbox', 'link email',
  ],
  who: 'Any member of the workspace can connect their own mailbox. A shared inbox needs someone who manages the workspace.',
  guests: 'No. Mail is for workspace members.',
  needs: [
    'The email address you want to connect.',
    'Its password, or an app password if your provider asks for one. See **App passwords** below.',
    'For a shared inbox: the right to manage the workspace.',
  ],
  steps: [
    {
      text: 'Open **Administration** from the menu. In the list beside it, under **Communication**, choose **Mail setup**. Once you have a mailbox connected, **Mail setup** is also at the bottom of the folder list in **Mail**.',
      picture: { id: 'mail-setup-link', alt: 'The Administration page. In the list on the left, under Communication, the Mail setup link is outlined and marked 1.' },
    },
    {
      text: 'Go to the **Connect a mailbox** section, near the bottom of the page. Type the full address in **Email address**.',
      picture: { id: 'connect-a-mailbox-form', alt: 'The Connect a mailbox form on the Mail setup page, with an email address typed in. The Email address field is outlined and marked 2.' },
    },
    {
      text: 'Leave **Sign-in name (optional)** empty, unless your provider gave you a sign-in name that isn’t your email address.',
    },
    {
      text: 'In **Password or app password**, enter the mailbox’s password, or an app password if your provider needs one.',
    },
    {
      text: 'In **Kind**, keep **Personal (only the owner sees it)** for your own mail. Choose **Shared inbox** for an address a team shares. Only people who manage the workspace can connect a shared inbox.',
    },
    {
      text: 'Press **Find settings**. Company Brain looks up your provider’s servers and fills in **Incoming server**, **Incoming port**, **Outgoing server** and **Outgoing port**. A line beside the button says it found them.',
    },
    {
      text: 'Check the servers. If your provider’s help page gives different ones, type those instead.',
    },
    {
      text: 'Press **Connect mailbox**. Company Brain signs in to your mailbox to check the settings before it saves anything. When it works you see **Mailbox connected.**, and the address appears under **Mailboxes**.',
      picture: { id: 'connect-mailbox-button', alt: 'The filled Connect a mailbox form, with the password hidden. The Connect mailbox button is outlined and marked 8.' },
    },
  ],
  sections: [
    {
      title: 'App passwords',
      paragraphs: [
        'An app password is a separate password your email provider makes for one app. Many providers won’t let other apps use your normal password, especially when you have two-step sign-in turned on. Make one at your provider, copy it into **Password or app password**, and keep your normal password to yourself.',
      ],
      list: [
        'Gmail: turn on 2-Step Verification first, then create an app password. Google’s steps: [Sign in with app passwords](https://support.google.com/accounts/answer/185833). Some accounts, such as those using only security keys or work and school accounts, don’t offer app passwords.',
        'Yahoo Mail: on your account’s security page, choose **Create app password**. Yahoo’s steps: [Generate and manage app passwords](https://help.yahoo.com/kb/SLN15241.html).',
        'iCloud Mail: turn on two-factor authentication, then create an app-specific password at account.apple.com. Apple’s steps: [Sign in to apps with your Apple Account using app-specific passwords](https://support.apple.com/en-us/102654). Apple’s server names are on [iCloud Mail server settings](https://support.apple.com/en-us/102525).',
        'Outlook.com, Hotmail and Live: these can’t be connected yet. Microsoft stopped accepting passwords from other email apps in September 2024, and Company Brain signs in with a password. See [Microsoft’s notice](https://support.microsoft.com/en-us/office/modern-authentication-methods-now-needed-to-continue-syncing-outlook-email-in-non-microsoft-email-apps-c5d65390-9676-4763-b41f-d7986499a90d).',
        'Work email from your company: ask your IT team whether other email apps may sign in with a password, and for the server names.',
      ],
    },
  ],
  notes: [
    'A personal mailbox is seen only by you. A shared inbox is seen by the people a manager adds with **Members** beside it under **Mailboxes**.',
    'Company Brain reads your mail without marking it as read in your other email apps.',
    'Until the first mail arrives, the mailbox shows **Not synced yet**. This can take a few minutes.',
  ],
  problems: [
    {
      problem: '“The mail host refused the username or password.”',
      fix: 'Check the password for typing errors. Most large providers need an app password, not your normal one. If your provider signs you in with a name that isn’t your address, put it in **Sign-in name (optional)**. For iCloud, try the part of your address before @icloud.com.',
    },
    {
      problem: '“Could not reach the incoming (IMAP) server” or “outgoing (SMTP) server”',
      fix: 'Check the server names and ports against your provider’s help page. Usual ports are 993 for incoming and 587 for outgoing. Some company networks block these ports, so ask your IT team.',
    },
    {
      problem: '“That address is already connected.”',
      fix: 'Someone in your workspace has already connected this address. If it’s a shared inbox, ask a manager to add you under **Members**.',
    },
    {
      problem: '“Only people who manage the workspace can connect a shared inbox.”',
      fix: 'Ask someone who manages your workspace to connect it, or connect it as **Personal (only the owner sees it)** if it’s only yours.',
    },
    {
      problem: '“Connections without encryption need a manager’s approval.”',
      fix: 'Your provider’s servers were found without encryption. Ask a manager to connect it, or check whether your provider offers encrypted servers.',
    },
    {
      problem: 'An address you use is an alias',
      fix: 'Connect the main address of the mailbox, not the alias. Mail sent to the alias still arrives in it.',
    },
  ],
  related: [],
  appPaths: ['/admin', '/admin/mail', '/mail'],
  lastChecked: '2026-12-29',
};
