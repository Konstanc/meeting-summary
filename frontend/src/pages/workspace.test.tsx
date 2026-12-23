import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_UPLOAD_BYTES } from "../lib/readTranscriptFile";
import {
  createMe,
  createSummaryResponse,
  deferred,
  errorResult,
  renderApp,
  resetI18n,
  withProvider,
  type MockRouteResult,
} from "../test/helpers";

async function workspaceReady(): Promise<void> {
  await screen.findByLabelText("Meeting transcript");
}

describe("workspace input and upload", () => {
  beforeEach(async () => {
    await resetI18n("en");
    vi.restoreAllMocks();
  });

  it("shows a required message for empty/whitespace input and sends nothing", async () => {
    const user = userEvent.setup();
    const { controller } = renderApp({ me: createMe(), handler: () => null });
    await workspaceReady();

    await user.click(screen.getByRole("button", { name: "Summarize" }));
    expect(
      await screen.findByText("A meeting transcript is required. Please enter some text."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Meeting transcript")).toHaveAttribute("aria-invalid", "true");
    expect(controller.requests.filter((r) => r.url === "/api/summaries")).toHaveLength(0);

    fireEvent.change(screen.getByLabelText("Meeting transcript"), { target: { value: "   \n\t " } });
    await user.click(screen.getByRole("button", { name: "Summarize" }));
    expect(
      screen.getByText("A meeting transcript is required. Please enter some text."),
    ).toBeInTheDocument();
    expect(controller.requests.filter((r) => r.url === "/api/summaries")).toHaveLength(0);
  });

  it("updates the raw character counter, shows near-limit cue, and blocks over-limit submit", async () => {
    const user = userEvent.setup();
    const { controller } = renderApp({ me: createMe(), handler: () => null });
    await workspaceReady();
    const textarea = screen.getByLabelText("Meeting transcript");

    fireEvent.change(textarea, { target: { value: "a".repeat(1234) } });
    expect(screen.getByText("1,234 / 20,000 characters")).toBeInTheDocument();

    fireEvent.change(textarea, { target: { value: "a".repeat(18000) } });
    expect(screen.getByText("18,000 / 20,000 characters")).toBeInTheDocument();
    expect(screen.getByText("Near the character limit")).toBeInTheDocument();

    fireEvent.change(textarea, { target: { value: "a".repeat(20001) } });
    expect(screen.getByText("20,001 / 20,000 characters (1 over)")).toBeInTheDocument();
    expect(
      screen.getByText("Too long by 1 characters. The maximum is 20,000 characters."),
    ).toBeInTheDocument();
    expect(textarea).toHaveAttribute("aria-invalid", "true");
    expect(textarea.getAttribute("aria-describedby")).toContain("transcript-over-limit");
    expect(screen.getByRole("button", { name: "Summarize" })).toBeDisabled();
    expect(controller.requests.filter((r) => r.url === "/api/summaries")).toHaveLength(0);
  });

  it("uploads .txt/.MD files, strips BOM, replaces text and resets the input", async () => {
    const user = userEvent.setup({ applyAccept: false });
    renderApp({ me: createMe(), handler: () => null });
    await workspaceReady();
    const textarea = screen.getByLabelText("Meeting transcript");
    const input = screen.getByLabelText("Upload .txt or .md file") as HTMLInputElement;

    fireEvent.change(textarea, { target: { value: "existing text" } });
    await user.upload(input, new File(["hello world"], "notes.txt", { type: "text/plain" }));

    await waitFor(() => expect(textarea).toHaveValue("hello world"));
    expect(await screen.findByText("11 / 20,000 characters")).toBeInTheDocument();
    expect(input.value).toBe("");

    await user.upload(input, new File(["# Agenda"], "NOTES.MD", { type: "text/plain" }));
    await waitFor(() => expect(textarea).toHaveValue("# Agenda"));

    const bomBytes = new Uint8Array([0xef, 0xbb, 0xbf, 0x42, 0x6f, 0x6d]);
    await user.upload(input, new File([bomBytes], "bom.txt", { type: "text/plain" }));
    await waitFor(() => expect(textarea).toHaveValue("Bom"));

    // Selecting the same file again re-triggers change because the input value was reset.
    fireEvent.change(textarea, { target: { value: "changed" } });
    await user.upload(input, new File([bomBytes], "bom.txt", { type: "text/plain" }));
    await waitFor(() => expect(textarea).toHaveValue("Bom"));
  });

  it("shows localized upload errors and preserves existing text", async () => {
    const user = userEvent.setup({ applyAccept: false });
    renderApp({ me: createMe(), handler: () => null });
    await workspaceReady();
    const textarea = screen.getByLabelText("Meeting transcript");
    const input = screen.getByLabelText("Upload .txt or .md file") as HTMLInputElement;
    fireEvent.change(textarea, { target: { value: "Keep me" } });

    await user.upload(input, new File(["x"], "notes.pdf", { type: "text/plain" }));
    expect(await screen.findByText("Only .txt and .md files are supported.")).toBeInTheDocument();
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input.getAttribute("aria-describedby")).toContain("transcript-upload-error");
    expect(
      screen.getByRole("button", { name: "Upload .txt or .md file" }).getAttribute("aria-describedby"),
    ).toContain("transcript-upload-error");
    expect(textarea).toHaveValue("Keep me");

    const oversized = new Uint8Array(MAX_UPLOAD_BYTES + 1);
    oversized.fill(0x61);
    await user.upload(input, new File([oversized], "big.txt", { type: "text/plain" }));
    expect(
      await screen.findByText("The file is too large. The maximum size is 256 KB."),
    ).toBeInTheDocument();
    expect(textarea).toHaveValue("Keep me");

    await user.upload(
      input,
      new File([new Uint8Array([0x61, 0x00, 0x62])], "binary.txt", { type: "text/plain" }),
    );
    expect(
      await screen.findByText("The file appears to be binary and cannot be read as text."),
    ).toBeInTheDocument();
    expect(textarea).toHaveValue("Keep me");

    await user.upload(
      input,
      new File([new Uint8Array([0xff, 0xfe, 0xfd])], "bad.txt", { type: "text/plain" }),
    );
    expect(await screen.findByText("The file is not valid UTF-8 text.")).toBeInTheDocument();
    expect(textarea).toHaveValue("Keep me");

    await user.upload(input, new File(["a".repeat(20001)], "long.txt", { type: "text/plain" }));
    expect(
      await screen.findByText("The file text is too long. The maximum is 20,000 characters."),
    ).toBeInTheDocument();
    expect(textarea).toHaveValue("Keep me");
    expect(screen.getByText("7 / 20,000 characters")).toBeInTheDocument();

    await user.upload(input, new File(["Fresh text"], "fresh.txt", { type: "text/plain" }));
    await waitFor(() => expect(textarea).toHaveValue("Fresh text"));
    expect(
      screen.queryByText("The file text is too long. The maximum is 20,000 characters."),
    ).not.toBeInTheDocument();
    expect(input).not.toHaveAttribute("aria-invalid");
    expect(input).not.toHaveAttribute("aria-describedby");
  });
});

describe("workspace options, loading and results", () => {
  beforeEach(async () => {
    await resetI18n("en");
    vi.restoreAllMocks();
  });

  it("offers exactly Auto/English/Russian, defaults to auto and sends the override without auto-submit", async () => {
    const user = userEvent.setup();
    const { controller } = renderApp({
      me: createMe(),
      handler: (request) =>
        request.url === "/api/summaries"
          ? {
              status: 200,
              body: createSummaryResponse({
                meta: { outputLanguage: "ru", requestsRemaining: 18 },
              }),
            }
          : null,
    });
    await workspaceReady();

    const select = screen.getByLabelText("Output language") as HTMLSelectElement;
    expect(Array.from(select.options).map((option) => option.value)).toEqual(["auto", "en", "ru"]);
    expect(Array.from(select.options).map((option) => option.textContent)).toEqual([
      "Auto",
      "English (en)",
      "Russian (ru)",
    ]);
    expect(select).toHaveValue("auto");
    expect(screen.queryByText(/Override active/)).not.toBeInTheDocument();

    await user.selectOptions(select, "ru");
    expect(screen.getByText(/Override active/)).toHaveTextContent("Russian (ru)");
    expect(controller.requests.filter((r) => r.url === "/api/summaries")).toHaveLength(0);

    const textarea = screen.getByLabelText("Meeting transcript");
    fireEvent.change(textarea, { target: { value: "  Привет команда  " } });
    await user.click(screen.getByRole("button", { name: "Summarize" }));

    await screen.findByTestId("result-panel");
    const summaryRequest = controller.requests.find((r) => r.url === "/api/summaries");
    expect(summaryRequest?.body).toEqual({
      text: "Привет команда",
      outputLanguage: "ru",
    });
    expect(screen.queryByLabelText("Provider")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Model")).not.toBeInTheDocument();
    expect(screen.getByTestId("quota-display")).toHaveTextContent("Requests left: 18 of 20");

    // Changing the output language after a result does not auto-submit and emphasizes the mismatch.
    await user.selectOptions(select, "en");
    expect(controller.requests.filter((r) => r.url === "/api/summaries")).toHaveLength(1);
    expect(await screen.findByText(/differs from the displayed result/)).toBeInTheDocument();
    expect(textarea).toHaveValue("  Привет команда  ");
    expect(screen.getByTestId("result-panel")).toBeInTheDocument();
  });

  it("shows loading state, prevents double submit, uses the submitted snapshot while allowing edits", async () => {
    const user = userEvent.setup();
    const summarizeDeferred = deferred<MockRouteResult>();
    const { controller } = renderApp({
      me: createMe(),
      handler: (request) =>
        request.url === "/api/summaries" ? summarizeDeferred.promise : null,
    });
    await workspaceReady();
    const textarea = screen.getByLabelText("Meeting transcript");
    fireEvent.change(textarea, { target: { value: "  Original notes  " } });

    const form = textarea.closest("form") as HTMLFormElement;
    fireEvent.submit(form);
    fireEvent.submit(form);

    const status = await screen.findByRole("status");
    expect(status).toHaveTextContent("Summarizing…");
    expect(status).toHaveClass("sr-only");
    expect(screen.getAllByTestId("spinner")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Summarize" })).toBeDisabled();
    expect(controller.requests.filter((r) => r.url === "/api/summaries")).toHaveLength(1);
    expect(controller.requests.find((r) => r.url === "/api/summaries")?.body).toMatchObject({
      text: "Original notes",
    });

    fireEvent.change(textarea, { target: { value: "Edited while loading" } });
    expect(textarea).toHaveValue("Edited while loading");

    await act(async () => {
      summarizeDeferred.resolve({
        status: 200,
        body: createSummaryResponse({ meta: { requestsRemaining: 18 } }),
      });
    });

    await screen.findByTestId("result-panel");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Summarize" })).toBeEnabled();
    expect(textarea).toHaveValue("Edited while loading");
    expect(screen.getByTestId("quota-display")).toHaveTextContent("Requests left: 18 of 20");
    expect(controller.requests.filter((r) => r.url === "/api/summaries")).toHaveLength(1);
  });

  it("renders summary, conditional owner/deadline, detected language and empty tasks without a cached badge", async () => {
    const user = userEvent.setup();
    let response = createSummaryResponse({
      summary: "Line one\nLine two",
      tasks: [
        { title: "Task A", owner: "Anya", deadline: "Friday" },
        { title: "Task B", owner: null, deadline: null },
        { title: "Task C", owner: "Boris", deadline: null },
        { title: "Task D", owner: null, deadline: "Monday" },
      ],
      meta: { detectedLanguage: "ru", cached: true },
    });
    renderApp({
      me: createMe(),
      handler: (request) =>
        request.url === "/api/summaries" ? { status: 200, body: response } : null,
    });
    await workspaceReady();
    const textarea = screen.getByLabelText("Meeting transcript");
    fireEvent.change(textarea, { target: { value: "Raw notes  " } });
    await user.click(screen.getByRole("button", { name: "Summarize" }));

    const panel = await screen.findByTestId("result-panel");
    expect(within(panel).getByRole("heading", { name: "Краткое содержание встречи" })).toBeInTheDocument();
    expect(within(panel).getByRole("heading", { name: "Задачи" })).toBeInTheDocument();
    expect(within(panel).queryByRole("heading", { name: "Meeting Summary" })).not.toBeInTheDocument();
    expect(within(panel).queryByRole("heading", { name: "Tasks" })).not.toBeInTheDocument();
    const summaryText = within(panel).getByText(/Line one/);
    expect(summaryText.textContent).toBe("Line one\nLine two");
    expect(summaryText).toHaveClass("whitespace-pre-wrap");
    expect(summaryText).toHaveClass("break-words");
    expect(within(panel).queryByText("From cache")).not.toBeInTheDocument();
    expect(within(panel).queryByText("Из кэша")).not.toBeInTheDocument();
    expect(within(panel).getByText(/Detected language: Russian/)).toBeInTheDocument();
    expect(within(panel).getByText("Anya — Task A")).toBeInTheDocument();
    expect(within(panel).getByText("Срок: Friday")).toBeInTheDocument();
    expect(within(panel).getByText("Task B")).toBeInTheDocument();
    expect(within(panel).getByText("Boris — Task C")).toBeInTheDocument();
    expect(within(panel).getByText("Task D")).toBeInTheDocument();
    expect(within(panel).getByText("Срок: Monday")).toBeInTheDocument();
    expect(within(panel).queryByText(/Unknown/)).not.toBeInTheDocument();
    expect(within(panel).queryByText(/^Deadline:/)).not.toBeInTheDocument();
    expect(within(panel).getAllByText(/^Срок:/)).toHaveLength(2);
    await user.click(within(panel).getByRole("button", { name: "Copy summary" }));
    await waitFor(async () =>
      expect(await navigator.clipboard.readText()).toBe(
        "Краткое содержание встречи\nLine one\nLine two\n\nЗадачи\n- Anya — Task A\n  Срок: Friday\n- Task B\n- Boris — Task C\n- Task D\n  Срок: Monday",
      ),
    );
    expect(textarea).toHaveValue("Raw notes  ");

    response = createSummaryResponse({
      summary: "Short summary",
      tasks: [],
      meta: { detectedLanguage: "und" },
    });
    await user.click(screen.getByRole("button", { name: "Summarize" }));
    await waitFor(() =>
      expect(screen.getByTestId("result-panel")).toHaveTextContent(
        "No tasks were identified in this meeting.",
      ),
    );
    expect(screen.getByTestId("result-panel")).toHaveTextContent("Detected language: Unknown");
  });

  it("copies the whole result from the always-visible button in the result panel", async () => {
    const user = userEvent.setup();
    renderApp({
      me: createMe(),
      handler: (request) =>
        request.url === "/api/summaries"
          ? {
              status: 200,
              body: createSummaryResponse({
                summary: "Line one\nLine two",
                tasks: [
                  { title: "Task A", owner: "Anya", deadline: "Friday" },
                  { title: "Task B", owner: null, deadline: null },
                ],
              }),
            }
          : null,
    });
    await workspaceReady();
    fireEvent.change(screen.getByLabelText("Meeting transcript"), { target: { value: "Notes" } });
    await user.click(screen.getByRole("button", { name: "Summarize" }));

    const panel = await screen.findByTestId("result-panel");
    const copyButton = within(panel).getByRole("button", { name: "Copy summary" });
    expect(panel).not.toHaveClass("group");
    expect(copyButton).not.toHaveClass("opacity-0");
    expect(copyButton).not.toHaveClass("hidden");
    expect(copyButton).not.toHaveClass("invisible");
    expect(copyButton).not.toHaveClass("group-hover:opacity-100");
    expect(copyButton.querySelector("svg")).toBeInTheDocument();

    await user.click(copyButton);
    await waitFor(async () =>
      expect(await navigator.clipboard.readText()).toBe(
        "Meeting Summary\nLine one\nLine two\n\nTasks\n- Anya — Task A\n  Deadline: Friday\n- Task B",
      ),
    );
    expect(await within(panel).findByRole("status")).toHaveTextContent(
      "Summary copied to clipboard.",
    );
  });

  it("shows localized feedback when copying the result fails", async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValueOnce(new Error("denied"));
    renderApp({
      me: createMe(),
      handler: (request) =>
        request.url === "/api/summaries" ? { status: 200, body: createSummaryResponse() } : null,
    });
    await workspaceReady();
    fireEvent.change(screen.getByLabelText("Meeting transcript"), { target: { value: "Notes" } });
    await user.click(screen.getByRole("button", { name: "Summarize" }));

    const panel = await screen.findByTestId("result-panel");
    await user.click(within(panel).getByRole("button", { name: "Copy summary" }));
    expect(await within(panel).findByRole("status")).toHaveTextContent(
      "Could not copy summary.",
    );
  });

  it("uses the summary language for result headings even when the UI language differs", async () => {
    const user = userEvent.setup();
    await resetI18n("ru");
    renderApp({
      me: createMe({ uiLanguage: "ru" }),
      handler: (request) =>
        request.url === "/api/summaries"
          ? {
              status: 200,
              body: createSummaryResponse({
                summary: "English summary",
                tasks: [],
                meta: { outputLanguage: "auto", detectedLanguage: "en" },
              }),
            }
          : null,
    });
    await screen.findByLabelText("Текст встречи");
    fireEvent.change(screen.getByLabelText("Текст встречи"), { target: { value: "Notes" } });
    await user.click(screen.getByRole("button", { name: "Создать конспект" }));

    const panel = await screen.findByTestId("result-panel");
    expect(within(panel).getByRole("heading", { name: "Meeting Summary" })).toBeInTheDocument();
    expect(within(panel).getByRole("heading", { name: "Tasks" })).toBeInTheDocument();
    expect(
      within(panel).queryByRole("heading", { name: "Краткое содержание встречи" }),
    ).not.toBeInTheDocument();
    expect(within(panel).queryByRole("heading", { name: "Задачи" })).not.toBeInTheDocument();
    expect(
      within(panel).getByText("No tasks were identified in this meeting."),
    ).toBeInTheDocument();
    expect(
      within(panel).queryByText("Задачи на встрече не обсуждались."),
    ).not.toBeInTheDocument();
  });

  it("uses the explicit output language over the detected language for headings and task labels", async () => {
    const user = userEvent.setup();
    await resetI18n("ru");
    renderApp({
      me: createMe({ uiLanguage: "ru" }),
      handler: (request) =>
        request.url === "/api/summaries"
          ? {
              status: 200,
              body: createSummaryResponse({
                summary: "English summary",
                tasks: [{ title: "Task A", owner: "Anya", deadline: "Friday" }],
                meta: { outputLanguage: "en", detectedLanguage: "ru" },
              }),
            }
          : null,
    });
    await screen.findByLabelText("Текст встречи");
    fireEvent.change(screen.getByLabelText("Текст встречи"), { target: { value: "Notes" } });
    await user.selectOptions(screen.getByLabelText("Язык результата"), "en");
    await user.click(screen.getByRole("button", { name: "Создать конспект" }));

    const panel = await screen.findByTestId("result-panel");
    expect(within(panel).getByRole("heading", { name: "Meeting Summary" })).toBeInTheDocument();
    expect(within(panel).getByRole("heading", { name: "Tasks" })).toBeInTheDocument();
    expect(
      within(panel).queryByRole("heading", { name: "Краткое содержание встречи" }),
    ).not.toBeInTheDocument();
    expect(within(panel).queryByRole("heading", { name: "Задачи" })).not.toBeInTheDocument();
    expect(within(panel).getByText("Anya — Task A")).toBeInTheDocument();
    expect(within(panel).getByText("Deadline: Friday")).toBeInTheDocument();
    expect(within(panel).queryByText("Срок: Friday")).not.toBeInTheDocument();
    expect(within(panel).getByText(/Определённый язык: русский/i)).toBeInTheDocument();
  });
});

describe("workspace errors, retry and quota", () => {
  beforeEach(async () => {
    await resetI18n("en");
    vi.restoreAllMocks();
  });

  it("renders retryable errors, keeps previous result marked, and Retry uses current form values", async () => {
    const user = userEvent.setup();
    let call = 0;
    const secondDeferred = deferred<MockRouteResult>();
    const { controller } = renderApp({
      me: createMe(),
      handler: async (request) => {
        if (request.url !== "/api/summaries") return null;
        call += 1;
        if (call === 1) return { status: 200, body: createSummaryResponse() };
        if (call === 2) return secondDeferred.promise;
        return {
          status: 200,
          body: createSummaryResponse({
            summary: "Retried summary",
            meta: { requestsRemaining: 17 },
          }),
        };
      },
    });
    await workspaceReady();
    const textarea = screen.getByLabelText("Meeting transcript");
    fireEvent.change(textarea, { target: { value: "First transcript" } });
    await user.click(screen.getByRole("button", { name: "Summarize" }));
    await screen.findByText(/The team agreed to release/);

    fireEvent.change(textarea, { target: { value: "Second transcript" } });
    await user.click(screen.getByRole("button", { name: "Summarize" }));
    expect(await screen.findByText("Previous result")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Summarizing…");

    await act(async () => {
      secondDeferred.resolve(errorResult("AI_TIMEOUT", 504));
    });

    const errorAlert = await screen.findByTestId("summary-error");
    expect(errorAlert).toHaveAttribute("role", "alert");
    expect(errorAlert).toHaveTextContent("The AI provider took too long to respond. Please try again.");
    expect(within(errorAlert).getByRole("button", { name: "Retry" })).toBeInTheDocument();
    expect(screen.getByText("Previous result")).toBeInTheDocument();
    expect(screen.getByText(/The team agreed to release/)).toBeInTheDocument();
    expect(textarea).toHaveValue("Second transcript");
    expect(screen.getByRole("button", { name: "Summarize" })).toBeEnabled();

    fireEvent.change(textarea, { target: { value: "Edited after error" } });
    await user.selectOptions(screen.getByLabelText("Output language"), "en");
    await user.click(within(errorAlert).getByRole("button", { name: "Retry" }));

    await screen.findByText("Retried summary");
    const summaryRequests = controller.requests.filter((r) => r.url === "/api/summaries");
    expect(summaryRequests).toHaveLength(3);
    expect(summaryRequests[2].body).toMatchObject({
      text: "Edited after error",
      outputLanguage: "en",
    });
    expect(screen.queryByText("Previous result")).not.toBeInTheDocument();
    expect(screen.queryByTestId("summary-error")).not.toBeInTheDocument();
    expect(screen.getByTestId("quota-display")).toHaveTextContent("Requests left: 17 of 20");
  });

  it("does not show Retry for non-retryable errors", async () => {
    const user = userEvent.setup();
    renderApp({
      me: createMe(),
      handler: (request) =>
        request.url === "/api/summaries" ? errorResult("PAYLOAD_TOO_LARGE", 413) : null,
    });
    await workspaceReady();
    fireEvent.change(screen.getByLabelText("Meeting transcript"), { target: { value: "Notes" } });
    await user.click(screen.getByRole("button", { name: "Summarize" }));
    const errorAlert = await screen.findByTestId("summary-error");
    expect(errorAlert).toHaveTextContent("The request is too large");
    expect(within(errorAlert).queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  });

  it("shows quota guidance at zero remaining, keeps submit enabled and renders cached hits without a badge", async () => {
    const user = userEvent.setup();
    const me = createMe({ usage: { limit: 20, used: 20, remaining: 0 } });
    const { controller } = renderApp({
      me,
      handler: (request) =>
        request.url === "/api/summaries"
          ? {
              status: 200,
              body: createSummaryResponse({ meta: { cached: true, requestsRemaining: 0 } }),
            }
          : null,
    });
    await workspaceReady();
    expect(screen.getByTestId("quota-display")).toHaveTextContent("Requests left: 0 of 20");
    const guidance = screen.getByTestId("quota-guidance");
    expect(guidance).toHaveRole("alert");
    expect(guidance).toHaveTextContent(/You have reached the request limit/);
    expect(within(guidance).getByRole("link", { name: "Open Settings" })).toHaveAttribute(
      "href",
      "/settings",
    );

    fireEvent.change(screen.getByLabelText("Meeting transcript"), { target: { value: "Notes" } });
    expect(screen.getByRole("button", { name: "Summarize" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Summarize" }));
    await screen.findByTestId("result-panel");
    expect(screen.queryByText("From cache")).not.toBeInTheDocument();
    expect(controller.requests.filter((r) => r.url === "/api/summaries")).toHaveLength(1);
  });

  it("does not show quota guidance when OpenCode uses the user's own key", async () => {
    const user = userEvent.setup();
    const me = withProvider(
      createMe({ usage: { limit: 20, used: 20, remaining: 0 } }),
      { available: true, keySource: "user", userKeyLast4: "9f2c" },
    );
    renderApp({ me, handler: () => null });
    await workspaceReady();
    expect(screen.getByTestId("quota-display")).toHaveTextContent("Requests left: 0 of 20");
    expect(screen.queryByTestId("quota-guidance")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Meeting transcript"), { target: { value: "Notes" } });
    expect(screen.getByRole("button", { name: "Summarize" })).toBeEnabled();
  });

  it("handles QUOTA_EXCEEDED by updating usage to zero, showing guidance and keeping state", async () => {
    const user = userEvent.setup();
    renderApp({
      me: createMe(),
      handler: (request) =>
        request.url === "/api/summaries"
          ? errorResult("QUOTA_EXCEEDED", 429, { limit: 20, used: 20, remaining: 0 })
          : null,
    });
    await workspaceReady();
    const textarea = screen.getByLabelText("Meeting transcript");
    fireEvent.change(textarea, { target: { value: "Notes" } });
    await user.click(screen.getByRole("button", { name: "Summarize" }));

    const errorAlert = await screen.findByTestId("summary-error");
    expect(errorAlert).toHaveTextContent("You have reached the request limit.");
    expect(within(errorAlert).getByRole("link", { name: "Open Settings" })).toHaveAttribute(
      "href",
      "/settings",
    );
    expect(within(errorAlert).queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
    expect(screen.getByTestId("quota-display")).toHaveTextContent("Requests left: 0 of 20");
    expect(screen.getByTestId("quota-guidance")).toBeInTheDocument();
    expect(textarea).toHaveValue("Notes");
    expect(screen.getByRole("button", { name: "Summarize" })).toBeEnabled();
  });

  it("updates quota usage from response metadata using response limit", async () => {
    const user = userEvent.setup();
    renderApp({
      me: createMe({ usage: { limit: 10, used: 0, remaining: 10 } }),
      handler: (request) =>
        request.url === "/api/summaries"
          ? { status: 200, body: createSummaryResponse({ meta: { requestsRemaining: 7, requestLimit: 10 } }) }
          : null,
    });
    await workspaceReady();
    fireEvent.change(screen.getByLabelText("Meeting transcript"), { target: { value: "Notes" } });
    await user.click(screen.getByRole("button", { name: "Summarize" }));
    await screen.findByTestId("result-panel");
    expect(screen.getByTestId("quota-display")).toHaveTextContent("Requests left: 7 of 10");
  });

  it("shows PROVIDER_KEY_MISSING with guidance, Settings link and Retry", async () => {
    const user = userEvent.setup();
    renderApp({
      me: createMe(),
      handler: (request) =>
        request.url === "/api/summaries"
          ? errorResult("PROVIDER_KEY_MISSING", 503, { provider: "opencode" })
          : null,
    });
    await workspaceReady();
    fireEvent.change(screen.getByLabelText("Meeting transcript"), { target: { value: "Notes" } });
    await user.click(screen.getByRole("button", { name: "Summarize" }));
    const errorAlert = await screen.findByTestId("summary-error");
    expect(errorAlert).toHaveTextContent(
      "No OpenCode API key is configured. Add your own key in Settings.",
    );
    expect(within(errorAlert).getByRole("button", { name: "Retry" })).toBeInTheDocument();
    expect(within(errorAlert).getByRole("link", { name: "Open Settings" })).toBeInTheDocument();
  });

  it("redirects to /login when a protected summarize call returns UNAUTHENTICATED", async () => {
    const user = userEvent.setup();
    renderApp({
      me: withProvider(createMe(), { available: true }),
      handler: (request) =>
        request.url === "/api/summaries" ? errorResult("UNAUTHENTICATED", 401) : null,
    });
    await workspaceReady();
    fireEvent.change(screen.getByLabelText("Meeting transcript"), { target: { value: "Notes" } });
    await user.click(screen.getByRole("button", { name: "Summarize" }));
    await screen.findByRole("heading", { name: "Log in" });
    expect(screen.getByTestId("location")).toHaveTextContent("/login");
  });
});
