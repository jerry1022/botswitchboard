// Static destinations only. The task never controls transport, model or credentials.
export const providers = {
  openai: ['OpenAI', 'https://api.openai.com/v1'],
  anthropic: ['Anthropic Claude', 'https://api.anthropic.com/v1'],
  google: ['Google Gemini', 'https://generativelanguage.googleapis.com/v1beta/openai'],
  deepseek: ['DeepSeek', 'https://api.deepseek.com/v1'],
  xai: ['xAI Grok', 'https://api.x.ai/v1'],
  mistral: ['Mistral', 'https://api.mistral.ai/v1'],
  qwen: ['Qwen International', 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1'],
  kimi: ['Kimi International', 'https://api.moonshot.ai/v1'],
  glm: ['Z.ai GLM', 'https://api.z.ai/api/paas/v4'],
  minimax: ['MiniMax', 'https://api.minimax.io/v1'],
  sonar: ['Perplexity Sonar', 'https://api.perplexity.ai'],
  groq: ['Groq', 'https://api.groq.com/openai/v1'],
  openrouter: ['OpenRouter', 'https://openrouter.ai/api/v1'],
  together: ['Together AI', 'https://api.together.xyz/v1'],
  ollama: ['Ollama', 'http://127.0.0.1:11434/v1'],
  lmstudio: ['LM Studio', 'http://127.0.0.1:1234/v1'],
} as const;
export type Provider = keyof typeof providers;
export const providerIds = Object.keys(providers) as Provider[];
export const isLocal = (key: Provider) => providers[key][1].startsWith('http:');
export const keyName = (key: Provider) => key.toUpperCase() + '_API_KEY';
