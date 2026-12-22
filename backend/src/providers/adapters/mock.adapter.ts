import type {
  GenerateSummaryInput,
  GenerateSummaryResult,
  SummaryProviderAdapter,
} from "../adapter.interface";
import type { SummaryTask } from "@meeting-summary/shared";

function extractTranscript(userPrompt: string): string {
  const match = /^<transcript>\r?\n([\s\S]*)\r?\n<\/transcript>$/.exec(userPrompt);
  return match ? match[1] : userPrompt;
}

function isRussian(text: string): boolean {
  return /[\u0400-\u04FF]/.test(text);
}

function requestsRussianOutput(systemPrompt: string): boolean {
  return /in Russian \(language code: ru\)/i.test(systemPrompt);
}

interface MockPayload {
  detectedLanguage: string;
  summary: string;
  tasks: SummaryTask[];
}

/**
 * Deterministic, offline mock adapter used when AI_MOCK_MODE=true. Derives its
 * output only from the prompt text; never performs network I/O. It is not a
 * selectable provider in the UI.
 */
export class MockProviderAdapter implements SummaryProviderAdapter {
  async generateSummary(input: GenerateSummaryInput): Promise<GenerateSummaryResult> {
    const transcript = extractTranscript(input.userPrompt);
    const lower = transcript.toLowerCase();
    const transcriptIsRussian = isRussian(transcript);
    const detectedLanguage = transcriptIsRussian ? "ru" : "en";
    const russianOutput = requestsRussianOutput(input.systemPrompt) || (!requestsRussianOutput(input.systemPrompt) && transcriptIsRussian && !/in English \(language code: en\)/i.test(input.systemPrompt));

    const isBaseExample =
      lower.includes("release the first version") &&
      lower.includes("mockup") &&
      lower.includes("form");

    let payload: MockPayload;
    if (isBaseExample) {
      if (russianOutput) {
        payload = {
          detectedLanguage,
          summary: "Команда договорилась выпустить первую версию в пятницу.",
          tasks: [
            { title: "Подготовить макет", owner: "Anya", deadline: null },
            { title: "Проверить форму", owner: "Boris", deadline: null },
          ],
        };
      } else {
        payload = {
          detectedLanguage,
          summary: "The team agreed to release the first version on Friday.",
          tasks: [
            { title: "Prepare the mockup", owner: "Anya", deadline: null },
            { title: "Check the form", owner: "Boris", deadline: null },
          ],
        };
      }
    } else if (russianOutput) {
      payload = {
        detectedLanguage: transcriptIsRussian ? "ru" : detectedLanguage,
        summary: "Команда обсудила встречу и согласовала дальнейшие шаги.",
        tasks: [],
      };
    } else {
      payload = {
        detectedLanguage,
        summary: "The team discussed the meeting and agreed on next steps.",
        tasks: [],
      };
    }

    const text = JSON.stringify(payload);
    return {
      text,
      usage: {
        inputTokens: Math.ceil((input.systemPrompt.length + input.userPrompt.length) / 4),
        outputTokens: Math.ceil(text.length / 4),
      },
    };
  }
}
