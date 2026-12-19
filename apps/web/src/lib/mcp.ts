/* MCP servers a workspace has connected. Shapes mirror services/api integrations/Mcp. */
import { asList, makeCall, preview } from './api-call';

const call = makeCall('/api/v1/integrations/mcp');

export interface McpServer { id: string; name: string; url: string; enabled: boolean; hasToken: boolean; tools: { name: string; description: string }[]; allowed: string[]; lastError: string | null }

export const listMcp = () => preview<McpServer[]>([], async () => asList<McpServer>(await call('GET', '')));
export const addMcp = (b: { name: string; url: string; token?: string }) => call<McpServer>('POST', '', b);
export const discoverMcp = (id: string) => call<McpServer>('POST', `/${id}/discover`, {});
export const allowMcpTools = (id: string, tools: string[]) => call<McpServer>('PUT', `/${id}/tools`, { tools });
export const removeMcp = (id: string) => call<void>('DELETE', `/${id}`);
