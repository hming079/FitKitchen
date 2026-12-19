import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { routeTree } from "@/routeTree.gen";

vi.mock("@/routes/__root", async () => {
  const { createRootRouteWithContext, Outlet } = await import("@tanstack/react-router");
  const root = createRootRouteWithContext<{ queryClient: QueryClient }>()({
    component: () => (
      <QueryClientProvider client={root.useRouteContext().queryClient}>
        <Outlet />
      </QueryClientProvider>
    ),
  });
  return { Route: root };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

function showSignup() {
  const history = createMemoryHistory({ initialEntries: ["/signup"] });
  const router = createRouter({
    routeTree,
    history,
    context: { queryClient: new QueryClient() },
  });
  render(<RouterProvider router={router} />);
}

it("submits a matching signup and shows a recoverable duplicate-email error", async () => {
  const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
    Response.json(
      {
        success: false,
        code: "EMAIL_ALREADY_EXISTS",
        message: "An account with this email already exists",
      },
      { status: 409 },
    ),
  );
  vi.stubGlobal("fetch", fetchMock);
  showSignup();

  fireEvent.change(await screen.findByLabelText("Full name"), { target: { value: "Jamie Lee" } });
  fireEvent.change(await screen.findByLabelText("Email address"), {
    target: { value: "jamie@example.test" },
  });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "password123" } });
  fireEvent.change(screen.getByLabelText("Confirm password"), {
    target: { value: "different123" },
  });
  fireEvent.submit(screen.getByRole("button", { name: "Create account" }).closest("form")!);

  expect(await screen.findByRole("alert")).toHaveTextContent("Passwords do not match.");
  expect(fetchMock).not.toHaveBeenCalled();

  fireEvent.change(screen.getByLabelText("Confirm password"), {
    target: { value: "password123" },
  });
  fireEvent.submit(screen.getByRole("button", { name: "Create account" }).closest("form")!);

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "An account with this email already exists",
  );
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(fetchMock.mock.calls[0][0]).toBe("/api/auth/register");
  expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({
    full_name: "Jamie Lee",
    email: "jamie@example.test",
    password: "password123",
  });
});
