import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import {
  normalizeGeminiIntent,
  parseObjectiveDeterministically,
} from "./fallback-parser";
import {
  GeminiStructuredIntentSchema,
  type InterpretedIntent,
} from "./schema";

const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";

function buildGeminiJsonSchema(): Record<string, unknown> {
  const rawSchema = z.toJSONSchema(GeminiStructuredIntentSchema) as Record<
    string,
    unknown
  >;
  // Gemini responseJsonSchema rejects top-level $schema metadata
  const sanitized = { ...rawSchema };
  delete sanitized.$schema;
  return sanitized;
}

const SYSTEM_INSTRUCTION = `You are the IntentFlow OS structured intent interpreter for the SpectoV SNH'26 project workspace.
Convert the user's natural-language workspace objective into a strict JSON object matching the schema.

Workspace domain rules:
- Projects have keys: WIE (WebIntent Engine Core), SAT (SpectoV Agent Adapter & Tooling), DAV (Deterministic Action Verifier).
- Task priorities: urgent, high, medium, low. When the user says "high-priority" without excluding urgent, include both "urgent" and "high" in taskFilters.priorities and record an advisory ambiguity/clarification with id "priority_scope" so the user can narrow to high-only if desired.
- Task statuses: backlog, todo, in_progress, in_review, completed.
- When the objective asks to find overdue tasks AND assign unassigned ones (e.g. "Find overdue high-priority tasks, assign unassigned ones to available developers without exceeding capacity, and generate a verified report"), set taskFilters.unassignedOnly = false (so all matching overdue tasks are inspected), assignmentPolicy.enabled = true, assignmentPolicy.targetScope = "unassigned", and reportSpec.enabled = true.
- Safety invariants: respectCapacity, requireAvailable, requireAssignable, and requireConfirmationForMutations MUST always be true.
- Do NOT invent task IDs or member names not mentioned in the objective.
- If the objective is too vague to identify any concrete workspace operation, add a blocking ambiguity and a clarification question.`;

export type GeminiClientLike = {
  models: {
    generateContent: (params: {
      model: string;
      contents: string;
      config: Record<string, unknown>;
    }) => Promise<{ text?: string }>;
  };
};

export async function interpretObjectiveWithGemini(
  objective: string,
  options?: {
    apiKey?: string;
    model?: string;
    client?: GeminiClientLike;
  },
): Promise<InterpretedIntent> {
  if (typeof window !== "undefined") {
    throw new Error(
      "Server-only violation: interpretObjectiveWithGemini cannot run in the browser.",
    );
  }

  const trimmed = objective.trim();
  const apiKey = options?.apiKey ?? process.env.GEMINI_API_KEY;
  const model = options?.model ?? process.env.GEMINI_MODEL ?? DEFAULT_GEMINI_MODEL;

  if (!apiKey && !options?.client) {
    return parseObjectiveDeterministically(
      trimmed,
      "GEMINI_API_KEY is not configured in server environment; used deterministic parser.",
    );
  }

  try {
    const ai = options?.client ?? new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model,
      contents: `Objective: ${trimmed}`,
      config: {
        systemInstruction: SYSTEM_INSTRUCTION,
        temperature: 0.1,
        responseMimeType: "application/json",
        responseJsonSchema: buildGeminiJsonSchema(),
      },
    });

    const rawText = response.text?.trim();
    if (!rawText) {
      return parseObjectiveDeterministically(
        trimmed,
        "Gemini returned an empty response; used deterministic fallback.",
      );
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawText);
    } catch {
      return parseObjectiveDeterministically(
        trimmed,
        "Gemini returned non-JSON output; rejected by parser and used deterministic fallback.",
      );
    }

    const validated = GeminiStructuredIntentSchema.safeParse(parsedJson);
    if (!validated.success) {
      const issue = validated.error.issues[0]?.message ?? "Schema validation failed";
      return parseObjectiveDeterministically(
        trimmed,
        `Gemini output failed strict Zod validation (${issue}); used deterministic fallback.`,
      );
    }

    return normalizeGeminiIntent(trimmed, validated.data, model);
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Gemini request failed";
    // Sanitize error message to ensure no key material could ever appear
    const safeMessage = apiKey ? message.replaceAll(apiKey, "[REDACTED]") : message;
    return parseObjectiveDeterministically(
      trimmed,
      `Gemini unavailable (${safeMessage}); used deterministic fallback.`,
    );
  }
}
