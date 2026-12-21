import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createMe,
  deferred,
  errorResult,
  renderApp,
  resetI18n,
  withProvider,
  type MockRouteResult,
} from "../test/helpers";

describe("settings page", () => {
  beforeEach(async () => {
    await resetI18n("en");
    vi.restoreAllMocks();
  });

  it("shows profile, quota, provider models/statuses and key management notes", async () => {
    renderApp({ initialPath: "/settings", me: createMe(), handler: () => null });
    await screen.findByRole("heading", { name: "Settings" });

    expect(screen.getByTestId("header-username")).toHaveTextContent("alice");
    expect(screen.getByTestId("profile-username")).toHaveTextContent("alice");
    expect(screen.getByTestId("quota-display")).toHaveTextContent("Requests left: 19 of 20");
    expect(screen.getByLabelText("Interface language")).toHaveValue("en");
    expect(screen.getByLabelText("Default provider")).toHaveValue("openai");
    expect(screen.getByLabelText("Default model")).toHaveValue("gpt-4o");

    expect(screen.getByTestId("provider-card-openai")).toHaveTextContent(
      "Models: gpt-4o, gpt-4o-mini",
    );
    expect(screen.getByTestId("provider-status-openai")).toHaveTextContent("Server key");
    expect(screen.getByTestId("provider-status-anthropic")).toHaveTextContent("Unavailable (no key)");
    expect(screen.getByTestId("provider-status-deepseek")).toHaveTextContent("Own key: ••••9f2c");
    expect(screen.getByTestId("provider-card-anthropic")).toHaveTextContent(
      "Models: claude-sonnet-4-5",
    );
    expect(
      screen.getByText(/Your own key overrides the server key.*unlimited.*not counted.*format only/i),
    ).toBeInTheDocument();

    expect(
      within(screen.getByTestId("provider-card-deepseek")).getByRole("button", {
        name: "Delete key",
      }),
    ).toBeInTheDocument();
    expect(
      within(screen.getByTestId("provider-card-openai")).queryByRole("button", {
        name: "Delete key",
      }),
    ).not.toBeInTheDocument();

    const openaiInput = within(screen.getByTestId("provider-card-openai")).getByLabelText(
      "API key (OpenAI)",
    );
    expect(openaiInput).toHaveAttribute("type", "password");
  });

  it("shows an own-key-set status when last4 is null", async () => {
    const me = withProvider(createMe(), "anthropic", {
      available: true,
      keySource: "user",
      userKeyLast4: null,
    });
    renderApp({ initialPath: "/settings", me, handler: () => null });
    await screen.findByRole("heading", { name: "Settings" });
    expect(screen.getByTestId("provider-status-anthropic")).toHaveTextContent("Own key set");
  });

  it("validates API keys client-side before sending PUT", async () => {
    const user = userEvent.setup();
    const { controller } = renderApp({
      initialPath: "/settings",
      me: createMe(),
      handler: () => null,
    });
    await screen.findByRole("heading", { name: "Settings" });
    const card = screen.getByTestId("provider-card-openai");
    const input = within(card).getByLabelText("API key (OpenAI)");
    const save = within(card).getByRole("button", { name: "Save key" });

    await user.click(save);
    expect(await within(card).findByText("Enter an API key.")).toBeInTheDocument();
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(controller.requests.filter((r) => r.method === "PUT")).toHaveLength(0);

    fireEvent.change(input, { target: { value: "   " } });
    await user.click(save);
    expect(within(card).getByText("Enter an API key.")).toBeInTheDocument();

    fireEvent.change(input, { target: { value: "x".repeat(513) } });
    await user.click(save);
    expect(await within(card).findByText("API key must be 512 characters or fewer.")).toBeInTheDocument();
    expect(controller.requests.filter((r) => r.method === "PUT")).toHaveLength(0);
  });

  it("adds a trimmed own key, never redisplays it, updates statuses and allows replacing", async () => {
    const user = userEvent.setup();
    let currentMe = createMe();
    const { controller } = renderApp({
      initialPath: "/settings",
      me: currentMe,
      handler: (request) => {
        if (
          request.method === "PUT" &&
          request.url === "/api/users/me/provider-keys/openai"
        ) {
          const body = request.body as { apiKey: string };
          const last4 = body.apiKey.slice(-4);
          currentMe = withProvider(createMe(), "openai", {
            available: true,
            keySource: "user",
            userKeyLast4: last4,
          });
          return { status: 200, body: currentMe };
        }
        if (
          request.method === "PUT" &&
          request.url === "/api/users/me/provider-keys/deepseek"
        ) {
          currentMe = withProvider(createMe(), "deepseek", {
            available: true,
            keySource: "user",
            userKeyLast4: "7777",
          });
          return { status: 200, body: currentMe };
        }
        return null;
      },
    });
    await screen.findByRole("heading", { name: "Settings" });
    const openaiCard = screen.getByTestId("provider-card-openai");
    const input = within(openaiCard).getByLabelText("API key (OpenAI)");

    fireEvent.change(input, { target: { value: "  sk-new-key-1234  " } });
    await user.click(within(openaiCard).getByRole("button", { name: "Save key" }));

    await waitFor(() =>
      expect(screen.getByTestId("provider-status-openai")).toHaveTextContent("Own key: ••••1234"),
    );
    const put = controller.requests.find(
      (r) => r.method === "PUT" && r.url === "/api/users/me/provider-keys/openai",
    );
    expect(put?.body).toEqual({ apiKey: "sk-new-key-1234" });
    expect(put?.headers["content-type"]).toBe("application/json");
    expect(input).toHaveValue("");
    expect(screen.queryByDisplayValue(/sk-new-key/)).not.toBeInTheDocument();
    expect(
      within(openaiCard).getByRole("button", { name: "Delete key" }),
    ).toBeInTheDocument();

    const deepseekCard = screen.getByTestId("provider-card-deepseek");
    const deepseekInput = within(deepseekCard).getByLabelText("API key (DeepSeek)");
    fireEvent.change(deepseekInput, { target: { value: "sk-replacement-7777" } });
    await user.click(within(deepseekCard).getByRole("button", { name: "Save key" }));
    await waitFor(() =>
      expect(screen.getByTestId("provider-status-deepseek")).toHaveTextContent("Own key: ••••7777"),
    );
    expect(deepseekInput).toHaveValue("");
  });

  it("deletes an own key with DELETE and JSON content type, updating the returned status", async () => {
    const user = userEvent.setup();
    const updatedMe = withProvider(createMe(), "deepseek", {
      available: true,
      keySource: "server",
      userKeyLast4: null,
    });
    const { controller } = renderApp({
      initialPath: "/settings",
      me: createMe(),
      handler: (request) =>
        request.method === "DELETE" && request.url === "/api/users/me/provider-keys/deepseek"
          ? { status: 200, body: updatedMe }
          : null,
    });
    await screen.findByRole("heading", { name: "Settings" });
    const card = screen.getByTestId("provider-card-deepseek");
    await user.click(within(card).getByRole("button", { name: "Delete key" }));

    await waitFor(() =>
      expect(screen.getByTestId("provider-status-deepseek")).toHaveTextContent("Server key"),
    );
    const deleteRequest = controller.requests.find((r) => r.method === "DELETE");
    expect(deleteRequest?.url).toBe("/api/users/me/provider-keys/deepseek");
    expect(deleteRequest?.headers["content-type"]).toBe("application/json");
    expect(deleteRequest?.body).toBeUndefined();
    expect(within(card).queryByRole("button", { name: "Delete key" })).not.toBeInTheDocument();
  });

  it("disables controls while saving/deleting and localizes API errors by code", async () => {
    const user = userEvent.setup();
    const saveDeferred = deferred<MockRouteResult>();
    const deleteDeferred = deferred<MockRouteResult>();
    const updatedMe = withProvider(createMe(), "deepseek", {
      available: true,
      keySource: "server",
      userKeyLast4: null,
    });
    renderApp({
      initialPath: "/settings",
      me: createMe(),
      handler: (request) => {
        if (request.method === "PUT" && request.url === "/api/users/me/provider-keys/openai") {
          return saveDeferred.promise;
        }
        if (request.method === "DELETE") return deleteDeferred.promise;
        return null;
      },
    });
    await screen.findByRole("heading", { name: "Settings" });

    const openaiCard = screen.getByTestId("provider-card-openai");
    const input = within(openaiCard).getByLabelText("API key (OpenAI)");
    fireEvent.change(input, { target: { value: "sk-test-key" } });
    await user.click(within(openaiCard).getByRole("button", { name: "Save key" }));
    expect(input).toBeDisabled();
    expect(within(openaiCard).getByRole("button", { name: "Save key" })).toBeDisabled();

    await act(async () => {
      saveDeferred.resolve(errorResult("KEY_STORAGE_UNAVAILABLE", 503));
    });
    const alert = await within(openaiCard).findByRole("alert");
    expect(alert).toHaveTextContent(
      "Saving API keys is unavailable because the server encryption key is not configured.",
    );
    expect(input).toBeEnabled();
    expect(input).toHaveValue("sk-test-key");

    const deepseekCard = screen.getByTestId("provider-card-deepseek");
    await user.click(within(deepseekCard).getByRole("button", { name: "Delete key" }));
    expect(within(deepseekCard).getByRole("button", { name: "Delete key" })).toBeDisabled();
    expect(within(deepseekCard).getByRole("button", { name: "Save key" })).toBeDisabled();

    await act(async () => {
      deleteDeferred.resolve({ status: 200, body: updatedMe });
    });
    await waitFor(() =>
      expect(screen.getByTestId("provider-status-deepseek")).toHaveTextContent("Server key"),
    );
  });

  it("localizes delete errors and keeps the own key status", async () => {
    const user = userEvent.setup();
    renderApp({
      initialPath: "/settings",
      me: createMe(),
      handler: (request) =>
        request.method === "DELETE" ? errorResult("INTERNAL_ERROR", 500) : null,
    });
    await screen.findByRole("heading", { name: "Settings" });
    const card = screen.getByTestId("provider-card-deepseek");
    await user.click(within(card).getByRole("button", { name: "Delete key" }));
    const alert = await within(card).findByRole("alert");
    expect(alert).toHaveTextContent("Something went wrong on the server. Please try again.");
    expect(screen.getByTestId("provider-status-deepseek")).toHaveTextContent("Own key: ••••9f2c");
  });

  it("changes default provider/model with PATCH and reverts on failure", async () => {
    const user = userEvent.setup();
    let failPatch = false;
    let me = createMe();
    const { controller } = renderApp({
      initialPath: "/settings",
      me,
      handler: (request) => {
        if (request.method !== "PATCH" || request.url !== "/api/users/me") return null;
        if (failPatch) return errorResult("INTERNAL_ERROR", 500);
        const body = request.body as { preferredProvider?: string; preferredModel?: string };
        if (body.preferredProvider === "deepseek") {
          me = createMe({ preferredProvider: "deepseek", preferredModel: "deepseek-chat" });
        } else if (body.preferredModel === "deepseek-reasoner") {
          me = createMe({ preferredProvider: "deepseek", preferredModel: "deepseek-reasoner" });
        }
        return { status: 200, body: me };
      },
    });
    await screen.findByRole("heading", { name: "Settings" });
    const providerSelect = screen.getByLabelText("Default provider");
    const modelSelect = screen.getByLabelText("Default model");

    await user.selectOptions(providerSelect, "deepseek");
    await waitFor(() => expect(providerSelect).toBeEnabled());
    expect(providerSelect).toHaveValue("deepseek");
    expect(modelSelect).toHaveValue("deepseek-chat");
    const patchRequests = controller.requests.filter((r) => r.method === "PATCH");
    expect(patchRequests[0].body).toEqual({ preferredProvider: "deepseek" });

    await user.selectOptions(modelSelect, "deepseek-reasoner");
    await waitFor(() => expect(modelSelect).toBeEnabled());
    expect(modelSelect).toHaveValue("deepseek-reasoner");
    expect(controller.requests.filter((r) => r.method === "PATCH")[1].body).toEqual({
      preferredModel: "deepseek-reasoner",
    });

    failPatch = true;
    await user.selectOptions(providerSelect, "openai");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not save provider settings.");
    expect(providerSelect).toHaveAttribute("aria-invalid", "true");
    expect(modelSelect).toHaveAttribute("aria-invalid", "true");
    expect(providerSelect.getAttribute("aria-describedby")).toBe(alert.id);
    expect(modelSelect.getAttribute("aria-describedby")).toBe(alert.id);
    expect(providerSelect).toHaveValue("deepseek");
    expect(modelSelect).toHaveValue("deepseek-reasoner");
  });

  it("shows zero-quota guidance on Settings unless the selected provider uses an own key", async () => {
    const { unmount } = renderApp({
      initialPath: "/settings",
      me: createMe({ usage: { limit: 20, used: 20, remaining: 0 } }),
      handler: () => null,
    });
    await screen.findByRole("heading", { name: "Settings" });
    expect(screen.getByTestId("quota-display")).toHaveTextContent("Requests left: 0 of 20");
    expect(screen.getByTestId("quota-guidance")).toBeInTheDocument();
    unmount();

    renderApp({
      initialPath: "/settings",
      me: createMe({
        preferredProvider: "deepseek",
        preferredModel: "deepseek-chat",
        usage: { limit: 20, used: 20, remaining: 0 },
      }),
      handler: () => null,
    });
    await screen.findByRole("heading", { name: "Settings" });
    expect(screen.getByTestId("quota-display")).toHaveTextContent("Requests left: 0 of 20");
    expect(screen.queryByTestId("quota-guidance")).not.toBeInTheDocument();
  });
});
