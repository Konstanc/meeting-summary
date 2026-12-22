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

  it("shows username without a Profile heading, quota, OpenCode model/status and key management notes", async () => {
    renderApp({ initialPath: "/settings", me: createMe(), handler: () => null });
    await screen.findByRole("heading", { name: "Settings" });

    expect(screen.queryByRole("heading", { name: "Profile" })).not.toBeInTheDocument();
    expect(screen.getByText("Username")).toBeInTheDocument();
    expect(screen.getByTestId("header-username")).toHaveTextContent("alice");
    expect(screen.getByTestId("profile-username")).toHaveTextContent("alice");
    expect(screen.getByTestId("quota-display")).toHaveTextContent("Requests left: 19 of 20");
    expect(screen.getByRole("button", { name: "Language: English" })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Interface language/ }),
    ).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Default provider")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Default model")).not.toBeInTheDocument();

    const card = screen.getByTestId("provider-card-opencode");
    expect(card).toHaveTextContent("OpenCode");
    expect(card).toHaveTextContent("Model: deepseek-v4.1-flash");
    expect(screen.getByTestId("provider-status-opencode")).toHaveTextContent("Server key");
    expect(
      screen.getByText(/Your own OpenCode API key overrides the server key.*unlimited.*not counted.*format only/i),
    ).toBeInTheDocument();
    expect(within(card).queryByRole("button", { name: "Delete key" })).not.toBeInTheDocument();

    const keyInput = within(card).getByLabelText("OpenCode API key");
    expect(keyInput).toHaveAttribute("type", "password");
  });

  it("shows an own-key-set status when last4 is null", async () => {
    const me = withProvider(createMe(), {
      available: true,
      keySource: "user",
      userKeyLast4: null,
    });
    renderApp({ initialPath: "/settings", me, handler: () => null });
    await screen.findByRole("heading", { name: "Settings" });
    expect(screen.getByTestId("provider-status-opencode")).toHaveTextContent("Own key set");
  });

  it("validates API keys client-side before sending PUT", async () => {
    const user = userEvent.setup();
    const { controller } = renderApp({
      initialPath: "/settings",
      me: createMe(),
      handler: () => null,
    });
    await screen.findByRole("heading", { name: "Settings" });
    const card = screen.getByTestId("provider-card-opencode");
    const input = within(card).getByLabelText("OpenCode API key");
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

  it("adds a trimmed own key, never redisplays it, updates status and allows replacing", async () => {
    const user = userEvent.setup();
    let currentMe = createMe();
    const { controller } = renderApp({
      initialPath: "/settings",
      me: currentMe,
      handler: (request) => {
        if (request.method === "PUT" && request.url === "/api/users/me/provider-key") {
          const body = request.body as { apiKey: string };
          const last4 = body.apiKey.slice(-4);
          currentMe = withProvider(createMe(), {
            available: true,
            keySource: "user",
            userKeyLast4: last4,
          });
          return { status: 200, body: currentMe };
        }
        return null;
      },
    });
    await screen.findByRole("heading", { name: "Settings" });
    const card = screen.getByTestId("provider-card-opencode");
    const input = within(card).getByLabelText("OpenCode API key");

    fireEvent.change(input, { target: { value: "  sk-new-key-1234  " } });
    await user.click(within(card).getByRole("button", { name: "Save key" }));

    await waitFor(() =>
      expect(screen.getByTestId("provider-status-opencode")).toHaveTextContent("Own key: ••••1234"),
    );
    const put = controller.requests.find(
      (r) => r.method === "PUT" && r.url === "/api/users/me/provider-key",
    );
    expect(put?.body).toEqual({ apiKey: "sk-new-key-1234" });
    expect(put?.headers["content-type"]).toBe("application/json");
    expect(input).toHaveValue("");
    expect(screen.queryByDisplayValue(/sk-new-key/)).not.toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "Delete key" })).toBeInTheDocument();

    fireEvent.change(input, { target: { value: "sk-replacement-7777" } });
    await user.click(within(card).getByRole("button", { name: "Save key" }));
    await waitFor(() =>
      expect(screen.getByTestId("provider-status-opencode")).toHaveTextContent("Own key: ••••7777"),
    );
    expect(input).toHaveValue("");
  });

  it("deletes an own key with DELETE and JSON content type, updating the returned status", async () => {
    const user = userEvent.setup();
    const ownMe = withProvider(createMe(), {
      available: true,
      keySource: "user",
      userKeyLast4: "9f2c",
    });
    const updatedMe = withProvider(createMe(), {
      available: true,
      keySource: "server",
      userKeyLast4: null,
    });
    const { controller } = renderApp({
      initialPath: "/settings",
      me: ownMe,
      handler: (request) =>
        request.method === "DELETE" && request.url === "/api/users/me/provider-key"
          ? { status: 200, body: updatedMe }
          : null,
    });
    await screen.findByRole("heading", { name: "Settings" });
    const card = screen.getByTestId("provider-card-opencode");
    await user.click(within(card).getByRole("button", { name: "Delete key" }));

    await waitFor(() =>
      expect(screen.getByTestId("provider-status-opencode")).toHaveTextContent("Server key"),
    );
    const deleteRequest = controller.requests.find((r) => r.method === "DELETE");
    expect(deleteRequest?.url).toBe("/api/users/me/provider-key");
    expect(deleteRequest?.headers["content-type"]).toBe("application/json");
    expect(deleteRequest?.body).toBeUndefined();
    expect(within(card).queryByRole("button", { name: "Delete key" })).not.toBeInTheDocument();
  });

  it("disables controls while saving/deleting and localizes API errors by code", async () => {
    const user = userEvent.setup();
    const saveDeferred = deferred<MockRouteResult>();
    const deleteDeferred = deferred<MockRouteResult>();
    const ownMe = withProvider(createMe(), {
      available: true,
      keySource: "user",
      userKeyLast4: "9f2c",
    });
    const updatedMe = withProvider(createMe(), {
      available: true,
      keySource: "server",
      userKeyLast4: null,
    });
    renderApp({
      initialPath: "/settings",
      me: ownMe,
      handler: (request) => {
        if (request.method === "PUT" && request.url === "/api/users/me/provider-key") {
          return saveDeferred.promise;
        }
        if (request.method === "DELETE") return deleteDeferred.promise;
        return null;
      },
    });
    await screen.findByRole("heading", { name: "Settings" });

    const card = screen.getByTestId("provider-card-opencode");
    const input = within(card).getByLabelText("OpenCode API key");
    fireEvent.change(input, { target: { value: "sk-test-key" } });
    await user.click(within(card).getByRole("button", { name: "Save key" }));
    expect(input).toBeDisabled();
    expect(within(card).getByRole("button", { name: "Save key" })).toBeDisabled();

    await act(async () => {
      saveDeferred.resolve(errorResult("KEY_STORAGE_UNAVAILABLE", 503));
    });
    const alert = await within(card).findByRole("alert");
    expect(alert).toHaveTextContent(
      "Saving API keys is unavailable because the server encryption key is not configured.",
    );
    expect(input).toBeEnabled();
    expect(input).toHaveValue("sk-test-key");

    await user.click(within(card).getByRole("button", { name: "Delete key" }));
    expect(within(card).getByRole("button", { name: "Delete key" })).toBeDisabled();
    expect(within(card).getByRole("button", { name: "Save key" })).toBeDisabled();

    await act(async () => {
      deleteDeferred.resolve({ status: 200, body: updatedMe });
    });
    await waitFor(() =>
      expect(screen.getByTestId("provider-status-opencode")).toHaveTextContent("Server key"),
    );
  });

  it("localizes delete errors and keeps the own key status", async () => {
    const user = userEvent.setup();
    const ownMe = withProvider(createMe(), {
      available: true,
      keySource: "user",
      userKeyLast4: "9f2c",
    });
    renderApp({
      initialPath: "/settings",
      me: ownMe,
      handler: (request) =>
        request.method === "DELETE" ? errorResult("INTERNAL_ERROR", 500) : null,
    });
    await screen.findByRole("heading", { name: "Settings" });
    const card = screen.getByTestId("provider-card-opencode");
    await user.click(within(card).getByRole("button", { name: "Delete key" }));
    const alert = await within(card).findByRole("alert");
    expect(alert).toHaveTextContent("Something went wrong on the server. Please try again.");
    expect(screen.getByTestId("provider-status-opencode")).toHaveTextContent("Own key: ••••9f2c");
  });

  it("shows zero-quota guidance on Settings unless OpenCode uses an own key", async () => {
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
      me: withProvider(createMe({ usage: { limit: 20, used: 20, remaining: 0 } }), {
        available: true,
        keySource: "user",
        userKeyLast4: "9f2c",
      }),
      handler: () => null,
    });
    await screen.findByRole("heading", { name: "Settings" });
    expect(screen.getByTestId("quota-display")).toHaveTextContent("Requests left: 0 of 20");
    expect(screen.queryByTestId("quota-guidance")).not.toBeInTheDocument();
  });

  it("opens settings by clicking the header username and has no Workspace or Settings nav buttons", async () => {
    const user = userEvent.setup();
    renderApp({ initialPath: "/", me: createMe(), handler: () => null });
    await screen.findByLabelText("Meeting transcript");

    expect(screen.queryByRole("link", { name: "Workspace" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Settings" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("link", { name: "Settings for alice" }));

    await screen.findByRole("heading", { name: "Settings" });
    expect(screen.getByTestId("location")).toHaveTextContent("/settings");
    expect(screen.queryByRole("link", { name: "Workspace" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Settings" })).not.toBeInTheDocument();
  });
});
