/** Open models of OpenAI that Groq runs for Dapty. Each has a free limit of its own. */
export type GroqModel = 'openai/gpt-oss-120b' | 'openai/gpt-oss-20b';
export const GROQ_MODELS: { id: GroqModel; name: string; ko: string; en: string }[] = [
  { id: 'openai/gpt-oss-120b', name: 'GPT-OSS 120B', ko: '더 똑똑해요', en: 'Smarter' },
  { id: 'openai/gpt-oss-20b', name: 'GPT-OSS 20B', ko: '작고 빨라요', en: 'Small and fast' },
];
