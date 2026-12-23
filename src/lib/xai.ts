export type XaiTool = {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
};

export type XaiMessage =
  | { role: "system" | "assistant"; content: string | null; tool_calls?: XaiToolCall[] }
  | { role: "user"; content: string | XaiUserPart[] }
  | { role: "tool"; tool_call_id: string; content: string };

export type XaiUserPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } };

export type XaiToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};

export type XaiResult = {
  content: string | null;
  toolCalls: XaiToolCall[];
};

const DEFAULT_MODEL = "grok-4.7";
const DEFAULT_BASE = "https://api.x.ai/v1";

export function xaiModel(): string {
  return process.env.XAI_MODEL?.trim() || DEFAULT_MODEL;
}

export function xaiBaseUrl(): string {
  return process.env.XAI_BASE_URL?.trim() || DEFAULT_BASE;
}

export async function xaiChat(input: {
  messages: XaiMessage[];
  tools: XaiTool[];
  fetchImpl?: typeof fetch;
}): Promise<XaiResult> {
  const key = process.env.XAI_API_KEY?.trim() ?? "";
  if (!key) throw new Error("XAI_API_KEY is not set");
  const fetchImpl = input.fetchImpl ?? fetch;
  const response = await fetchImpl(`${xaiBaseUrl()}/chat/completions`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({
      model: xaiModel(),
      messages: input.messages,
      tools: input.tools,
      tool_choice: "auto",
    }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) {
    throw new Error(`xAI returned ${response.status}`);
  }
  const body = (await response.json()) as {
    choices?: { message?: { content?: string | null; tool_calls?: XaiToolCall[] } }[];
  };
  const message = body.choices?.[0]?.message;
  return {
    content: message?.content ?? null,
    toolCalls: message?.tool_calls ?? [],
  };
}
