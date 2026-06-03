import OpenAI from "openai";

let openaiInstance: OpenAI | null = null;

// Lazy initialization solver to ensure we prevent dev server startup crashes if no keys are yet supplied
export function getOpenAIClient(): OpenAI {
  if (!openaiInstance) {
    const key = process.env.OPENROUTER_API_KEY || process.env.OPENAI_API_KEY;
    const baseURL = process.env.OPENROUTER_API_KEY ? "https://openrouter.ai/api/v1" : undefined;

    if (!key) {
      throw new Error("Neither OPENROUTER_API_KEY nor OPENAI_API_KEY environment variable is configured.");
    }

    openaiInstance = new OpenAI({
      apiKey: key,
      baseURL: baseURL,
      timeout: Number(process.env.OPENAI_TIMEOUT) || 30000,
    });
  }
  return openaiInstance;
}

// Select appropriate enterprise generation models
export function getGenerationModel(): string {
  // Prefer environment setting or typical lightweight and fast GPT models
  if (process.env.OPENAI_MODEL) {
    return process.env.OPENAI_MODEL;
  }
  // If we are connecting with OpenRouter, we can request a highly efficient standard model
  if (process.env.OPENROUTER_API_KEY) {
    return "google/gemini-2.5-flash"; // A fast and cheap standard openrouter model
  }
  return "gpt-4o-mini";
}

// Estimate generation costs in USD
export function estimateCosts(promptTokens: number, completionTokens: number): number {
  // Approximate pricing for gpt-4o-mini or gemini-2.5-flash
  // Input: $0.15 / 1M tokens ($0.00000015 per token)
  // Output: $0.60 / 1M tokens ($0.00000060 per token)
  const inputRate = 0.00000015;
  const outputRate = 0.00000060;
  return (promptTokens * inputRate) + (completionTokens * outputRate);
}

interface PersonalizationContext {
  firstName: string;
  lastName?: string;
  fullName: string;
  company?: string | null;
  industry?: string | null;
  jobTitle?: string | null;
  location?: string | null;
  source?: string;
  status?: string;
  tags?: string[];
  notes?: string;
  pastActivities?: string[];
  campaignContext?: string;
  assignedSalesRep?: string;
}

export interface GenerationParams {
  type: "connection" | "followup" | "pitch" | "email" | "linkedin";
  templatePrompt?: string;
  tone: string;
  length: string;
  objective?: string | null;
  context: PersonalizationContext;
}

export interface GenerationResult {
  text: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  cost: number;
}

// Helper to sanitize inputs to avoid prompt injection attacks
export function sanitizeInput(text: string): string {
  if (!text) return "";
  // Strip potentially abusive characters or formatting instructions
  return text
    .replace(/[\{\}\[\]\<\>]/g, "") // strip braces and brackets
    .slice(0, 1500); // limit lengths to prevent prompt injection overflow
}

export async function generatePersonalizedContent(
  userId: string,
  params: GenerationParams
): Promise<GenerationResult> {
  const client = getOpenAIClient();
  const model = getGenerationModel();

  const { type, tone, length, objective, context } = params;

  // Build a highly rich and contextual prompt automatically
  const sanitizedName = sanitizeInput(context.fullName);
  const sanitizedCompany = sanitizeInput(context.company || "Unknown Company");
  const sanitizedRep = sanitizeInput(context.assignedSalesRep || "their Account Executive");

  let activityContext = "";
  if (context.pastActivities && context.pastActivities.length > 0) {
    activityContext = context.pastActivities.map(act => `- ${act}`).join("\n");
  }

  let tagContext = "";
  if (context.tags && context.tags.length > 0) {
    tagContext = context.tags.join(", ");
  }

  const systemInstructions = `
You are an expert sales representative assistant. Your goal is to write a highly compelling, authentic, human-like ${type} campaign output.
Avoid cliché marketing babble, flowery AI adjectives (like "unlock," "revolutionize," "delve," "game-changer"), and redundant pleasantries.
The copy must feel crafted by an experienced direct-response copywriter.

Tone constraints:
- Adapt your voice strictly to standard [${tone}] tone.

Length constraints:
- The output length must be strictly [${length}].
  * "Short": Under 30 words. Extremely concise, maximum punchiness. Perfect for LinkedIn connection limits.
  * "Medium": 50-100 words. Well balanced and clear value statement.
  * "Long": 150-250 words. Rich contextual story, problem exploration, and explicit calls to action.

Goal/Objective targeted:
- Purpose: [${objective || "Start conversation and establish rapport"}]

Lead Context dossier profile:
- Lead Subject: ${sanitizedName} (Title: ${context.jobTitle || "Professional"}, Company: ${sanitizedCompany})
- Location: ${context.location || "N/A"}
- Industry: ${context.industry || "General Commercial"}
- Active tags categorizations: ${tagContext || "N/A"}
- System Notes context: ${sanitizeInput(context.notes || "No context notes provided.")}
- Recent past interactions logs:
${activityContext || "No recorded timeline history yet."}
- Sales Rep assigned to lead: ${sanitizedRep}
- Campaign Context: ${sanitizeInput(context.campaignContext || "No campaign set")}
`;

  const promptText = `
${params.templatePrompt || "Direct business outreach."}

Task instruction: Write the final ${type} copy. Do not include any meta-commentary, placeholders like "[Insert Name]", or prefix labels. Output only the message body ready for distribution.
`;

  try {
    const response = await client.chat.completions.create({
      model: model,
      messages: [
        { role: "system", content: systemInstructions },
        { role: "user", content: promptText }
      ],
      temperature: 0.7,
      max_tokens: Number(process.env.OPENAI_MAX_TOKENS) || 600,
    });

    const choice = response.choices[0];
    const generatedText = choice.message?.content?.trim() || "";

    const promptTokens = response.usage?.prompt_tokens || 0;
    const completionTokens = response.usage?.completion_tokens || 0;
    const totalTokens = response.usage?.total_tokens || 0;
    const cost = estimateCosts(promptTokens, completionTokens);

    return {
      text: generatedText,
      model,
      promptTokens,
      completionTokens,
      totalTokens,
      cost,
    };
  } catch (error: any) {
    console.error("OpenAI generation failure details:", error);
    throw new Error(`AI PERSONALIZATION FAILURE: ${error.message || "Failed to finalize completion context."}`);
  }
}
