import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { getConfig } from '../utils/config.ts';

export interface DiscoveredMcpTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface McpClientSession {
  listTools: () => Promise<DiscoveredMcpTool[]>;
  callTool: (name: string, args: Record<string, unknown>) => Promise<{
    isError: boolean;
    data: unknown;
    rawText: string;
  }>;
  close: () => Promise<void>;
}

/**
 * Connects Genie server-side agent to the remote `/mcp` endpoint using the
 * official MCP Client SDK + Streamable HTTP transport and the caller's Bearer token.
 */
export async function connectMcpClientForToken(
  bearerToken: string,
  overrideUrl?: string,
): Promise<McpClientSession> {
  const { port } = getConfig();
  // Always hit our own local loopback listener inside the same deployment for
  // Genie agent calls so Cloud Run egress/TLS never stalls, unless overridden.
  const endpointUrl = overrideUrl || `http://127.0.0.1:${port}/mcp`;

  const client = new Client({
    name: 'twiggy-genie-agent-client',
    version: '1.0.0',
  });

  const transport = new StreamableHTTPClientTransport(new URL(endpointUrl), {
    requestInit: {
      headers: {
        Authorization: `Bearer ${bearerToken}`,
      },
    },
  });

  await client.connect(transport);

  return {
    async listTools(): Promise<DiscoveredMcpTool[]> {
      const response = await client.listTools();
      return response.tools.map((t) => ({
        name: t.name,
        description: t.description ?? '',
        inputSchema: (t.inputSchema as Record<string, unknown>) ?? {
          type: 'object',
          properties: {},
        },
      }));
    },

    async callTool(name: string, args: Record<string, unknown>) {
      const result = await client.callTool({
        name,
        arguments: args,
      });

      const contentArr = Array.isArray(result.content) ? result.content : [];
      const firstText = contentArr.find(
        (c): c is { type: 'text'; text: string } =>
          typeof c === 'object' && c !== null && 'type' in c && c.type === 'text' && 'text' in c,
      );

      const rawText = firstText?.text ?? '';
      let data: unknown = result.structuredContent ?? null;
      if (!data && rawText) {
        try {
          data = JSON.parse(rawText);
        } catch {
          data = { text: rawText };
        }
      }

      return {
        isError: Boolean(result.isError),
        data,
        rawText,
      };
    },

    async close() {
      await transport.close().catch(() => {});
      await client.close().catch(() => {});
    },
  };
}
