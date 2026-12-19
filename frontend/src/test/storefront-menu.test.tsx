import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { setAccessToken } from "@/lib/admin-api";
import { routeTree } from "@/routeTree.gen";
import { useCartStore } from "@/stores/cart-store";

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

const meal = {
  id: "9007199254740993",
  category_id: "2",
  name: "Grilled chicken",
  description: "Served with brown rice.",
  image_url: "/images/chicken.jpg",
  price: "65000.00",
  calories: "450.00",
  protein_g: "40.00",
  carbs_g: "45.00",
  fat_g: "10.00",
  meal_type: "SINGLE",
  goal_type: "CUT",
  allergen_info: "Milk",
  is_available: true,
};

const extraChicken = {
  id: "1",
  meal_id: meal.id,
  name: "Extra grilled chicken",
  description: "Add 50 g.",
  price_adjustment: "20000.00",
  calories_adjustment: "80.00",
  protein_g_adjustment: "16.00",
  carbs_g_adjustment: "2.50",
  fat_g_adjustment: "-1.50",
  is_available: true,
};

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
const result = (data: unknown) => json({ success: true, data });
const page = (data: unknown[], number = 1, totalPages = 1) =>
  json({
    success: true,
    data,
    pagination: {
      page: number,
      page_size: 12,
      total: totalPages === 2 ? 13 : data.length,
      total_pages: totalPages,
    },
  });

const vnd = (amount: number) =>
  new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" }).format(amount);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  sessionStorage.clear();
});

function mockFetch(handle: (url: URL) => Response | Promise<Response>) {
  const fetch = vi.fn((path: string, _options: RequestInit) =>
    Promise.resolve(handle(new URL(path, "http://localhost"))),
  );
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

async function show(path = "/menu") {
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [path] }),
    context: { queryClient: new QueryClient({ defaultOptions: { queries: { gcTime: 0 } } }) },
  });
  await router.load();
  render(<RouterProvider router={router} />);
  return router;
}

function menu() {
  return within(screen.getByRole("region", { name: "Thực đơn hôm nay" }));
}

it("renders public meals, formats nutrition and VND, and falls back for a broken photo", async () => {
  const fetch = mockFetch(() => page([meal]));
  await show();
  const card = within(await menu().findByRole("article"));
  expect(card.getByRole("heading", { name: meal.name })).toBeVisible();
  expect(card.getByText(vnd(65000), { normalizer: (text) => text })).toBeVisible();
  for (const text of ["450 kcal", "40 g", "45 g", "10 g", "Giảm mỡ"]) {
    expect(card.getByText(text, { exact: true })).toBeVisible();
  }
  expect(card.getByRole("link", { name: `Xem chi tiết món ${meal.name}` })).toHaveAttribute(
    "href",
    `/meal/${meal.id}`,
  );
  fireEvent.error(card.getByRole("img", { name: meal.name }));
  expect(card.getByText(/Không tải được ảnh|Photo unavailable/i)).toBeVisible();
  expect(fetch).toHaveBeenCalledWith(
    expect.stringMatching(/\/api\/meals\?.*page=1&page_size=12/),
    expect.objectContaining({ credentials: "omit", signal: expect.any(AbortSignal) }),
  );
});

it("restores URL filters, applies nutrition ranges, debounces search, and clears empty results", async () => {
  const fetch = mockFetch((url) =>
    url.searchParams.get("search") ? page([], 1, 0) : page([meal]),
  );
  const requests = () =>
    fetch.mock.calls.map(([path]) => new URL(path, "http://localhost").searchParams);
  const router = await show("/menu?goal=CUT&min_calories=450&sort=protein_desc");
  await menu().findByRole("article");
  expect(menu().getByRole("button", { name: "Cut" })).toHaveAttribute("aria-pressed", "true");
  expect(Object.fromEntries(requests()[0] ?? [])).toMatchObject({
    goal_type: "CUT",
    min_calories: "450",
    sort: "protein_desc",
  });
  const mobileFilters = menu()
    .getAllByRole("button", { name: "Bộ lọc (đang bật)" })
    .find((button) => button.getAttribute("aria-haspopup") === "dialog")!;
  fireEvent.click(mobileFilters);
  const filters = within(await screen.findByRole("dialog", { name: "Bộ lọc dinh dưỡng" }));
  const minimumCalories = filters.getByRole("spinbutton", { name: /Tối thiểu calories/ });
  const maximumCalories = filters.getByRole("spinbutton", { name: /Tối đa calories/ });
  expect(minimumCalories).toHaveValue(450);
  fireEvent.change(minimumCalories, { target: { value: "600" } });
  fireEvent.change(maximumCalories, { target: { value: "500" } });
  fireEvent.click(filters.getByRole("button", { name: "\u00c1p d\u1ee5ng kho\u1ea3ng" }));
  expect(filters.getByRole("alert")).toHaveTextContent(
    "Giá trị calories tối đa phải lớn hơn hoặc bằng giá trị tối thiểu.",
  );
  expect(minimumCalories).toBeInvalid();
  expect(requests().some((query) => query.get("max_calories") === "500")).toBe(false);
  const ranges = {
    "Tối thiểu calories": "400",
    "Tối đa calories": "500",
    "Tối thiểu protein": "0",
    "Tối đa protein": "45.5",
  };
  for (const [label, value] of Object.entries(ranges)) {
    fireEvent.change(filters.getByRole("spinbutton", { name: label }), { target: { value } });
  }
  fireEvent.click(filters.getByRole("button", { name: "\u00c1p d\u1ee5ng kho\u1ea3ng" }));
  await waitFor(() =>
    expect(Object.fromEntries(requests().at(-1) ?? [])).toMatchObject({
      goal_type: "CUT",
      min_calories: "400",
      max_calories: "500",
      min_protein: "0",
      max_protein: "45.5",
      page: "1",
    }),
  );
  const search = menu().getByRole("searchbox", { name: "Tìm món ăn" });
  fireEvent.change(search, { target: { value: "Sa" } });
  fireEvent.change(search, { target: { value: " Salmon & rice " } });
  expect(requests().some((query) => query.get("search"))).toBe(false);
  expect(await menu().findByText("Không có món ăn nào khớp với bộ lọc hiện tại.")).toBeVisible();
  expect(requests().at(-1)?.get("search")).toBe("Salmon & rice");
  expect(requests().some((query) => query.get("search") === "Sa")).toBe(false);
  const savedSearch = new URL(router.state.location.href, "http://localhost").searchParams;
  expect(savedSearch.get("search")).toBe("Salmon & rice");
  expect(savedSearch.get("min_protein")).toBe("0");
  fireEvent.click(menu().getByRole("button", { name: "Xóa bộ lọc" }));
  await menu().findByRole("article");
  expect(search).toHaveValue("");
  expect(router.state.location.href).toBe("/menu");
  expect(menu().getByRole("button", { name: "T\u1ea5t c\u1ea3" })).toHaveAttribute("aria-pressed", "true");
});

it("opens numbered pages, retries errors without sample previews, and restores the previous page with Back", async () => {
  let nextAttempts = 0;
  const fetch = mockFetch((url) => {
    if (url.searchParams.get("page") !== "2") return page([meal], 1, 2);
    if (++nextAttempts === 1) return json({}, 503);
    return page([{ ...meal, id: "5", name: "Salmon bowl" }], 2, 2);
  });
  const router = await show("/menu?goal=CUT");
  const nextPage = await menu().findByRole("link", { name: "Trang 2" });
  expect(nextPage).toHaveAttribute("href", "/menu?goal=CUT&page=2");
  fireEvent.click(nextPage);
  expect(await menu().findByRole("alert")).toHaveTextContent("Không thể tải danh sách món ăn.");
  fireEvent.click(menu().getByRole("button", { name: "Thử lại" }));
  expect(await menu().findByRole("heading", { name: "Salmon bowl" })).toBeVisible();
  expect(menu().getAllByRole("article")).toHaveLength(1);
  expect(menu().getByRole("link", { name: "Trang 2" })).toHaveAttribute("aria-current", "page");
  expect(menu().getByRole("status")).toHaveTextContent("Đang hiển thị 1 / 13 món ăn");
  expect(fetch).toHaveBeenLastCalledWith(
    expect.stringContaining("page=2&page_size=12"),
    expect.anything(),
  );
  await act(async () => router.history.back());
  expect(await menu().findByRole("heading", { name: meal.name })).toBeVisible();
  expect(menu().getByRole("link", { name: "Trang 1" })).toHaveAttribute("aria-current", "page");
  expect(router.state.location.href).toBe("/menu?goal=CUT");
});

it("shows clearly labelled sample previews on network failure and live meals after retry", async () => {
  let online = false;
  mockFetch(() => {
    if (!online) return Promise.reject(new TypeError("Failed to fetch"));
    return page([meal]);
  });
  await show();
  expect(await menu().findByRole("alert")).toHaveTextContent(/\u0110ang hi\u1ec3n th\u1ecb danh s\u00e1ch m\u1eabu/i);
  expect(
    menu().getByRole("heading", { name: "Teriyaki Chicken Breast & Brown Rice" }),
  ).toBeVisible();
  online = true;
  fireEvent.click(menu().getByRole("button", { name: "Thử lại" }));
  expect(await menu().findByRole("heading", { name: meal.name })).toBeVisible();
  expect(menu().getAllByRole("article")).toHaveLength(1);
});

it("shows a rejected request without displaying sample previews", async () => {
  mockFetch(() => json({}, 400));
  await show();
  expect(await menu().findByRole("alert")).toHaveTextContent("Không thể tải danh sách món ăn.");
  expect(menu().queryByRole("article")).toBeNull();
});

it("shows meal details and compares original with adjusted price and all four macros", async () => {
  const fetch = mockFetch(({ pathname, searchParams }) => {
    if (pathname === "/api/meal-categories")
      return result([
        { id: "2", name: "Eat Clean", description: null, meal_count: 1, total_meal_count: 1 },
      ]);
    if (pathname.endsWith("/customizations"))
      return result([
        extraChicken,
        { ...extraChicken, id: "9", name: "Paused option", is_available: false },
      ]);
    if (pathname === "/api/meals") {
      expect(searchParams.get("goal_type")).toBe("CUT");
      return page([meal, { ...meal, id: "5", name: "Salmon bowl" }]);
    }
    return result(meal);
  });
  await show(`/meal/${meal.id}`);
  expect(await screen.findByRole("heading", { name: meal.name })).toBeVisible();
  expect(await screen.findByText("Eat Clean")).toBeVisible();
  expect(screen.getByRole("note")).toHaveTextContent("Milk");
  const breadcrumb = within(screen.getByRole("navigation", { name: "breadcrumb" }));
  expect(breadcrumb.getByRole("link", { name: /Menu|Thực đơn/i })).toHaveAttribute("href", "/menu");
  expect(breadcrumb.getByText(meal.name)).toHaveAttribute("aria-current", "page");
  const related = within(await screen.findByRole("heading", { name: "Th\u00eam m\u00f3n Cut" }).then((heading) => heading.closest("section")!));
  expect(related.getByRole("heading", { name: "Salmon bowl" })).toBeVisible();
  expect(related.queryByRole("heading", { name: meal.name })).toBeNull();
  const option = await screen.findByRole("checkbox", { name: extraChicken.name });
  expect(option).toHaveAccessibleDescription(/\+20\.000\s?₫ · \+80 kcal/);
  expect(screen.queryByRole("checkbox", { name: "Paused option" })).toBeNull();
  const table = within(screen.getAllByRole("table")[0]!);
  function compare(label: string, original: string, customized: string) {
    const row = table.getByRole("rowheader", { name: label }).closest("tr");
    if (!row) throw new Error(`Missing row for ${label}`);
    expect(
      within(row)
        .getAllByRole("cell")
        .map((cell) => cell.textContent),
    ).toEqual([original, customized]);
  }
  expect(table.queryByRole("columnheader", { name: "Customized" })).toBeNull();
  fireEvent.click(option);
  expect(option).toBeChecked();
  compare("Price", vnd(65000), vnd(85000));
  compare("Calories", "450 kcal", "530 kcal");
  compare("Protein", "40 g", "56 g");
  compare("Carbs", "45 g", "47.5 g");
  compare("Fat", "10 g", "8.5 g");
  const add = screen.getByRole("button", { name: "Add to cart" });
  expect(add).toBeEnabled();
  fireEvent.click(add);
  const signIn = screen.getByRole("link", { name: "Sign in to add" });
  expect(signIn).toHaveAttribute("href", "/login");
  expect(signIn).toHaveFocus();
  fireEvent.click(option);
  expect(table.queryByRole("columnheader", { name: "Customized" })).toBeNull();
  expect(fetch.mock.calls.every(([path]) => path.includes("/api/"))).toBe(true);
});

it("floors customized prices and all four macros at zero", async () => {
  const smaller = {
    ...extraChicken,
    name: "Smaller portion",
    price_adjustment: "-66000.00",
    calories_adjustment: "-500.00",
    protein_g_adjustment: "-41.00",
    carbs_g_adjustment: "-46.00",
    fat_g_adjustment: "-11.00",
  };
  mockFetch(({ pathname }) =>
    pathname.endsWith("/customizations")
      ? result([smaller])
      : result({ ...meal, category_id: null }),
  );
  await show(`/meal/${meal.id}`);
  fireEvent.click(await screen.findByRole("checkbox", { name: smaller.name }));
  const status = screen.getByRole("status");
  expect(status).toHaveTextContent(/\u0110i\u1ec1u ch\u1ec9nh b\u1eefa \u0103n/)
  const rows = within(screen.getAllByRole("table")[0]!).getAllByRole(
    "row",
  );
  expect(rows.slice(1).map((row) => within(row).getAllByRole("cell").at(-1)?.textContent)).toEqual([
    vnd(0),
    "0 kcal",
    "0 g",
    "0 g",
    "0 g",
  ]);
});

it("marks a paused meal unavailable and does not fetch options for it", async () => {
  const fetch = mockFetch(() =>
    result({ ...meal, category_id: null, goal_type: null, is_available: false }),
  );
  await show(`/meal/${meal.id}`);
  expect(await screen.findByText("T\u1ea1m h\u1ebft m\u00f3n")).toBeVisible();
  expect(screen.getByRole("button", { name: "Add to cart" })).toBeDisabled();
  expect(fetch).toHaveBeenCalledOnce();
});

it("shows meal not found for a nonnumeric route without calling the API", async () => {
  const fetch = mockFetch(() => json({}, 400));
  await show("/meal/abc");
  expect(
    await screen.findByRole("heading", { name: /Meal not found\.|Không tìm thấy món ăn\./i }),
  ).toBeVisible();
  expect(fetch).not.toHaveBeenCalled();
});

it.each([400, 404])(
  "offers a link back to the menu when the meal API returns %i",
  async (status) => {
    mockFetch(() => json({}, status));
    await show("/meal/999");
    expect(await screen.findByRole("heading", { name: "Kh\u00f4ng t\u00ecm th\u1ea5y m\u00f3n \u0103n." })).toBeVisible();
    const breadcrumb = within(screen.getByRole("navigation", { name: "breadcrumb" }));
    expect(breadcrumb.getByRole("link", { name: "Th\u1ef1c \u0111\u01a1n" })).toHaveAttribute("href", "/menu");
  },
);

it("links the homepage hero, goal cards, featured meals and plan summary to their routes", async () => {
  mockFetch(() => page(Array.from({ length: 6 }, (_, i) => ({ ...meal, id: String(i + 10) }))));
  await show("/");
  expect(screen.getByRole("link", { name: /Browse the menu|Xem thực đơn/i })).toHaveAttribute(
    "href",
    "/menu",
  );
  const goals = within(screen.getByRole("region", { name: "Ch\u1ecdn theo m\u1ee5c ti\u00eau" }));
  for (const goal of ["Cut", "Bulk", "Maintain"]) {
    expect(goals.getByRole("link", { name: new RegExp(`^${goal}`) })).toHaveAttribute(
      "href",
      `/menu?goal=${goal.toUpperCase()}`,
    );
  }
  const featured = within(screen.getByRole("region", { name: "M\u00f3n n\u1ed5i b\u1eadt" }));
  expect(screen.getByRole("region", { name: "M\u00f3n n\u1ed5i b\u1eadt" })).toHaveAttribute("id", "menu");
  expect(await featured.findByRole("link", { name: "Xem t\u1ea5t c\u1ea3 6 m\u00f3n" })).toHaveAttribute(
    "href",
    "/menu",
  );
  expect(featured.getAllByRole("article")).toHaveLength(4);
  expect(screen.getByRole("region", { name: "G\u00f3i b\u1eefa \u0103n" })).toHaveAttribute("id", "plans");
  expect(screen.getByRole("link", { name: "So s\u00e1nh c\u00e1c g\u00f3i" })).toHaveAttribute("href", "/plans");
  expect(screen.getByRole("link", { name: "Nh\u1eadt k\u00fd dinh d\u01b0\u1ee1ng" })).toHaveAttribute(
    "href",
    "/account/tracker",
  );
});

it("opens mobile navigation, marks the current page and swaps Sign in for Account", async () => {
  mockFetch(() => page([meal]));
  await show("/menu?goal=CUT");
  const trigger = screen.getByRole("button", { name: "Mở điều hướng" });
  fireEvent.click(trigger);
  const sheet = within(await screen.findByRole("dialog", { name: "Điều hướng" }));
  expect(sheet.getAllByRole("link")).toHaveLength(4);
  expect(sheet.getByRole("link", { name: "Thực đơn" })).toHaveAttribute("aria-current", "page");
  expect(sheet.getByRole("link", { name: "Gói ăn" })).toHaveAttribute("href", "/plans");
  expect(sheet.getByRole("link", { name: "Dinh dưỡng" })).toHaveAttribute("href", "/nutrition");
  expect(sheet.getByRole("link", { name: "Đăng nhập" })).toHaveAttribute("href", "/login");
  fireEvent.keyDown(sheet.getByRole("link", { name: "Thực đơn" }), { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Điều hướng" })).toBeNull());
  expect(trigger).toHaveFocus();
  act(() => setAccessToken("customer-token"));
  fireEvent.click(trigger);
  const signedInSheet = within(await screen.findByRole("dialog", { name: "Điều hướng" }));
  expect(signedInSheet.getByRole("link", { name: "Tài khoản" })).toHaveAttribute("href", "/account");
  fireEvent.click(signedInSheet.getByRole("link", { name: "Thực đơn" }));
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Điều hướng" })).toBeNull());
});

it("offers sign-in on a guest quick add without contacting the cart", async () => {
  const fetch = mockFetch(() => page([meal]));
  await show();
  const card = within(await menu().findByRole("article"));
  fireEvent.click(card.getByRole("button", { name: `+ Thêm vào giỏ: ${meal.name}` }));
  const signIn = card.getByRole("link", { name: `Đăng nhập để thêm: ${meal.name}` });
  expect(signIn).toHaveAttribute("href", "/login");
  expect(signIn).toHaveFocus();
  expect(card.queryByRole("alert")).toBeNull();
  expect(fetch).toHaveBeenCalledOnce();
});

it("adds a menu meal without a removed portion-grams control", async () => {
  setAccessToken("customer-token");
  const addItem = vi.spyOn(useCartStore.getState(), "addItem").mockResolvedValue(true);
  mockFetch(() => page([meal]));
  await show();
  const card = within(await menu().findByRole("article"));
  expect(card.queryByRole("spinbutton", { name: "Khẩu phần thêm (g)" })).toBeNull();
  fireEvent.click(card.getByRole("button", { name: `+ Thêm vào giỏ: ${meal.name}` }));
  expect(await card.findByRole("button", { name: `Đã thêm: ${meal.name}` })).toBeVisible();
  expect(addItem).toHaveBeenCalledWith(meal.id, [], 0);
});

it("does not render the removed portion-grams controls on menu cards", async () => {
  mockFetch(() => page([meal]));
  await show();
  const card = within(await menu().findByRole("article"));
  expect(card.queryByRole("spinbutton", { name: /khẩu phần thêm/i })).toBeNull();
  expect(card.queryByRole("button", { name: /portion by 50 grams/i })).toBeNull();
});

it("adds selected customization options without passing extra grams", async () => {
  setAccessToken("customer-token");
  const addItem = vi.spyOn(useCartStore.getState(), "addItem").mockResolvedValue(true);
  mockFetch(({ pathname }) =>
    pathname.endsWith("/customizations")
      ? result([extraChicken])
      : page([{ ...meal, customization_options: [extraChicken] }]),
  );
  await show();
  const card = within(await menu().findByRole("article"));
  fireEvent.click(card.getByRole("button", { name: `+ Thêm vào giỏ: ${meal.name}` }));
  const option = await screen.findByRole("checkbox", { name: extraChicken.name });
  fireEvent.click(option);
  fireEvent.click(screen.getByRole("button", { name: /thêm món đã chọn|thêm vào giỏ/i }));
  await waitFor(() => expect(addItem).toHaveBeenCalledWith(meal.id, [extraChicken.id], 0));
});

it("passes selected option IDs to the signed-in cart", async () => {
  setAccessToken("customer-token");
  const addItem = vi.spyOn(useCartStore.getState(), "addItem").mockResolvedValue(true);
  mockFetch(({ pathname }) => {
    if (pathname.endsWith("/customizations")) return result([extraChicken]);
    if (pathname === "/api/meals") return page([]);
    return result({ ...meal, category_id: null });
  });
  await show(`/meal/${meal.id}`);
  fireEvent.click(await screen.findByRole("checkbox", { name: extraChicken.name }));
  fireEvent.click(screen.getByRole("button", { name: "Add to cart" }));
  expect(await screen.findByRole("button", { name: "Added to cart" })).toBeVisible();
  expect(addItem).toHaveBeenCalledWith(meal.id, [extraChicken.id], 0);
});
