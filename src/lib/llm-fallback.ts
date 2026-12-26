export type OpenAIMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content?: string | null;
  tool_calls?: Array<{
    id: string;
    type: "function";
    function: { name: string; arguments: string };
  }>;
  tool_call_id?: string;
  name?: string;
};

export type OpenAITool = {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
};

type ProviderConfig = {
  name: string;
  url: string;
  apiKey: string | undefined;
  model: string;
  extraHeaders?: Record<string, string>;
};

export async function callWithFallback(
  messages: OpenAIMessage[],
  tools?: OpenAITool[]
) {
  // Ordered list of fallback providers — add more anytime!
  const providers: ProviderConfig[] = [
    {
      name: "groq-gpt-oss-120b",
      url: "https://api.groq.com/openai/v1/chat/completions",
      apiKey: process.env.GROQ_API_KEY,
      model: "openai/gpt-oss-120b",
    },
    {
      name: "groq-gpt-oss-20b",
      url: "https://api.groq.com/openai/v1/chat/completions",
      apiKey: process.env.GROQ_API_KEY,
      model: "openai/gpt-oss-20b",
    },
    {
      name: "nvidia-nim-bolt",
      url: "https://integrate.api.nvidia.com/v1/chat/completions",
      apiKey: process.env.NVIDIA_API_KEY,
      model: "nvidia/nemotron-3.5-bolt-e4b",
    },
    {
      name: "nvidia-nim-lightning",
      url: "https://integrate.api.nvidia.com/v1/chat/completions",
      apiKey: process.env.NVIDIA_API_KEY,
      model: "nvidia/nemotron-3.5-lightning-30b-a3b",
    },
    {
      name: "openrouter-free",
      url: "https://openrouter.ai/api/v1/chat/completions",
      apiKey: process.env.OPENROUTER_API_KEY,
      model: "meta-llama/llama-3.3-70b-instruct:free",
      extraHeaders: {
        "HTTP-Referer": "https://twiggy-genie-x8ai.onrender.com",
        "X-Title": "Twiggy Genie",
      },
    },
  ];

  const errors: string[] = [];

  for (const p of providers) {
    if (!p.apiKey) continue; // skip providers without a key configured

    try {
      const res = await fetch(p.url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${p.apiKey}`,
          ...(p.extraHeaders || {}),
        },
        body: JSON.stringify({
          model: p.model,
          messages,
          ...(tools?.length ? { tools, tool_choice: "auto" } : {}),
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        errors.push(`${p.name} (${res.status}): ${data?.error?.message || "failed"}`);
        // Continue to next provider on 429, 5xx, or model errors
        continue;
      }

      return { provider: p.name, data };
    } catch (err) {
      errors.push(`${p.name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  throw new Error(`All fallback LLM providers failed: ${errors.join(" | ")}`);
}