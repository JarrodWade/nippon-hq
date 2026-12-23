import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

export type Captured = { url: string; headers: IncomingMessage["headers"]; body: string };

export async function listen(
  handler: (req: IncomingMessage, res: ServerResponse, body: string) => void,
): Promise<{ server: Server; url: string; requests: Captured[] }> {
  const requests: Captured[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk) => chunks.push(chunk as Buffer));
    req.on("end", () => {
      const body = Buffer.concat(chunks).toString("utf8");
      requests.push({ url: req.url ?? "", headers: req.headers, body });
      handler(req, res, body);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no port");
  return { server, url: `http://127.0.0.1:${address.port}`, requests };
}

export function closeServer(server: Server): Promise<void> {
  return new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
}

export function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

export function completed(output: unknown[], citations: string[] = []) {
  return { status: "completed", output, citations };
}

export function messageOutput(text: string, citations: { url: string; title?: string }[] = []) {
  return {
    type: "message",
    role: "assistant",
    content: [
      {
        type: "output_text",
        text,
        annotations: citations.map((citation, i) => ({
          type: "url_citation",
          url: citation.url,
          title: citation.title ?? String(i + 1),
          start_index: 0,
          end_index: 0,
        })),
      },
    ],
  };
}

export function functionCall(callId: string, name: string, args: unknown) {
  return { type: "function_call", call_id: callId, name, arguments: JSON.stringify(args) };
}

export function reasoningItem(encrypted = "enc-keep-me") {
  return { type: "reasoning", id: "rs_1", summary: [], encrypted_content: encrypted };
}

export function webSearchCall() {
  return { type: "web_search_call", id: "ws_1", status: "completed" };
}
