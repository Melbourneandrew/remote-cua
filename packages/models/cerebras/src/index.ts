import { desktopMessages, type DesktopModel, type Screen } from "remote-cua";

/** Reasoning setting supported by the direct Cerebras adapter. */
export enum ReasoningEffort {
  Minimal = "minimal",
}
/** Select the model for the direct Cerebras adapter. The default is Inkling 2 Small. */
export enum Model {
  Inkling2Small = "inkling-2-small",
  Qwen = "qwen-3.8-27b",
}
enum Role {
  System = "system",
  Assistant = "assistant",
  Tool = "tool",
  User = "user",
}
enum Tool {
  Function = "function",
  Act = "act",
  Required = "required",
}
function readAct(message: unknown) {
  if (
    !message ||
    typeof message !== "object" ||
    !("role" in message) ||
    message.role !== Role.Assistant ||
    !("tool_calls" in message) ||
    !Array.isArray(message.tool_calls) ||
    message.tool_calls.length !== 1
  )
    throw Error("Expected one Cerebras act call");
  const call = message.tool_calls[0] as
    | {
        id?: unknown;
        type?: unknown;
        function?: { name?: unknown; arguments?: unknown };
      }
    | undefined;
  if (
    !call?.id ||
    typeof call.id !== "string" ||
    call.type !== Tool.Function ||
    call.function?.name !== Tool.Act ||
    typeof call.function.arguments !== "string"
  )
    throw Error("Invalid Cerebras act call");
  return { id: call.id, args: call.function.arguments };
}
function content(text: string, frame?: Screen) {
  return frame
    ? [
        { type: Part.Text, text },
        {
          type: Part.Image,
          image_url: {
            url:
              "data:image/jpeg;base64," +
              Buffer.from(frame.jpeg).toString("base64"),
          },
        },
      ]
    : text;
}
function payload(input: Parameters<DesktopModel>[0], model: Model) {
  const messages: unknown[] = [{ role: Role.System, content: input.system }];
  const user = (text: string, frame?: Screen) =>
    messages.push({ role: Role.User, content: content(text, frame) });
  desktopMessages(
    input,
    user,
    (assistant, receipt, frame) => {
      const { id } = readAct(assistant);
      messages.push(assistant, {
        role: Role.Tool,
        tool_call_id: id,
        content: content(receipt, model === Model.Qwen ? undefined : frame),
      });
      // Shared Qwen only supports images in user messages.
      if (frame && model === Model.Qwen) user("Updated screen", frame);
    },
    // Keep text and tool calls in the stable prefix. Only the final message needs pixels.
    1,
  );
  return {
    messages,
    tools: [
      {
        type: Tool.Function,
        function: {
          name: Tool.Act,
          description: input.toolDescription,
          parameters: input.schema,
          strict: false,
        },
      },
    ],
    tool_choice: Tool.Required,
    parallel_tool_calls: false,
  };
}
enum Part {
  Image = "image_url",
  Text = "text",
}
// Server only. No browser, guest or provider receives relay credentials.
/** Create a server-side Cerebras adapter. Each action request includes the full text and tool history with only the current screenshot. */
export function cerebras({
  apiKey,
  model = Model.Inkling2Small,
  request = fetch,
  reasoningEffort,
  maxCompletionTokens,
}: {
  apiKey: string;
  model?: Model;
  request?: typeof fetch;
  reasoningEffort?: ReasoningEffort;
  maxCompletionTokens?: number;
}): { propose: DesktopModel } {
  if (!apiKey.trim()) throw Error("Missing Cerebras API key");
  const propose: DesktopModel = async (input) => {
    const { signal, command } = input;
    signal.throwIfAborted();
    if (!command.trim()) return null;
    const res = await request("https://api.cerebras.ai/v1/chat/completions", {
      method: "POST",
      signal,
      redirect: "error",
      headers: {
        Authorization: "Bearer " + apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        reasoning_effort: reasoningEffort,
        max_completion_tokens: maxCompletionTokens,
        ...payload(input, model),
      }),
    });
    const meta = {
      model,
      status: res.status,
      requestId: res.headers.get("x-request-id"),
      remainingTokens: res.headers.get("x-ratelimit-remaining-tokens-minute"),
      remainingRequests: res.headers.get(
        "x-ratelimit-remaining-requests-minute",
      ),
    };
    if (!res.ok) {
      if (res.status === 429 && input.onResponse) {
        const body = (await res.json().catch(() => null)) as {
          error?: { message?: unknown };
        } | null;
        const message = body?.error?.message;
        // Only retain the quota label, never a provider's raw error body.
        const rateLimit =
          typeof message === "string"
            ? message.match(
                /uncached[ _-]tokens?|total[ _-]tokens?|requests? per minute|UTPM|TPM|RPM|capacity/i,
              )?.[0]
            : undefined;
        input.onResponse({ ...meta, ...(rateLimit ? { rateLimit } : {}) });
      } else {
        input.onResponse?.(meta);
        await res.body?.cancel();
      }
      throw Error("Cerebras HTTP " + res.status);
    }
    const data: unknown = await res.json();
    signal.throwIfAborted();
    const usage = (
      data as {
        usage?: {
          prompt_tokens?: number;
          completion_tokens?: number;
          prompt_tokens_details?: { cached_tokens?: number };
        };
      } | null
    )?.usage;
    input.onResponse?.({
      ...meta,
      inputTokens: usage?.prompt_tokens,
      outputTokens: usage?.completion_tokens,
      cachedTokens: usage?.prompt_tokens_details?.cached_tokens,
    });
    const choice: unknown =
      data &&
      typeof data === "object" &&
      "choices" in data &&
      Array.isArray(data.choices)
        ? data.choices[0]
        : undefined;
    const message =
      choice && typeof choice === "object" && "message" in choice
        ? choice.message
        : undefined;
    const action: unknown = JSON.parse(readAct(message).args);
    input.onAssistant?.(message);
    return action;
  };
  return { propose };
}
