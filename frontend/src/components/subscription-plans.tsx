import { useEffect, useId, useState, type FormEvent } from "react";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  CalendarClock,
  CalendarDays,
  Clock3,
  Gift,
  LoaderCircle,
  MapPin,
  Plus,
  RefreshCw,
  Sparkles,
  UtensilsCrossed,
} from "lucide-react";
import { ACCESS_TOKEN_KEY, api, ApiError, sessionSchema } from "@/lib/admin-api";
import { vnd } from "@/components/admin/catalog/catalog-data";
import { catalogApi, type Meal, type MealOption } from "@/lib/catalog-api";
import { menuApi } from "@/lib/menu-api";
import { nutritionApi, type NutritionData } from "@/lib/nutrition-api";
import {
  computeEndDate,
  formatCalendarDate,
  subscriptionApi,
  validateStartDateInWindow,
  type CheckoutWindow,
  type CustomerSubscription,
  type SubscriptionTimelineDelivery,
  type SubscriptionPlan,
} from "@/lib/subscription-api";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

const perks = [
  {
    Icon: Clock3,
    title: "Chọn giờ nhận món",
    note: "Chọn một trong các khung giờ giao được hỗ trợ.",
  },
  {
    Icon: RefreshCw,
    title: "Đổi món trong gói",
    note: "Chọn món khác trong thực đơn cho từng suất ăn.",
  },
  {
    Icon: Gift,
    title: "Quà tặng đi kèm",
    note: "Quà tặng hiển thị theo thông tin gói từ hệ thống.",
  },
  {
    Icon: Sparkles,
    title: "Theo dõi dinh dưỡng",
    note: "Xem macro trung bình của các món đã chọn.",
  },
];
const deliverySlots = ["11:00 - 12:00", "12:00 - 13:00", "17:00 - 18:00", "18:00 - 19:00"] as const;
type DeliveryTimeSlot = (typeof deliverySlots)[number];
const planNumber = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 });
const emptyPlans: SubscriptionPlan[] = [];
const emptyMeals: Meal[] = [];

function planMatchesGoal(plan: SubscriptionPlan, goal: NutritionData["goal_type"]) {
  const name = plan.name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("vi");
  return goal === "BULK" ? /bulk/.test(name) : /eat\s*clean/.test(name);
}

function checkoutErrorMessage(error: unknown, fallback: string) {
  if (!(error instanceof ApiError)) return fallback;
  switch (error.code) {
    case "NETWORK_ERROR":
      return "Không thể kết nối máy chủ. Vui lòng kiểm tra kết nối và thử lại.";
    case "INVALID_START_DATE":
      return "Ngày bắt đầu không nằm trong khoảng 1–30 ngày tới.";
    case "SUBSCRIPTION_OVERLAP":
      return "Lịch gói ăn bị trùng. Vui lòng chọn ngày bắt đầu khác.";
    case "ADDRESS_NOT_FOUND":
      return "Địa chỉ giao hàng không hợp lệ. Vui lòng chọn lại địa chỉ.";
    case "MEAL_UNAVAILABLE":
      return "Một hoặc nhiều món đã chọn không còn khả dụng. Vui lòng chọn món khác.";
    default:
      return fallback;
  }
}

function mealSwapErrorMessage(error: unknown) {
  if (!(error instanceof ApiError)) return "Không thể gửi yêu cầu đổi món. Vui lòng thử lại.";
  switch (error.code) {
    case "NETWORK_ERROR":
      return "Không thể kết nối máy chủ. Vui lòng kiểm tra kết nối và thử lại.";
    case "MEAL_UNAVAILABLE":
      return "Món thay thế không còn khả dụng. Vui lòng chọn món khác.";
    case "SWAP_ALREADY_PENDING":
      return "Suất ăn này đã có yêu cầu đổi món đang chờ xử lý.";
    case "DELIVERY_NOT_AVAILABLE":
      return "Lịch giao này không còn nhận yêu cầu thay đổi.";
    default:
      return "Không thể gửi yêu cầu đổi món. Vui lòng thử lại.";
  }
}

function paymentStatusLabel(status: string | null) {
  switch (status) {
    case "PAID":
      return "Đã thanh toán";
    case "FAILED":
      return "Thanh toán thất bại";
    case "REFUNDED":
      return "Đã hoàn tiền";
    default:
      return "Chờ thanh toán";
  }
}

export function SubscriptionPhaseBadge({ phase }: { phase: CustomerSubscription["phase"] }) {
  switch (phase) {
    case "IN_PROGRESS":
      return <Badge variant="success">Đang hoạt động</Badge>;
    case "UPCOMING":
      return <Badge variant="info">Sắp diễn ra</Badge>;
    case "PENDING":
      return <Badge variant="warning">Chờ xác nhận</Badge>;
    case "PAUSED":
      return <Badge variant="warning">Tạm dừng</Badge>;
    case "CANCELLED":
      return <Badge variant="destructive">Đã hủy</Badge>;
    case "ENDED":
      return <Badge variant="secondary">Đã hoàn tất</Badge>;
  }
}

function defaultCheckoutWindow(): CheckoutWindow {
  const now = new Date();
  const base = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  const earliest = new Date(base);
  earliest.setUTCDate(earliest.getUTCDate() + 1);
  const latest = new Date(base);
  latest.setUTCDate(latest.getUTCDate() + 30);
  const fmt = (d: Date) =>
    `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
  return {
    earliest_start_date: fmt(earliest),
    latest_start_date: fmt(latest),
  };
}

function SubscriptionCheckoutDialog({
  plan,
  window: checkoutWindow,
  startDate,
  deliveryTimeSlot,
  selectedMeals,
  dayMeals,
  daySchedule,
  dayMealOptions,
  estimatedTotalPrice,
  onClose,
  onSuccess,
}: {
  plan: SubscriptionPlan;
  window: CheckoutWindow;
  startDate: string;
  deliveryTimeSlot: DeliveryTimeSlot;
  selectedMeals: Meal[];
  dayMeals?: string[][];
  daySchedule?: Meal[][];
  dayMealOptions?: string[][][];
  estimatedTotalPrice: number;
  onClose: () => void;
  onSuccess: (created: CustomerSubscription) => void;
}) {
  const queryClient = useQueryClient();
  const addressSelectId = useId();
  const [selectedAddressId, setSelectedAddressId] = useState("");
  const [addingAddress, setAddingAddress] = useState(false);
  const [recipientName, setRecipientName] = useState("");
  const [phone, setPhone] = useState("");
  const [addressDetail, setAddressDetail] = useState("");
  const [addressError, setAddressError] = useState("");

  const hasToken =
    typeof window !== "undefined" && Boolean(sessionStorage.getItem(ACCESS_TOKEN_KEY));

  const sessionQuery = useQuery({
    queryKey: ["session", "subscription-checkout"],
    queryFn: ({ signal }) => api("/session", sessionSchema, { signal }),
    enabled: hasToken,
    retry: false,
  });

  const customerUser = sessionQuery.data?.data.role === "CUSTOMER" ? sessionQuery.data.data : null;

  const addressesQuery = useQuery({
    queryKey: ["customer", "addresses", customerUser?.id],
    queryFn: ({ signal }) => subscriptionApi.listAddresses(customerUser!.id, signal),
    enabled: Boolean(customerUser),
    retry: false,
  });

  const mySubscriptionsQuery = useQuery({
    queryKey: ["customer", "subscriptions"],
    queryFn: ({ signal }) => subscriptionApi.listMySubscriptions(signal),
    enabled: Boolean(customerUser),
    retry: false,
  });

  useEffect(() => {
    const list = addressesQuery.data?.data;
    if (!list || list.length === 0) return;
    if (!selectedAddressId || !list.some((item) => item.id === selectedAddressId)) {
      const preferred = list.find((item) => item.is_default) ?? list[0];
      if (preferred) setSelectedAddressId(preferred.id);
    }
  }, [addressesQuery.data, selectedAddressId]);

  const dateCheck = validateStartDateInWindow(
    startDate,
    plan.duration_days,
    checkoutWindow,
    mySubscriptionsQuery.data?.data ?? [],
  );

  const createAddressMutation = useMutation({
    mutationFn: () =>
      subscriptionApi.createAddress(customerUser!.id, {
        recipient_name: recipientName.trim(),
        phone: phone.trim(),
        address_detail: addressDetail.trim(),
        is_default: (addressesQuery.data?.data.length ?? 0) === 0,
      }),
    onSuccess: async (res) => {
      await queryClient.invalidateQueries({
        queryKey: ["customer", "addresses", customerUser?.id],
      });
      setSelectedAddressId(res.data.id);
      setAddingAddress(false);
      setRecipientName("");
      setPhone("");
      setAddressDetail("");
      setAddressError("");
    },
    onError: (err) => {
      setAddressError(
        checkoutErrorMessage(err, "Không thể lưu địa chỉ. Vui lòng kiểm tra thông tin và thử lại."),
      );
    },
  });

  const checkoutMutation = useMutation({
    mutationFn: () =>
      subscriptionApi.checkout({
        plan_id: plan.id,
        address_id: selectedAddressId,
        start_date: startDate,
        payment_method: "COD",
        ...(dayMeals ? { day_meals: dayMeals } : { meal_ids: selectedMeals.map(({ id }) => id) }),
        ...(dayMealOptions ? { day_meal_options: dayMealOptions } : {}),
        delivery_time_slot: deliveryTimeSlot,
      }),
    onSuccess: async (res) => {
      await queryClient.invalidateQueries({ queryKey: ["customer", "subscriptions"] });
      await queryClient.invalidateQueries({ queryKey: ["admin", "subscriptions"] });
      onSuccess(res.data);
    },
  });

  function handleSaveAddress() {
    setAddressError("");
    if (!recipientName.trim() || !phone.trim() || !addressDetail.trim()) {
      setAddressError("Nhập tên người nhận, số điện thoại và địa chỉ.");
      return;
    }
    createAddressMutation.mutate();
  }

  function handleCheckoutSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dateCheck.valid || !selectedAddressId || checkoutMutation.isPending) return;
    checkoutMutation.mutate();
  }

  const totalMeals = plan.duration_days * plan.meals_per_day;
  const addresses = addressesQuery.data?.data ?? [];

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !checkoutMutation.isPending) onClose();
      }}
    >
      <DialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] overflow-y-auto rounded-lg sm:max-w-xl">
        <DialogHeader className="text-left">
          <DialogTitle className="font-display text-xl">{plan.name}</DialogTitle>
          <DialogDescription>
            {plan.description ||
              `${plan.duration_days} ngày · ${plan.meals_per_day} bữa mỗi ngày (${totalMeals} bữa)`}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          {/* Plan summary */}
          <div className="grid grid-cols-3 gap-3 rounded-lg border border-border bg-secondary/40 p-3.5 text-sm">
            <div>
              <p className="text-xs text-muted-foreground">Thời hạn</p>
              <p className="mt-0.5 font-semibold tabular-nums">{plan.duration_days} ngày</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Số bữa</p>
              <p className="mt-0.5 font-semibold tabular-nums">
                {plan.meals_per_day}/ngày · {totalMeals} bữa
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Giá gói</p>
              <p className="mt-0.5 font-semibold tabular-nums">{vnd.format(estimatedTotalPrice)}</p>
            </div>
          </div>

          {/* Attached gifts */}
          <section aria-label="Quà tặng đi kèm" className="space-y-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <Gift className="size-4 text-primary" aria-hidden />
              Quà tặng đi kèm ({plan.gifts.length})
            </h3>
            {plan.gifts.length === 0 ? (
              <p className="text-sm text-muted-foreground">Gói này hiện không có quà tặng.</p>
            ) : (
              <ul className="divide-y divide-border rounded-lg border border-border bg-card">
                {plan.gifts.map((gift) => (
                  <li key={gift.id} className="flex items-start justify-between gap-3 p-3 text-sm">
                    <div className="min-w-0">
                      <p className="font-medium [overflow-wrap:anywhere]">{gift.gift_name}</p>
                      {gift.description && (
                        <p className="mt-0.5 text-xs text-muted-foreground [overflow-wrap:anywhere]">
                          {gift.description}
                        </p>
                      )}
                      {gift.product_name && (
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          Sản phẩm: {gift.product_name}
                        </p>
                      )}
                    </div>
                    <Badge variant="info" className="shrink-0 tabular-nums">
                      ×{gift.quantity}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-label="Tóm tắt cấu hình gói" className="space-y-3">
            <h3 className="text-sm font-semibold">Cấu hình giao hàng</h3>
            <dl className="grid gap-2 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs text-muted-foreground">Ngày bắt đầu</dt>
                <dd className="mt-0.5 font-medium tabular-nums">{formatCalendarDate(startDate)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Khung giờ giao</dt>
                <dd className="mt-0.5 font-medium">{deliveryTimeSlot}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Ngày kết thúc dự kiến</dt>
                <dd className="mt-0.5 font-medium tabular-nums">
                  {dateCheck.endDate
                    ? formatCalendarDate(dateCheck.endDate)
                    : "Chưa có ngày hợp lệ"}
                </dd>
              </div>
            </dl>
            <ul className="max-h-56 divide-y divide-border overflow-y-auto border-y border-border">
              {daySchedule?.flatMap((meals, dayIndex) =>
                meals.map((meal, index) => (
                  <li key={`${dayIndex}-${meal.id}-${index}`} className="py-2 text-sm">
                    Ngày {dayIndex + 1} · Suất {index + 1}:{" "}
                    <span className="font-medium">{meal.name}</span>
                  </li>
                )),
              )}
              {!daySchedule &&
                selectedMeals.map((meal, index) => (
                  <li key={`${meal.id}-${index}`} className="py-2 text-sm">
                    Suất {index + 1}: <span className="font-medium">{meal.name}</span>
                  </li>
                ))}
            </ul>
            {dateCheck.error && (
              <p role="alert" className="text-sm text-destructive">
                {dateCheck.error}
              </p>
            )}
          </section>

          {!hasToken || (sessionQuery.isError && !sessionQuery.isPending) ? (
            <div className="flex flex-col gap-3 rounded-lg border border-border bg-secondary/40 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-sm">
                <p className="font-semibold">Đăng nhập để đăng ký gói</p>
                <p className="mt-0.5 text-muted-foreground">
                  Đăng nhập bằng tài khoản khách hàng để chọn địa chỉ và hoàn tất đăng ký.
                </p>
              </div>
              <Button asChild className="min-h-11 shrink-0">
                <Link to="/login">Đăng nhập</Link>
              </Button>
            </div>
          ) : sessionQuery.isPending ? (
            <p role="status" className="text-sm text-muted-foreground">
              Đang kiểm tra tài khoản…
            </p>
          ) : sessionQuery.data?.data.role === "ADMIN" ? (
            <Alert variant="info" role="note">
              <AlertDescription>
                Bạn đang đăng nhập bằng tài khoản quản trị. Cần tài khoản khách hàng để đăng ký gói;
                quản lý gói tại{" "}
                <Link to="/admin" className="font-semibold underline">
                  Quản trị Bếp Fit
                </Link>
                .
              </AlertDescription>
            </Alert>
          ) : (
            <form
              id="subscription-checkout-form"
              onSubmit={handleCheckoutSubmit}
              className="space-y-4"
            >
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label htmlFor={addressSelectId}>Địa chỉ nhận hàng</Label>
                  {!addingAddress && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-8 gap-1 text-xs"
                      onClick={() => setAddingAddress(true)}
                    >
                      <Plus className="size-3.5" aria-hidden />
                      Thêm địa chỉ mới
                    </Button>
                  )}
                </div>

                {addressesQuery.isPending ? (
                  <p role="status" className="text-sm text-muted-foreground">
                    Đang tải địa chỉ đã lưu…
                  </p>
                ) : addresses.length > 0 && !addingAddress ? (
                  <Select value={selectedAddressId} onValueChange={setSelectedAddressId}>
                    <SelectTrigger id={addressSelectId} className="h-11 w-full">
                      <SelectValue placeholder="Chọn địa chỉ nhận hàng" />
                    </SelectTrigger>
                    <SelectContent>
                      {addresses.map((addr) => (
                        <SelectItem key={addr.id} value={addr.id} className="min-h-11">
                          {addr.recipient_name} ({addr.phone}) — {addr.address_detail}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : !addingAddress ? (
                  <div className="rounded-lg border border-border bg-secondary/30 p-3.5 text-sm">
                    <p className="text-muted-foreground">Bạn chưa lưu địa chỉ nhận hàng.</p>
                    <Button
                      type="button"
                      variant="outline"
                      className="mt-2 min-h-11"
                      onClick={() => setAddingAddress(true)}
                    >
                      Thêm địa chỉ nhận hàng
                    </Button>
                  </div>
                ) : null}
              </div>

              {addingAddress && (
                <div className="space-y-3 rounded-lg border border-border bg-secondary/30 p-4">
                  <p className="text-sm font-semibold">Địa chỉ nhận hàng mới</p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="new-addr-recipient">Tên người nhận</Label>
                      <Input
                        id="new-addr-recipient"
                        value={recipientName}
                        onChange={(e) => setRecipientName(e.target.value)}
                        className="h-11"
                        maxLength={150}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="new-addr-phone">Số điện thoại</Label>
                      <Input
                        id="new-addr-phone"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        className="h-11"
                        maxLength={20}
                      />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="new-addr-detail">Địa chỉ chi tiết</Label>
                    <Textarea
                      id="new-addr-detail"
                      rows={2}
                      value={addressDetail}
                      onChange={(e) => setAddressDetail(e.target.value)}
                    />
                  </div>
                  {addressError && (
                    <p role="alert" className="text-sm text-destructive">
                      {addressError}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      className="min-h-11"
                      disabled={createAddressMutation.isPending}
                      onClick={handleSaveAddress}
                    >
                      {createAddressMutation.isPending ? "Đang lưu…" : "Lưu địa chỉ"}
                    </Button>
                    {addresses.length > 0 && (
                      <Button
                        type="button"
                        variant="outline"
                        className="min-h-11"
                        disabled={createAddressMutation.isPending}
                        onClick={() => {
                          setAddingAddress(false);
                          setAddressError("");
                        }}
                      >
                        Hủy
                      </Button>
                    )}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between rounded-lg border border-border bg-secondary/40 px-3.5 py-3 text-sm">
                <div>
                  <p className="font-medium">Phương thức thanh toán</p>
                  <p className="text-xs text-muted-foreground">Thanh toán khi nhận hàng (COD)</p>
                </div>
                <Badge variant="outline">COD</Badge>
              </div>

              {checkoutMutation.isError && (
                <Alert variant="destructive">
                  <AlertDescription>
                    {checkoutErrorMessage(
                      checkoutMutation.error,
                      "Không thể hoàn tất đăng ký. Vui lòng thử lại.",
                    )}
                  </AlertDescription>
                </Alert>
              )}
            </form>
          )}
        </div>

        <DialogFooter className="gap-2 sm:space-x-0">
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            disabled={checkoutMutation.isPending}
            onClick={onClose}
          >
            Đóng
          </Button>
          {customerUser && (
            <Button
              type="submit"
              form="subscription-checkout-form"
              className="min-h-11"
              disabled={
                !dateCheck.valid ||
                !selectedAddressId ||
                addingAddress ||
                checkoutMutation.isPending
              }
            >
              {checkoutMutation.isPending
                ? "Đang gửi…"
                : `Xác nhận đăng ký · ${vnd.format(estimatedTotalPrice)}`}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function SubscriptionPlans() {
  const [selectedPlanId, setSelectedPlanId] = useState<string>("");
  const [checkoutPlan, setCheckoutPlan] = useState<SubscriptionPlan | null>(null);
  const [recentSubscription, setRecentSubscription] = useState<CustomerSubscription | null>(null);
  const [selectedMealIds, setSelectedMealIds] = useState<string[]>([]);
  const [dayMealOptionIds, setDayMealOptionIds] = useState<string[][][]>([]);
  const [mealAllocation, setMealAllocation] = useState<Record<string, number[]>>({});
  const [selectionMode, setSelectionMode] = useState<"quick" | "daily">("quick");
  const [dayMealIds, setDayMealIds] = useState<string[][]>([]);
  const [sampleDay, setSampleDay] = useState(0);
  const [finalizedDays, setFinalizedDays] = useState<Set<number>>(() => new Set());
  const [hasUserSelectedPlan, setHasUserSelectedPlan] = useState(false);
  const [hasAccessToken, setHasAccessToken] = useState(false);
  const [autoMealMessage, setAutoMealMessage] = useState("");
  const [tokenChecked, setTokenChecked] = useState(false);
  const [startDate, setStartDate] = useState("");
  const [deliveryTimeSlot, setDeliveryTimeSlot] = useState<DeliveryTimeSlot>(deliverySlots[0]);

  const plansQuery = useQuery({
    queryKey: ["public", "subscription-plans"],
    queryFn: ({ signal }) => subscriptionApi.listPublicPlans(signal),
    retry: false,
    refetchOnWindowFocus: false,
  });

  const nutritionQuery = useQuery({
    queryKey: ["nutrition-profile"],
    queryFn: ({ signal }) => nutritionApi.getProfile(signal),
    enabled: hasAccessToken,
    retry: false,
    refetchOnWindowFocus: false,
  });
  useEffect(() => {
    const syncToken = () => setHasAccessToken(Boolean(sessionStorage.getItem(ACCESS_TOKEN_KEY)));
    syncToken();
    setTokenChecked(true);
    window.addEventListener("fitkitchen:session-change", syncToken);
    window.addEventListener("fitkitchen:session-invalid", syncToken);
    return () => {
      window.removeEventListener("fitkitchen:session-change", syncToken);
      window.removeEventListener("fitkitchen:session-invalid", syncToken);
    };
  }, []);

  const plans = plansQuery.data?.data ?? emptyPlans;
  const nutrition = nutritionQuery.data?.data ?? null;
  const checkoutWindow = plansQuery.data?.checkout_window ?? defaultCheckoutWindow();
  const recommendThreeMeals = Boolean(
    nutrition &&
    (nutrition.targets.target_calories >= 1900 ||
      (nutrition.intake !== null &&
        (nutrition.intake.calories < nutrition.targets.target_calories * 0.65 ||
          nutrition.intake.carbs_g < nutrition.targets.macros.carbs_g * 0.65))),
  );

  useEffect(() => {
    if (plans.length === 0) return;
    if (!selectedPlanId || !plans.some((p) => p.id === selectedPlanId)) {
      const preferredByGoal = nutrition
        ? plans.find((plan) => planMatchesGoal(plan, nutrition.goal_type))
        : undefined;
      const preferred = preferredByGoal ?? plans.find((p) => p.duration_days === 30) ?? plans[0];
      if (preferred) setSelectedPlanId(preferred.id);
    }
  }, [plans, selectedPlanId, nutrition]);

  useEffect(() => {
    if (!nutrition || hasUserSelectedPlan) return;
    const hasStrongIntakeDeficit = Boolean(
      nutrition.intake &&
      (nutrition.intake.calories < nutrition.targets.target_calories * 0.65 ||
        nutrition.intake.carbs_g < nutrition.targets.macros.carbs_g * 0.65),
    );
    const preferredMealCount =
      nutrition.targets.target_calories >= 1900 || hasStrongIntakeDeficit ? 3 : 2;
    const preferredGoalPlans = plans.filter((plan) => planMatchesGoal(plan, nutrition.goal_type));
    const preferred =
      preferredGoalPlans.find((plan) => plan.meals_per_day === preferredMealCount) ??
      plans.find((plan) => plan.meals_per_day === preferredMealCount) ??
      preferredGoalPlans[0] ??
      plans[0];
    if (preferred && selectedPlanId !== preferred.id) setSelectedPlanId(preferred.id);
  }, [plans, nutrition, hasUserSelectedPlan, selectedPlanId]);

  const activePlan = plans.find((p) => p.id === selectedPlanId) ?? plans[0] ?? null;
  const sameDurationThreeMealPlan = activePlan
    ? plans.find(
      (plan) => plan.duration_days === activePlan.duration_days && plan.meals_per_day === 3,
    )
    : undefined;
  const mealsQuery = useQuery({
    queryKey: ["public", "subscription-meals"],
    queryFn: ({ signal }) => menuApi.listMeals({}, 1, signal, 100),
    enabled: Boolean(activePlan),
    retry: false,
  });
  const availableMeals = mealsQuery.data?.data ?? emptyMeals;
  const currentScheduleIds = activePlan
    ? selectionMode === "daily"
      ? dayMealIds
      : Array.from({ length: activePlan.duration_days }, () => selectedMealIds)
    : [];
  const currentScheduleOptions = activePlan
    ? selectionMode === "daily"
      ? dayMealOptionIds
      : Array.from({ length: activePlan.duration_days }, () => dayMealOptionIds[0] ?? [])
    : [];
  const selectedScheduleMealIds = [...new Set(currentScheduleIds.flat().filter(Boolean))];
  const allOptionQueries = useQueries({
    queries: selectedScheduleMealIds.map((mealId) => ({
      queryKey: ["public", "meal-options", mealId],
      queryFn: ({ signal }: { signal: AbortSignal }) => catalogApi.listPublicOptions(mealId, signal),
      enabled: Boolean(mealId),
      retry: false,
    })),
  });
  const allOptionsByMeal = new Map(
    selectedScheduleMealIds.map((mealId, index) => [
      mealId,
      allOptionQueries[index]?.data?.data ?? [],
    ]),
  );
  const preparedDaySchedule = currentScheduleIds.map((day, dayIndex) =>
    day
      .map((mealId, slotIndex) => {
        const meal = availableMeals.find((item) => item.id === mealId);
        if (!meal) return null;
        const selectedOptions = (currentScheduleOptions[dayIndex]?.[slotIndex] ?? [])
          .map((id) => allOptionsByMeal.get(mealId)?.find((option) => option.id === id))
          .filter((option): option is MealOption => Boolean(option));
        const adjustments = selectedOptions.reduce(
          (sum, option) => ({
            price: sum.price + option.price_adjustment,
            calories: sum.calories + option.calories_adjustment,
            protein_g: sum.protein_g + option.protein_g_adjustment,
            carbs_g: sum.carbs_g + option.carbs_g_adjustment,
            fat_g: sum.fat_g + option.fat_g_adjustment,
          }),
          { price: 0, calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0 },
        );
        return {
          ...meal,
          price: Math.max(0, meal.price + adjustments.price),
          calories: Math.max(0, meal.calories + adjustments.calories),
          protein_g: Math.max(0, meal.protein_g + adjustments.protein_g),
          carbs_g: Math.max(0, meal.carbs_g + adjustments.carbs_g),
          fat_g: Math.max(0, meal.fat_g + adjustments.fat_g),
          customizations: selectedOptions.map((option) => ({
            option_id: option.id,
            name: option.name,
            price_adjustment: option.price_adjustment,
            calories_adjustment: option.calories_adjustment,
            protein_g_adjustment: option.protein_g_adjustment,
            carbs_g_adjustment: option.carbs_g_adjustment,
            fat_g_adjustment: option.fat_g_adjustment,
          })),
          slot_number: slotIndex + 1,
        };
      })
      .filter((meal): meal is NonNullable<typeof meal> => Boolean(meal)),
  );
  const customizationSurcharge = currentScheduleOptions.flat(2).reduce((sum, optionId) => {
    for (const options of allOptionsByMeal.values()) {
      const option = options.find((item) => item.id === optionId);
      if (option) return sum + option.price_adjustment;
    }
    return sum;
  }, 0);

  useEffect(() => {
    if (!plansQuery.data || startDate) return;
    setStartDate(plansQuery.data.checkout_window.earliest_start_date);
  }, [plansQuery.data, startDate]);

  useEffect(() => {
    if (!activePlan || availableMeals.length === 0) return;
    setSelectedMealIds((current) => {
      const next = Array.from({ length: activePlan.meals_per_day }, (_, index) => {
        const existing = current[index];
        if (existing && availableMeals.some((meal) => meal.id === existing)) return existing;
        return "";
      });
      return next.length === current.length &&
        next.every((mealId, index) => mealId === current[index])
        ? current
        : next;
    });
  }, [activePlan, availableMeals]);

  useEffect(() => {
    if (!activePlan) return;
    setDayMealIds((current) =>
      Array.from({ length: activePlan.duration_days }, (_, day) =>
        Array.from(
          { length: activePlan.meals_per_day },
          (_, slot) => current[day]?.[slot] ?? selectedMealIds[slot] ?? "",
        ),
      ),
    );
    setDayMealOptionIds((current) =>
      Array.from({ length: activePlan.duration_days }, (_, day) =>
        Array.from({ length: activePlan.meals_per_day }, (_, slot) => current[day]?.[slot] ?? []),
      ),
    );
    setSampleDay((day) => Math.min(day, activePlan.duration_days - 1));
  }, [activePlan, selectedMealIds]);

  const selectedMeals = selectedMealIds
    .map((id) => availableMeals.find((meal) => meal.id === id))
    .filter((meal): meal is Meal => Boolean(meal));
  const nutritionMeals =
    selectionMode === "daily"
      ? (preparedDaySchedule[sampleDay] ?? [])
      : (preparedDaySchedule[0] ?? []);
  const hasCompleteSelection = Boolean(
    activePlan &&
    (selectionMode === "quick"
      ? selectedMeals.length === activePlan.meals_per_day
      : dayMealIds.length === activePlan.duration_days &&
      dayMealIds.every((day) => day.every(Boolean))),
  );
  const dailyMealTotals = nutritionMeals.reduce(
    (total, meal) => ({
      calories: total.calories + meal.calories,
      protein_g: total.protein_g + meal.protein_g,
      carbs_g: total.carbs_g + meal.carbs_g,
      fat_g: total.fat_g + meal.fat_g,
    }),
    { calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0 },
  );
  const goalComparisons = nutrition
    ? [
      {
        label: "Năng lượng",
        value: dailyMealTotals.calories,
        target: nutrition.targets.target_calories,
        unit: "kcal",
      },
      {
        label: "Đạm",
        value: dailyMealTotals.protein_g,
        target: nutrition.targets.macros.protein_g,
        unit: "g",
      },
      {
        label: "Tinh bột",
        value: dailyMealTotals.carbs_g,
        target: nutrition.targets.macros.carbs_g,
        unit: "g",
      },
      {
        label: "Chất béo",
        value: dailyMealTotals.fat_g,
        target: nutrition.targets.macros.fat_g,
        unit: "g",
      },
    ]
    : [];
  const calorieCoverage = nutrition?.targets.target_calories
    ? (dailyMealTotals.calories / nutrition.targets.target_calories) * 100
    : 0;
  const calorieGap = nutrition
    ? Math.max(0, nutrition.targets.target_calories - dailyMealTotals.calories)
    : 0;
  const recommendationMutation = useMutation({
    mutationFn: () =>
      nutritionApi.recommendMealPlan({
        meals_per_day: activePlan?.meals_per_day as 2 | 3,
        duration_days: activePlan?.duration_days as 7 | 30,
        allocation: Object.fromEntries(
          Object.entries(mealAllocation).map(([key, values]) => [
            key,
            values.map((value) => value / 100),
          ]),
        ),
      }),
    onSuccess: (response) => {
      const recommendation = response.data;
      if (recommendation.status === "NO_MATCH") {
        setAutoMealMessage(recommendation.reason ?? "Không tìm được thực đơn phù hợp.");
        return;
      }
      const mealsByDay = recommendation.days.map((day) => day.meals.map((meal) => meal.meal_id));
      const optionsByDay = recommendation.days.map((day) =>
        day.meals.map((meal) => meal.customizations.map((option) => option.option_id)),
      );
      setDayMealIds(mealsByDay);
      setDayMealOptionIds(optionsByDay);
      setSelectedMealIds(mealsByDay[0] ?? []);
      setFinalizedDays(new Set(Array.from({ length: recommendation.days.length }, (_, day) => day)));
      setSelectionMode("daily");
      setAutoMealMessage(
        `${recommendation.status === "GOOD_MATCH" ? "Thực đơn phù hợp" : "Thực đơn gần mục tiêu nhất"}. ${recommendation.days[0]?.reason ?? ""}`,
      );
    },
    onError: (error) =>
      setAutoMealMessage(
        error instanceof Error ? error.message : "Không thể tạo gợi ý thực đơn. Vui lòng thử lại.",
      ),
  });
  const autoChooseMeals = () => recommendationMutation.mutate();

  function updateAllocation(field: string, slot: number, value: number) {
    if (!activePlan) return;
    const count = activePlan.meals_per_day;
    const current =
      mealAllocation[field]?.length === count ? mealAllocation[field]! : Array(count).fill(100 / count);
    const next = current.map((share, index) =>
      index === slot ? Math.min(100, Math.max(0, value)) : share,
    );
    const changed = next[slot] ?? 0;
    const restTotal = next.reduce((sum, share, index) => (index === slot ? sum : sum + share), 0);
    const rest = 100 - changed;
    for (let index = 0; index < count; index += 1) {
      if (index !== slot)
        next[index] = restTotal > 0 ? (next[index]! / restTotal) * rest : rest / (count - 1);
    }
    setMealAllocation((currentAllocation) => ({ ...currentAllocation, [field]: next }));
  }
  const plannedEndDate = activePlan ? computeEndDate(startDate, activePlan.duration_days) : null;
  const startDateAllowed =
    startDate >= checkoutWindow.earliest_start_date &&
    startDate <= checkoutWindow.latest_start_date;

  return (
    <section
      id="plans"
      aria-labelledby="subscription-plans-heading"
      className="border-y border-border bg-secondary/60"
    >
      <div className="mx-auto max-w-[1440px] px-5 py-16 sm:px-8 sm:py-20 lg:px-12">
        <div className="mx-auto w-full max-w-5xl">
          {nutritionQuery.isPending && hasAccessToken && (
            <p role="status" className="mb-5 text-sm text-muted-foreground">
              Đang tải chỉ tiêu dinh dưỡng…
            </p>
          )}
          {nutrition && (
            <aside
              className="mb-6 rounded-lg border border-border bg-card p-4 text-card-foreground sm:p-5"
              aria-label="Chỉ tiêu dinh dưỡng hiện tại"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold">Chỉ tiêu dinh dưỡng hiện tại</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Mục tiêu{" "}
                    {nutrition.goal_type === "CUT"
                      ? "Giảm mỡ"
                      : nutrition.goal_type === "BULK"
                        ? "Tăng cơ"
                        : "Duy trì"}
                    {" · "}
                    <strong className="text-foreground">
                      {planNumber.format(nutrition.targets.target_calories)} kcal/ngày
                    </strong>
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Đạm {planNumber.format(nutrition.targets.macros.protein_g)} g · Tinh bột{" "}
                    {planNumber.format(nutrition.targets.macros.carbs_g)} g · Chất béo{" "}
                    {planNumber.format(nutrition.targets.macros.fat_g)} g
                  </p>
                </div>
                <Button asChild variant="outline" className="min-h-11 shrink-0">
                  <Link to="/nutrition">Sửa chỉ tiêu</Link>
                </Button>
              </div>
              {activePlan?.meals_per_day === 2 &&
                recommendThreeMeals &&
                sameDurationThreeMealPlan && (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
                    <p className="text-sm text-muted-foreground">
                      Chỉ tiêu ngày cao hoặc đang thiếu nhiều? Bạn có thể chọn gói 3 bữa/ngày để đủ
                      năng lượng hơn.
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-11"
                      onClick={() => {
                        setHasUserSelectedPlan(true);
                        setSelectedPlanId(sameDurationThreeMealPlan.id);
                        setAutoMealMessage("");
                      }}
                    >
                      Chọn gói 3 bữa/ngày
                    </Button>
                  </div>
                )}
            </aside>
          )}
          {tokenChecked &&
            (!hasAccessToken || !nutritionQuery.isPending) &&
            !nutritionQuery.isError &&
            !nutrition && (
              <aside className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-4 text-sm text-card-foreground sm:p-5">
                <p>
                  Thiết lập chỉ tiêu ở Nutrition để tìm gói ăn và thực đơn phù hợp macro của bạn.
                </p>
                <Button asChild variant="outline" className="min-h-11 shrink-0">
                  <Link to="/nutrition">Thiết lập chỉ tiêu</Link>
                </Button>
              </aside>
            )}
          {nutritionQuery.isError && (
            <aside className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-4 text-sm text-card-foreground">
              <p>Chưa tải được chỉ tiêu dinh dưỡng của bạn.</p>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11"
                  disabled={nutritionQuery.isFetching}
                  onClick={() => void nutritionQuery.refetch()}
                >
                  Thử lại
                </Button>
                <Button asChild variant="outline" className="min-h-11">
                  <Link to="/nutrition">Mở Nutrition</Link>
                </Button>
              </div>
            </aside>
          )}
          <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.14em] text-primary">
            <Sparkles className="size-4" aria-hidden /> Bếp Fit · Gói ăn theo lịch
          </p>
          <h2
            id="subscription-plans-heading"
            className="mt-3 max-w-lg font-display text-4xl font-bold leading-tight sm:text-5xl"
          >
            Chọn gói ăn phù hợp lịch trình
          </h2>
          <p className="mt-4 max-w-lg leading-relaxed text-muted-foreground">
            Chọn gói 7 hoặc 30 ngày, cấu hình món ăn, ngày bắt đầu và khung giờ giao trước khi đăng
            ký.
          </p>

          {recentSubscription && (
            <Alert variant="success" role="status" className="mt-5">
              <AlertDescription>
                Đã đăng ký gói <strong>{recentSubscription.plan_name}</strong> từ{" "}
                <strong>{formatCalendarDate(recentSubscription.start_date)}</strong> đến{" "}
                <strong>{formatCalendarDate(recentSubscription.end_date)}</strong>, giao{" "}
                {recentSubscription.delivery_time_slot ?? "theo khung giờ đã chọn"} (
                {vnd.format(recentSubscription.total_amount)} · {recentSubscription.payment_method}
                ).{" "}
                <Link to="/dashboard" className="font-semibold underline">
                  Xem gói đã đăng ký
                </Link>
              </AlertDescription>
            </Alert>
          )}

          {plansQuery.isError && (
            <Alert variant="destructive" className="mt-5">
              <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                <span>Không thể tải danh sách gói ăn.</span>
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11"
                  disabled={plansQuery.isFetching}
                  onClick={() => void plansQuery.refetch()}
                >
                  Thử lại
                </Button>
              </AlertDescription>
            </Alert>
          )}

          {plansQuery.isPending ? (
            <div
              role="status"
              className="mt-7 flex min-h-40 items-center gap-2 text-sm text-muted-foreground"
            >
              <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden />
              Đang tải danh sách gói ăn…
            </div>
          ) : plans.length === 0 ? (
            <p role="status" className="mt-7 text-sm text-muted-foreground">
              Hiện chưa có gói 7 ngày hoặc 30 ngày được mở đăng ký.
            </p>
          ) : (
            <>
              <div
                className="mt-7 grid gap-4 sm:grid-cols-2"
                role="group"
                aria-label="Các gói ăn đang mở đăng ký"
              >
                {plans.map((plan) => {
                  const selected = activePlan?.id === plan.id;
                  const totalMeals = plan.duration_days * plan.meals_per_day;
                  return (
                    <button
                      key={plan.id}
                      type="button"
                      onClick={() => {
                        setSelectedPlanId(plan.id);
                        setHasUserSelectedPlan(true);
                        setCheckoutPlan(null);
                      }}
                      aria-pressed={selected}
                      className={`relative flex min-h-44 flex-col justify-between rounded-lg border p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${selected
                          ? "border-primary bg-background"
                          : "border-border bg-card/70 hover:bg-background"
                        }`}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-base font-semibold [overflow-wrap:anywhere]">
                            {plan.name}
                          </span>
                          <div className="flex flex-wrap justify-end gap-1.5">
                            {nutrition && planMatchesGoal(plan, nutrition.goal_type) && (
                              <Badge variant="info">Phù hợp mục tiêu</Badge>
                            )}
                            <Badge variant={plan.duration_days >= 30 ? "info" : "secondary"}>
                              {plan.duration_days} ngày
                            </Badge>
                          </div>
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {plan.meals_per_day} bữa/ngày · {totalMeals} bữa
                        </p>
                        {plan.description && (
                          <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                            {plan.description}
                          </p>
                        )}
                      </div>

                      <div className="mt-4 border-t border-border pt-3">
                        <span className="block font-display text-2xl font-bold tabular-nums">
                          {vnd.format(plan.price)}
                        </span>
                        <span className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                          <Gift className="size-3.5 shrink-0 text-primary" aria-hidden />
                          {plan.gifts.length > 0
                            ? `${plan.gifts.length} quà tặng: ${plan.gifts.map((g) => `${g.gift_name} (×${g.quantity})`).join(", ")}`
                            : "Gói giao món theo lịch"}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>

              {activePlan && (
                <div className="mt-5 rounded-lg border border-border bg-card p-5 text-card-foreground">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="font-display text-lg font-bold">{activePlan.name}</h3>
                      <p className="mt-1 text-sm text-muted-foreground">
                        {activePlan.description ||
                          `${activePlan.duration_days} ngày · ${activePlan.meals_per_day} bữa/ngày`}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-display text-2xl font-bold tabular-nums">
                        {vnd.format(activePlan.price)}
                      </p>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {vnd.format(
                          Math.round(
                            activePlan.price /
                            (activePlan.duration_days * activePlan.meals_per_day),
                          ),
                        )}{" "}
                        / bữa
                      </p>
                    </div>
                  </div>

                  <dl className="mt-4 grid grid-cols-2 gap-3 border-y border-border py-3 text-sm sm:grid-cols-3">
                    <div>
                      <dt className="text-xs text-muted-foreground">Thời hạn</dt>
                      <dd className="mt-0.5 flex items-center gap-1.5 font-semibold tabular-nums">
                        <CalendarDays className="size-4 text-muted-foreground" aria-hidden />
                        {activePlan.duration_days} ngày
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">Số bữa mỗi ngày</dt>
                      <dd className="mt-0.5 flex items-center gap-1.5 font-semibold tabular-nums">
                        <UtensilsCrossed className="size-4 text-muted-foreground" aria-hidden />
                        {activePlan.meals_per_day} bữa/ngày (
                        {activePlan.duration_days * activePlan.meals_per_day} bữa)
                      </dd>
                    </div>
                    <div className="col-span-2 sm:col-span-1">
                      <dt className="text-xs text-muted-foreground">Tổng số bữa</dt>
                      <dd className="mt-0.5 font-semibold tabular-nums">
                        {activePlan.duration_days * activePlan.meals_per_day} bữa trong gói
                      </dd>
                    </div>
                  </dl>

                  <section aria-labelledby="plan-meal-selection" className="mt-4 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h4 id="plan-meal-selection" className="font-semibold">
                          Chọn món trong gói
                        </h4>
                        <p className="mt-1 text-sm text-muted-foreground">
                          Thực đơn đã chọn sẽ áp dụng cho từng ngày giao. Dùng danh sách bên dưới để
                          đổi món.
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        className="min-h-11 shrink-0"
                        disabled={
                          !nutrition ||
                          !activePlan ||
                          ![2, 3].includes(activePlan.meals_per_day) ||
                          availableMeals.length < activePlan.meals_per_day ||
                          recommendationMutation.isPending
                        }
                        onClick={autoChooseMeals}
                      >
                        {recommendationMutation.isPending
                          ? "Đang ghép thực đơn…"
                          : "Tự động chọn món theo chỉ tiêu"}
                      </Button>
                    </div>
                    {autoMealMessage && (
                      <p role="status" className="text-sm text-muted-foreground">
                        {autoMealMessage}
                      </p>
                    )}
                    {!nutrition && (
                      <p className="text-xs text-muted-foreground">
                        Thiết lập chỉ tiêu tại{" "}
                        <Link to="/nutrition" className="font-medium underline">
                          Nutrition
                        </Link>{" "}
                        để dùng gợi ý tự động.
                      </p>
                    )}
                    {activePlan && (
                      <fieldset className="space-y-3 rounded-md border border-border p-3">
                        <legend className="px-1 text-sm font-semibold">
                          Phân bổ chỉ tiêu mỗi bữa
                        </legend>
                        {(
                          [
                            ["calories", "Năng lượng"],
                            ["protein_g", "Đạm"],
                            ["carbs_g", "Tinh bột"],
                            ["fat_g", "Chất béo"],
                          ] as const
                        ).map(([field, label]) => {
                          const shares =
                            mealAllocation[field] ??
                            Array(activePlan.meals_per_day).fill(100 / activePlan.meals_per_day);
                          return (
                            <div
                              key={field}
                              className="grid gap-2 sm:grid-cols-[100px_1fr] sm:items-center"
                            >
                              <span className="text-sm text-muted-foreground">{label}</span>
                              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                                {shares.map((share, slot) => (
                                  <Label
                                    key={`${field}-${slot}`}
                                    className="flex items-center gap-2 text-xs font-normal"
                                  >
                                    <span className="shrink-0">Bữa {slot + 1}</span>
                                    <Input
                                      type="number"
                                      min="0"
                                      max="100"
                                      step="5"
                                      className="h-11 min-w-0"
                                      aria-label={`${label}, tỷ lệ bữa ${slot + 1}`}
                                      value={Math.round(share)}
                                      onChange={(event) =>
                                        updateAllocation(
                                          field,
                                          slot,
                                          Number(event.currentTarget.value),
                                        )
                                      }
                                    />
                                    <span>%</span>
                                  </Label>
                                ))}
                              </div>
                            </div>
                          );
                        })}
                      </fieldset>
                    )}
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant={selectionMode === "quick" ? "default" : "outline"}
                        className="min-h-11"
                        aria-pressed={selectionMode === "quick"}
                        onClick={() => setSelectionMode("quick")}
                      >
                        Chọn nhanh toàn gói
                      </Button>
                      <Button
                        type="button"
                        variant={selectionMode === "daily" ? "default" : "outline"}
                        className="min-h-11"
                        aria-pressed={selectionMode === "daily"}
                        onClick={() => {
                          setDayMealIds(
                            Array.from({ length: activePlan.duration_days }, () => [
                              ...selectedMealIds,
                            ]),
                          );
                          setDayMealOptionIds(
                            Array.from({ length: activePlan.duration_days }, () =>
                              (dayMealOptionIds[0] ?? []).map((options) => [...options]),
                            ),
                          );
                          setFinalizedDays(new Set());
                          setSelectionMode("daily");
                        }}
                      >
                        Xem / chỉnh từng ngày
                      </Button>
                    </div>
                    {mealsQuery.isPending ? (
                      <p role="status" className="text-sm text-muted-foreground">
                        Đang tải thực đơn…
                      </p>
                    ) : mealsQuery.isError ? (
                      <div className="flex flex-wrap items-center gap-3">
                        <p role="alert" className="text-sm text-destructive">
                          Không thể tải món ăn trong thực đơn.
                        </p>
                        <Button
                          type="button"
                          variant="outline"
                          className="min-h-11"
                          disabled={mealsQuery.isFetching}
                          onClick={() => void mealsQuery.refetch()}
                        >
                          Thử lại
                        </Button>
                      </div>
                    ) : availableMeals.length === 0 ? (
                      <p role="status" className="text-sm text-muted-foreground">
                        Hiện chưa có món ăn khả dụng.
                      </p>
                    ) : (
                      <div className="space-y-3">
                        {selectionMode === "daily" && (
                          <div className="flex flex-wrap items-end gap-3 rounded-md bg-secondary/50 p-3">
                            <div className="min-w-40 flex-1 space-y-1">
                              <Label htmlFor={`plan-${activePlan.id}-day`}>Chỉnh món ngày</Label>
                              <Select
                                value={String(sampleDay)}
                                onValueChange={(value) => setSampleDay(Number(value))}
                              >
                                <SelectTrigger
                                  id={`plan-${activePlan.id}-day`}
                                  className="min-h-11"
                                >
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  {Array.from({ length: activePlan.duration_days }, (_, day) => (
                                    <SelectItem key={day} value={String(day)}>
                                      Ngày {day + 1}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>
                            <Button
                              type="button"
                              variant="outline"
                              className="min-h-11"
                              onClick={() => {
                                setDayMealIds((current) =>
                                  current.map((day, dayIndex) =>
                                    finalizedDays.has(dayIndex)
                                      ? day
                                      : [...(current[sampleDay] ?? selectedMealIds)],
                                  ),
                                );
                                setDayMealOptionIds((current) =>
                                  current.map((day, dayIndex) =>
                                    finalizedDays.has(dayIndex)
                                      ? day
                                      : (current[sampleDay] ?? []).map((options) => [...options]),
                                  ),
                                );
                                setFinalizedDays(
                                  (current) =>
                                    new Set([
                                      ...current,
                                      ...Array.from(
                                        { length: activePlan.duration_days },
                                        (_, dayIndex) => dayIndex,
                                      ).filter((dayIndex) => !current.has(dayIndex)),
                                    ]),
                                );
                              }}
                            >
                              Áp dụng ngày mẫu cho ngày chưa chốt
                            </Button>
                          </div>
                        )}
                        {Array.from({ length: activePlan.meals_per_day }, (_, index) => (
                          <div key={`${activePlan.id}-meal-${index + 1}`} className="space-y-1.5">
                            <Label htmlFor={`plan-${activePlan.id}-meal-${index}`}>
                              Suất {index + 1} · Đổi món
                            </Label>
                            <Select
                              value={
                                selectionMode === "quick"
                                  ? (selectedMealIds[index] ?? "")
                                  : (dayMealIds[sampleDay]?.[index] ?? "")
                              }
                              onValueChange={(mealId) =>
                                selectionMode === "quick"
                                  ? (setSelectedMealIds((current) =>
                                    current.map((id, slot) => (slot === index ? mealId : id)),
                                  ),
                                    setDayMealOptionIds((current) =>
                                      current.map((day) =>
                                        day.map((options, slot) => (slot === index ? [] : options)),
                                      ),
                                    ))
                                  : (() => {
                                    setFinalizedDays((current) =>
                                      new Set(current).add(sampleDay),
                                    );
                                    setDayMealIds((current) =>
                                      current.map((day, dayIndex) =>
                                        dayIndex === sampleDay
                                          ? day.map((id, slot) => (slot === index ? mealId : id))
                                          : day,
                                      ),
                                    );
                                    setDayMealOptionIds((current) =>
                                      current.map((day, dayIndex) =>
                                        dayIndex === sampleDay
                                          ? day.map((options, slot) =>
                                            slot === index ? [] : options,
                                          )
                                          : day,
                                      ),
                                    );
                                  })()
                              }
                            >
                              <SelectTrigger
                                id={`plan-${activePlan.id}-meal-${index}`}
                                className="min-h-11 w-full"
                              >
                                <SelectValue placeholder="Chọn món ăn" />
                              </SelectTrigger>
                              <SelectContent>
                                {availableMeals.map((meal) => (
                                  <SelectItem key={meal.id} value={meal.id} className="min-h-11">
                                    {meal.name} · {planNumber.format(meal.calories)} kcal ·{" "}
                                    {planNumber.format(meal.protein_g)} g đạm
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            {(() => {
                              const mealId =
                                selectionMode === "quick"
                                  ? selectedMealIds[index]
                                  : dayMealIds[sampleDay]?.[index];
                              const options = mealId ? (allOptionsByMeal.get(mealId) ?? []) : [];
                              if (!options.length) return null;
                              const optionDay = selectionMode === "quick" ? 0 : sampleDay;
                              return (
                                <fieldset className="mt-2 space-y-2 rounded-md border border-border p-3">
                                  <legend className="px-1 text-xs font-semibold">
                                    Tùy chỉnh khẩu phần
                                  </legend>
                                  {options.map((option) => {
                                    const checked = (
                                      dayMealOptionIds[optionDay]?.[index] ?? []
                                    ).includes(option.id);
                                    return (
                                      <label
                                        key={option.id}
                                        className="flex min-h-11 items-center gap-2 text-sm"
                                      >
                                        <input
                                          type="checkbox"
                                          checked={checked}
                                          disabled={
                                            !checked &&
                                            (dayMealOptionIds[optionDay]?.[index]?.length ?? 0) >=
                                            3
                                          }
                                          onChange={() =>
                                            setDayMealOptionIds((current) => {
                                              const next = current.map((day) =>
                                                day.map((ids) => [...ids]),
                                              );
                                              const ids = next[optionDay]?.[index] ?? [];
                                              next[optionDay]![index] = checked
                                                ? ids.filter((id) => id !== option.id)
                                                : [...ids, option.id];
                                              return next;
                                            })
                                          }
                                        />
                                        <span className="flex-1">{option.name}</span>
                                        <span className="text-xs text-muted-foreground">
                                          {option.price_adjustment >= 0 ? "+" : ""}
                                          {vnd.format(option.price_adjustment)}
                                          {option.calories_adjustment
                                            ? ` · ${option.calories_adjustment > 0 ? "+" : ""}${option.calories_adjustment} kcal`
                                            : ""}
                                        </span>
                                      </label>
                                    );
                                  })}
                                </fieldset>
                              );
                            })()}
                          </div>
                        ))}
                      </div>
                    )}

                    <div>
                      {selectionMode === "quick" && (
                        <>
                          <p className="mb-2 text-sm font-semibold">Dinh dưỡng dự kiến mỗi ngày</p>
                          <dl className="mb-3 grid grid-cols-2 gap-3 rounded-md border border-border p-3 sm:grid-cols-4">
                            {[
                              {
                                label: "Năng lượng",
                                value: (preparedDaySchedule[0] ?? []).reduce(
                                  (sum, meal) => sum + meal.calories,
                                  0,
                                ),
                                unit: "kcal",
                              },
                              {
                                label: "Đạm",
                                value: (preparedDaySchedule[0] ?? []).reduce(
                                  (sum, meal) => sum + meal.protein_g,
                                  0,
                                ),
                                unit: "g",
                              },
                              {
                                label: "Tinh bột",
                                value: (preparedDaySchedule[0] ?? []).reduce(
                                  (sum, meal) => sum + meal.carbs_g,
                                  0,
                                ),
                                unit: "g",
                              },
                              {
                                label: "Chất béo",
                                value: (preparedDaySchedule[0] ?? []).reduce(
                                  (sum, meal) => sum + meal.fat_g,
                                  0,
                                ),
                                unit: "g",
                              },
                            ].map((item) => (
                              <div key={item.label}>
                                <dt className="text-xs text-muted-foreground">{item.label}</dt>
                                <dd className="font-semibold tabular-nums">
                                  {selectedMeals.length === activePlan.meals_per_day
                                    ? `${planNumber.format(item.value)} ${item.unit}`
                                    : "Chưa đủ món"}
                                </dd>
                              </div>
                            ))}
                          </dl>
                        </>
                      )}
                      {selectionMode === "daily" && (
                        <>
                          <p className="mb-2 text-sm font-semibold">
                            Dinh dưỡng dự kiến ngày {sampleDay + 1}
                          </p>
                          <dl className="mb-3 grid grid-cols-2 gap-3 rounded-md border border-border p-3 sm:grid-cols-4">
                            {["calories", "protein_g", "carbs_g", "fat_g"].map((field, i) => {
                              const dayMeals = preparedDaySchedule[sampleDay] ?? [];
                              const amount = dayMeals.reduce(
                                (sum, meal) => sum + (meal[field as keyof Meal] as number),
                                0,
                              );
                              return (
                                <div key={field}>
                                  <dt className="text-xs text-muted-foreground">
                                    {["Năng lượng", "Đạm", "Tinh bột", "Chất béo"][i]}
                                  </dt>
                                  <dd className="font-semibold tabular-nums">
                                    {dayMeals.length === activePlan.meals_per_day
                                      ? `${planNumber.format(amount)} ${i === 0 ? "kcal" : "g"}`
                                      : "Chưa đủ món"}
                                  </dd>
                                </div>
                              );
                            })}
                          </dl>
                          <p className="mb-2 text-xs text-muted-foreground">
                            {dayMealIds.filter((day) => day.every(Boolean)).length}/
                            {activePlan.duration_days} ngày đã đủ món.
                          </p>
                        </>
                      )}
                      <p className="text-sm font-semibold">Đối chiếu lộ trình ngày</p>
                      {nutrition ? (
                        <div className="mt-3 grid gap-x-5 gap-y-4 sm:grid-cols-2">
                          {goalComparisons.map((item) => {
                            const percent = item.target > 0 ? (item.value / item.target) * 100 : 0;
                            return (
                              <div key={item.label} className="space-y-1.5">
                                <div className="flex justify-between gap-3 text-sm">
                                  <span>{item.label}</span>
                                  <span className="tabular-nums text-muted-foreground">
                                    {nutritionMeals.length === activePlan.meals_per_day
                                      ? `${planNumber.format(item.value)} / ${planNumber.format(item.target)} ${item.unit} · ${planNumber.format(percent)}%`
                                      : "Chưa đủ món"}
                                  </span>
                                </div>
                                <Progress
                                  value={
                                    nutritionMeals.length === activePlan.meals_per_day
                                      ? Math.min(100, Math.max(0, percent))
                                      : 0
                                  }
                                  aria-label={`${item.label}: ${planNumber.format(percent)}% chỉ tiêu ngày`}
                                />
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <p className="mt-1 text-sm text-muted-foreground">
                          Thiết lập chỉ tiêu tại{" "}
                          <Link to="/nutrition" className="underline">
                            Nutrition
                          </Link>{" "}
                          để so sánh calo và macro theo ngày.
                        </p>
                      )}
                      {nutrition && nutritionMeals.length === activePlan.meals_per_day && (
                        <p className="mt-3 text-sm text-muted-foreground">
                          {activePlan.meals_per_day === 3
                            ? calorieCoverage >= 85 && calorieCoverage <= 105
                              ? `Ba bữa đạt ${planNumber.format(calorieCoverage)}% chỉ tiêu ngày, phù hợp cho lộ trình đầy đủ trong ngày.`
                              : calorieCoverage > 105
                                ? `Ba bữa vượt chỉ tiêu ngày khoảng ${planNumber.format(dailyMealTotals.calories - nutrition.targets.target_calories)} kcal; bạn có thể đổi món để cân đối hơn.`
                                : `Ba bữa đang đạt ${planNumber.format(calorieCoverage)}% chỉ tiêu ngày (còn thiếu khoảng ${planNumber.format(calorieGap)} kcal); cân nhắc đổi món giàu năng lượng hoặc tinh bột hơn.`
                            : calorieCoverage >= 65 && calorieCoverage <= 75
                              ? `Hai bữa đạt ${planNumber.format(calorieCoverage)}% chỉ tiêu ngày (trong vùng 65–75%), còn khoảng ${planNumber.format(calorieGap)} kcal cho bữa còn lại.`
                              : calorieCoverage >= 60 && calorieCoverage <= 80
                                ? `Lộ trình phù hợp cho hai bữa chính; còn khoảng ${planNumber.format(calorieGap)} kcal cho bữa sáng hoặc bữa phụ.`
                                : calorieCoverage > 100
                                  ? `Hai bữa vượt chỉ tiêu ngày khoảng ${planNumber.format(dailyMealTotals.calories - nutrition.targets.target_calories)} kcal. Bạn có thể đổi món để cân đối hơn.`
                                  : `Hai bữa đang dưới ${calorieCoverage < 60 ? "60%" : "65%"} chỉ tiêu ngày; hãy cân nhắc đổi món hoặc chọn gói 3 bữa/ngày.`}
                        </p>
                      )}
                    </div>
                  </section>

                  <section aria-labelledby="plan-delivery-config" className="mt-5 space-y-3">
                    <h4 id="plan-delivery-config" className="font-semibold">
                      Ngày bắt đầu và giờ giao
                    </h4>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label htmlFor={`plan-${activePlan.id}-start-date`}>Ngày bắt đầu</Label>
                        <Input
                          id={`plan-${activePlan.id}-start-date`}
                          type="date"
                          required
                          className="min-h-11"
                          value={startDate}
                          min={checkoutWindow.earliest_start_date}
                          max={checkoutWindow.latest_start_date}
                          onChange={(event) => setStartDate(event.target.value)}
                        />
                        <p className="text-xs text-muted-foreground">
                          Chọn ngày từ {formatCalendarDate(checkoutWindow.earliest_start_date)} đến{" "}
                          {formatCalendarDate(checkoutWindow.latest_start_date)} (1–30 ngày tới).
                        </p>
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor={`plan-${activePlan.id}-delivery-slot`}>
                          Khung giờ giao
                        </Label>
                        <Select
                          value={deliveryTimeSlot}
                          onValueChange={(value) => setDeliveryTimeSlot(value as DeliveryTimeSlot)}
                        >
                          <SelectTrigger
                            id={`plan-${activePlan.id}-delivery-slot`}
                            className="min-h-11 w-full"
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {deliverySlots.map((slot) => (
                              <SelectItem key={slot} value={slot} className="min-h-11">
                                {slot}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      Ngày kết thúc dự kiến:{" "}
                      <strong className="font-medium text-foreground">
                        {plannedEndDate
                          ? formatCalendarDate(plannedEndDate)
                          : "Chọn ngày bắt đầu hợp lệ"}
                      </strong>
                    </p>
                  </section>

                  <div className="mt-4 space-y-2">
                    <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      <Gift className="size-3.5 text-primary" aria-hidden />
                      Quà tặng đi kèm
                    </p>
                    {activePlan.gifts.length === 0 ? (
                      <p className="text-sm text-muted-foreground">Gói này chưa có quà tặng.</p>
                    ) : (
                      <ul className="grid gap-2 sm:grid-cols-2">
                        {activePlan.gifts.map((gift) => (
                          <li
                            key={gift.id}
                            className="flex items-start justify-between gap-2 rounded-md border border-border bg-secondary/40 px-3 py-2 text-sm"
                          >
                            <div className="min-w-0">
                              <p className="font-medium [overflow-wrap:anywhere]">
                                {gift.gift_name}
                              </p>
                              {gift.description && (
                                <p className="mt-0.5 text-xs text-muted-foreground [overflow-wrap:anywhere]">
                                  {gift.description}
                                </p>
                              )}
                            </div>
                            <Badge variant="info" className="shrink-0 tabular-nums">
                              ×{gift.quantity}
                            </Badge>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="mt-5 flex flex-wrap items-center gap-3">
                    <Button
                      type="button"
                      className="min-h-11 rounded-sm font-bold"
                      disabled={
                        !hasCompleteSelection ||
                        mealsQuery.isPending ||
                        mealsQuery.isError ||
                        !startDateAllowed
                      }
                      onClick={() => setCheckoutPlan(activePlan)}
                    >
                      Đăng ký gói này <ArrowRight className="size-4" aria-hidden />
                    </Button>
                    <Button asChild variant="outline" className="min-h-11 rounded-sm">
                      <Link to="/dashboard">Xem gói đã đăng ký</Link>
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        <div className="mt-10 grid grid-cols-1 border-y border-border sm:grid-cols-2 lg:grid-cols-4">
          {perks.map(({ Icon, title, note }, index) => (
            <article
              key={title}
              className={`flex gap-3 border-border py-4 sm:px-4 sm:py-5 ${index % 2 === 1 ? "sm:border-l" : ""} ${index > 0 ? "border-t" : ""} ${index >= 2 ? "sm:border-t lg:border-t-0" : "sm:border-t-0"} ${index > 0 ? "lg:border-l" : ""}`}
            >
              <span className="grid size-10 shrink-0 place-items-center bg-background text-fresh">
                <Icon className="size-5" aria-hidden />
              </span>
              <div className="min-w-0">
                <h3 className="font-semibold leading-snug">{title}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{note}</p>
              </div>
            </article>
          ))}
        </div>
        <div className="mt-4 flex items-start justify-center gap-2 text-xs text-muted-foreground">
          <CalendarClock className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
          <span>
            Ngày bắt đầu cách hôm nay từ 1–30 ngày; hệ thống ngăn đăng ký trùng lịch đang hoạt
            động.
          </span>
        </div>
      </div>

      {checkoutPlan && (
        <SubscriptionCheckoutDialog
          plan={checkoutPlan}
          window={checkoutWindow}
          startDate={startDate}
          deliveryTimeSlot={deliveryTimeSlot}
          selectedMeals={selectedMeals}
          dayMeals={
            selectionMode === "daily" ||
              currentScheduleOptions.some((day) => day.some((options) => options.length > 0))
              ? currentScheduleIds
              : undefined
          }
          daySchedule={selectionMode === "daily" ? preparedDaySchedule : undefined}
          dayMealOptions={
            currentScheduleOptions.some((day) => day.some((options) => options.length > 0))
              ? currentScheduleOptions
              : undefined
          }
          estimatedTotalPrice={(activePlan?.price ?? 0) + customizationSurcharge}
          onClose={() => setCheckoutPlan(null)}
          onSuccess={(created) => {
            setCheckoutPlan(null);
            setRecentSubscription(created);
          }}
        />
      )}
    </section>
  );
}

type LifecycleAction = "pause" | "resume" | "cancel";

function deliveryCanChange(delivery: SubscriptionTimelineDelivery) {
  const kitchenToday = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(
    new Date(),
  );
  return (
    (delivery.status === "SCHEDULED" || delivery.status === "PAUSED") &&
    delivery.delivery_date >= kitchenToday &&
    (!delivery.cutoff_at || new Date(delivery.cutoff_at).getTime() > Date.now())
  );
}

function deliveryStatusLabel(delivery: SubscriptionTimelineDelivery) {
  if (
    (delivery.status === "SCHEDULED" || delivery.status === "PAUSED") &&
    !deliveryCanChange(delivery)
  )
    return "Đã chốt bếp";
  return (
    (
      {
        SCHEDULED: "Có thể thay đổi",
        PAUSED: "Đang tạm dừng",
        LOCKED: "Đã khóa bếp",
        DELIVERED: "Đã giao",
        CANCELLED: "Đã hủy",
      } as Record<string, string>
    )[delivery.status] ?? delivery.status
  );
}

function SubscriptionLifecycleControls({
  subscription,
  deliveries,
}: {
  subscription: CustomerSubscription;
  deliveries: SubscriptionTimelineDelivery[];
}) {
  const queryClient = useQueryClient();
  const [action, setAction] = useState<LifecycleAction | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelDetail, setCancelDetail] = useState("");
  const [resumeDate, setResumeDate] = useState("");
  const [success, setSuccess] = useState("");
  const changeable = deliveries.filter(deliveryCanChange);
  const lockedOrDelivered = deliveries.filter(
    (delivery) => delivery.status === "LOCKED" || delivery.status === "DELIVERED",
  );
  const cancelReasonOptions = [
    "Thay đổi kế hoạch",
    "Không còn nhu cầu",
    "Vấn đề giao nhận",
    "Khác",
  ];
  const mutation = useMutation({
    mutationFn: () => {
      if (action === "pause")
        return subscriptionApi.pause(subscription.id, { resume_date: resumeDate || null });
      if (action === "resume")
        return subscriptionApi.resume(subscription.id, { resume_date: resumeDate || null });
      if (action === "cancel")
        return subscriptionApi.cancel(
          subscription.id,
          (cancelReason === "Khác" ? cancelDetail : cancelReason).trim(),
        );
      throw new Error("Chọn thao tác cần thực hiện.");
    },
    onSuccess: async (result) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["customer", "subscriptions"] }),
        queryClient.invalidateQueries({ queryKey: ["customer", "subscription-deliveries"] }),
      ]);
      setSuccess(
        `${result.data.changed_days} ngày giao (${result.data.changed_meals} bữa) đã được ${action === "pause" ? "tạm dừng" : action === "resume" ? "mở lại" : "hủy"}.${result.data.effective_date ? ` Hiệu lực từ ${formatCalendarDate(result.data.effective_date)}.` : ""}`,
      );
      setAction(null);
      setCancelReason("");
      setCancelDetail("");
      setResumeDate("");
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) {
        void queryClient.invalidateQueries({ queryKey: ["customer", "subscriptions"] });
        void queryClient.invalidateQueries({ queryKey: ["customer", "subscription-deliveries"] });
      }
    },
  });
  const title =
    action === "pause" ? "Tạm dừng gói" : action === "resume" ? "Tiếp tục gói" : "Hủy gói";
  const canManage =
    subscription.status === "ACTIVE" ||
    subscription.status === "PAUSED" ||
    subscription.status === "PENDING";

  return (
    <div className="space-y-3 border-y border-border py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-semibold">Lịch giao sắp tới</h4>
        {canManage && (
          <div className="flex flex-wrap gap-2">
            {subscription.status === "PAUSED" ? (
              <Button
                variant="outline"
                className="min-h-11"
                disabled={!changeable.some((d) => d.status === "PAUSED")}
                onClick={() => {
                  mutation.reset();
                  setSuccess("");
                  setAction("resume");
                }}
              >
                Tiếp tục
              </Button>
            ) : (
              <Button
                variant="outline"
                className="min-h-11"
                disabled={!changeable.some((d) => d.status === "SCHEDULED")}
                onClick={() => {
                  mutation.reset();
                  setSuccess("");
                  setAction("pause");
                }}
              >
                Tạm dừng
              </Button>
            )}
            <Button
              variant="destructive"
              className="min-h-11"
              disabled={!changeable.length}
              onClick={() => {
                mutation.reset();
                setSuccess("");
                setCancelReason("");
                setCancelDetail("");
                setAction("cancel");
              }}
            >
              Hủy gói
            </Button>
          </div>
        )}
      </div>
      {deliveries.length ? (
        <ul className="divide-y divide-border" aria-label={`Lịch giao ${subscription.plan_name}`}>
          {deliveries.map((delivery) => {
            const status = deliveryStatusLabel(delivery);
            const variant: "warning" | "success" | "destructive" | "secondary" | "info" =
              delivery.status === "LOCKED" || status === "Đã chốt bếp"
                ? "warning"
                : delivery.status === "DELIVERED"
                  ? "success"
                  : delivery.status === "CANCELLED"
                    ? "destructive"
                    : delivery.status === "PAUSED"
                      ? "secondary"
                      : "info";
            return (
              <li
                key={delivery.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
              >
                <span className="tabular-nums">
                  {formatCalendarDate(delivery.delivery_date)} · {delivery.meal_count} bữa
                </span>
                <span className="flex items-center gap-2">
                  <Badge variant={variant}>{status}</Badge>
                  {delivery.cutoff_at && deliveryCanChange(delivery) && (
                    <span className="text-xs text-muted-foreground">
                      Chốt{" "}
                      {new Intl.DateTimeFormat("vi-VN", {
                        timeZone: "Asia/Ho_Chi_Minh",
                        dateStyle: "short",
                        timeStyle: "short",
                      }).format(new Date(delivery.cutoff_at))}
                    </span>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">Không còn lịch giao sắp tới.</p>
      )}
      {success && (
        <p role="status" className="text-sm text-success">
          {success}
        </p>
      )}
      <Dialog
        open={Boolean(action)}
        onOpenChange={(open) => {
          if (!open && !mutation.isPending) setAction(null);
        }}
      >
        <DialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] overflow-y-auto rounded-lg sm:max-w-lg">
          <DialogHeader className="text-left">
            <DialogTitle className="font-display text-xl">{title}</DialogTitle>
            <DialogDescription>
              {action === "cancel"
                ? "Chỉ các ngày giao chưa chốt bếp mới được hủy. Ngày đã giao hoặc đã khóa bếp vẫn giữ nguyên."
                : action === "pause"
                  ? "Các ngày giao chưa chốt bếp sẽ tạm dừng; ngày đã khóa bếp hoặc đã giao không thay đổi."
                  : "Các ngày tạm dừng còn trước mốc chốt bếp sẽ được xếp lại từ ngày giao hợp lệ sớm nhất."}
            </DialogDescription>
          </DialogHeader>
          <dl className="grid grid-cols-2 gap-3 border-y border-border py-3 text-sm">
            <div>
              <dt className="text-muted-foreground">Ngày giao có thể thay đổi</dt>
              <dd className="font-semibold tabular-nums">
                {changeable.length} ngày ·{" "}
                {changeable.reduce((sum, item) => sum + item.meal_count, 0)} bữa
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Đã giao / khóa bếp</dt>
              <dd className="font-semibold tabular-nums">
                {lockedOrDelivered.length} ngày ·{" "}
                {lockedOrDelivered.reduce((sum, item) => sum + item.meal_count, 0)} bữa
              </dd>
            </div>
          </dl>
          {action === "cancel" && changeable[0] && (
            <p className="text-sm">
              Ngày hiệu lực hủy dự kiến:{" "}
              <strong>{formatCalendarDate(changeable[0].delivery_date)}</strong>. Mốc chốt bếp được
              kiểm tra lại trên máy chủ khi xác nhận.
            </p>
          )}
          {action === "cancel" ? (
            <div className="space-y-1.5">
              <Label htmlFor={`cancel-reason-${subscription.id}`}>Lý do hủy</Label>
              <Select value={cancelReason} onValueChange={setCancelReason}>
                <SelectTrigger id={`cancel-reason-${subscription.id}`} className="min-h-11">
                  <SelectValue placeholder="Chọn lý do" />
                </SelectTrigger>
                <SelectContent>
                  {cancelReasonOptions.map((reason) => (
                    <SelectItem key={reason} value={reason}>
                      {reason}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {cancelReason === "Khác" && (
                <Textarea
                  className="mt-2"
                  aria-label="Nhập lý do hủy"
                  maxLength={500}
                  rows={2}
                  placeholder="Nhập lý do hủy"
                  value={cancelDetail}
                  onChange={(event) => setCancelDetail(event.target.value)}
                />
              )}
            </div>
          ) : action === "pause" ? (
            <div className="space-y-1.5">
              <Label htmlFor={`resume-date-${subscription.id}`}>
                Dự kiến tiếp tục từ (không bắt buộc)
              </Label>
              <Input
                id={`resume-date-${subscription.id}`}
                type="date"
                value={resumeDate}
                onChange={(event) => setResumeDate(event.target.value)}
                className="min-h-11"
              />
            </div>
          ) : null}
          {mutation.isError && (
            <p role="alert" className="text-sm text-destructive">
              {mutation.error instanceof ApiError &&
                mutation.error.code === "KITCHEN_CUTOFF_CONFLICT"
                ? "Mốc chốt bếp vừa thay đổi; lịch đã được tải lại. Vui lòng kiểm tra các ngày còn thao tác."
                : mutation.error instanceof ApiError &&
                  mutation.error.code === "SUBSCRIPTION_STATE_CONFLICT"
                  ? "Trạng thái gói vừa thay đổi. Lịch gói đã được tải lại."
                  : mutation.error instanceof Error
                    ? mutation.error.message
                    : "Không thể cập nhật gói. Vui lòng thử lại."}
            </p>
          )}
          <DialogFooter className="gap-2 sm:space-x-0">
            <Button
              variant="outline"
              className="min-h-11"
              disabled={mutation.isPending}
              onClick={() => setAction(null)}
            >
              Quay lại
            </Button>
            <Button
              variant={action === "cancel" ? "destructive" : "default"}
              className="min-h-11"
              disabled={
                mutation.isPending ||
                changeable.length === 0 ||
                (action === "cancel" &&
                  !(cancelReason === "Khác" ? cancelDetail : cancelReason).trim())
              }
              onClick={() => mutation.mutate()}
            >
              {mutation.isPending ? "Đang cập nhật…" : `Xác nhận ${title.toLocaleLowerCase("vi")}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function CustomerSubscriptionsPanel() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["customer", "subscriptions"],
    queryFn: ({ signal }) => subscriptionApi.listMySubscriptions(signal),
    retry: false,
  });
  const [swapSubscriptionId, setSwapSubscriptionId] = useState<string | null>(null);
  const [selectedDeliveryId, setSelectedDeliveryId] = useState("");
  const [selectedSlotNumber, setSelectedSlotNumber] = useState("");
  const [replacementMealId, setReplacementMealId] = useState("");
  const [swapReason, setSwapReason] = useState("");
  const [swapSuccess, setSwapSuccess] = useState("");
  const deliveriesQuery = useQuery({
    queryKey: ["customer", "subscription-deliveries", swapSubscriptionId],
    queryFn: ({ signal }) => subscriptionApi.listMyDeliveries(swapSubscriptionId!, signal),
    enabled: Boolean(swapSubscriptionId),
    retry: false,
  });
  const mealsQuery = useQuery({
    queryKey: ["public", "subscription-meals"],
    queryFn: ({ signal }) => menuApi.listMeals({}, 1, signal, 100),
    enabled: Boolean(swapSubscriptionId),
    retry: false,
  });
  const deliveries = deliveriesQuery.data?.data.filter(deliveryCanChange) ?? [];
  const selectedDelivery = deliveries.find((delivery) => delivery.id === selectedDeliveryId);
  const selectedSlot = selectedDelivery?.meals.find(
    (meal) => String(meal.slot_number) === selectedSlotNumber,
  );
  const replacementMeals = (mealsQuery.data?.data ?? []).filter(
    (meal) => meal.id !== selectedSlot?.meal_id,
  );

  useEffect(() => {
    if (!swapSubscriptionId || !deliveriesQuery.data) return;
    const firstDelivery = deliveriesQuery.data.data[0];
    if (
      !selectedDeliveryId ||
      !deliveriesQuery.data.data.some((delivery) => delivery.id === selectedDeliveryId)
    ) {
      setSelectedDeliveryId(firstDelivery?.id ?? "");
      setSelectedSlotNumber("");
      setReplacementMealId("");
    }
  }, [swapSubscriptionId, deliveriesQuery.data, selectedDeliveryId]);

  const swapMutation = useMutation({
    mutationFn: () =>
      subscriptionApi.requestMealSwap(swapSubscriptionId!, selectedDeliveryId, {
        slot_number: Number(selectedSlotNumber),
        replacement_meal_id: replacementMealId,
        reason: swapReason.trim(),
      }),
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({
        queryKey: ["customer", "subscription-deliveries", swapSubscriptionId],
      });
      setSwapSuccess(
        `Đã gửi yêu cầu đổi suất ${result.data.slot_number} ngày ${formatCalendarDate(result.data.delivery_date)} sang ${result.data.replacement_meal_name}.`,
      );
      setSwapSubscriptionId(null);
      setSelectedDeliveryId("");
      setSelectedSlotNumber("");
      setReplacementMealId("");
      setSwapReason("");
    },
  });

  function openSwap(subscriptionId: string) {
    setSwapSuccess("");
    setSelectedDeliveryId("");
    setSelectedSlotNumber("");
    setReplacementMealId("");
    setSwapReason("");
    swapMutation.reset();
    setSwapSubscriptionId(subscriptionId);
  }

  return (
    <section
      aria-labelledby="customer-subscriptions-heading"
      className="mt-8 rounded-lg border border-border bg-card p-5 text-card-foreground sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="customer-subscriptions-heading" className="font-display text-2xl font-bold">
            Gói ăn của bạn
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Theo dõi các gói 7 và 30 ngày đã đăng ký, lịch giao và quà tặng đi kèm.
          </p>
        </div>
        <Button asChild variant="outline" className="min-h-11 rounded-sm">
          <a href="/#plans">Xem các gói ăn</a>
        </Button>
      </div>

      {query.isPending ? (
        <p role="status" className="mt-4 text-sm text-muted-foreground">
          Đang tải danh sách gói ăn…
        </p>
      ) : query.isError ? (
        <div className="mt-4 space-y-3">
          <Alert variant="destructive">
            <AlertDescription>Không thể tải danh sách gói ăn. Vui lòng thử lại.</AlertDescription>
          </Alert>
          <Button variant="outline" className="min-h-11" onClick={() => void query.refetch()}>
            Thử lại
          </Button>
        </div>
      ) : query.data.data.length === 0 ? (
        <div className="mt-4 rounded-lg border border-border bg-secondary/30 p-5 text-sm">
          <p className="font-medium">Bạn chưa đăng ký gói ăn nào.</p>
          <p className="mt-1 text-muted-foreground">
            Chọn gói ăn 7 hoặc 30 ngày để lên lịch giao món và nhận quà tặng đi kèm.
          </p>
        </div>
      ) : (
        <ul className="mt-5 grid gap-4 md:grid-cols-2" aria-label="Các gói đã đăng ký">
          {query.data.data.map((sub) => (
            <li
              key={sub.id}
              className="flex flex-col justify-between rounded-lg border border-border bg-background p-4"
            >
              <div className="space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-semibold [overflow-wrap:anywhere]">
                      {sub.plan_name}
                    </h3>
                    <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                      {sub.duration_days} ngày · {sub.meals_per_day} bữa/ngày (
                      {sub.duration_days * sub.meals_per_day} bữa)
                    </p>
                  </div>
                  <SubscriptionPhaseBadge phase={sub.phase} />
                </div>

                <dl className="grid grid-cols-2 gap-2 border-y border-border py-2.5 text-sm">
                  <div>
                    <dt className="text-xs text-muted-foreground">Lịch gói ăn</dt>
                    <dd className="mt-0.5 font-medium tabular-nums">
                      {formatCalendarDate(sub.start_date)} – {formatCalendarDate(sub.end_date)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Tổng tiền · thanh toán</dt>
                    <dd className="mt-0.5 font-medium tabular-nums">
                      {vnd.format(sub.total_amount)} · {sub.payment_method} (
                      {paymentStatusLabel(sub.payment_status)})
                    </dd>
                  </div>
                  {sub.address_detail && (
                    <div className="col-span-2">
                      <dt className="text-xs text-muted-foreground">Địa chỉ nhận hàng</dt>
                      <dd className="mt-0.5 flex items-start gap-1.5 text-xs [overflow-wrap:anywhere]">
                        <MapPin
                          className="mt-0.5 size-3.5 shrink-0 text-muted-foreground"
                          aria-hidden
                        />
                        <span>
                          {sub.recipient_name ? `${sub.recipient_name} · ` : ""}
                          {sub.address_detail}
                        </span>
                      </dd>
                    </div>
                  )}
                  {sub.delivery_time_slot && (
                    <div>
                      <dt className="text-xs text-muted-foreground">Khung giờ giao</dt>
                      <dd className="mt-0.5 font-medium">{sub.delivery_time_slot}</dd>
                    </div>
                  )}
                </dl>

                {sub.meals && sub.meals.length > 0 && (
                  <ul className="space-y-1 border-b border-border pb-3 text-sm">
                    {sub.meals.map((meal) => (
                      <li key={meal.slot_number}>
                        Suất {meal.slot_number}: {meal.name}
                        {meal.pending_swap && (
                          <span className="block text-xs text-muted-foreground">
                            Đang chờ xác nhận đổi sang {meal.pending_swap.replacement_name}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}

                <SubscriptionLifecycleControls
                  subscription={sub}
                  deliveries={sub.deliveries ?? []}
                />

                {sub.phase !== "CANCELLED" && sub.phase !== "ENDED" && sub.status !== "PAUSED" && (
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11"
                    onClick={() => openSwap(sub.id)}
                  >
                    Yêu cầu đổi món
                  </Button>
                )}

                {sub.gifts.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                      <Gift className="size-3.5 text-primary" aria-hidden />
                      Quà tặng đi kèm
                    </p>
                    <ul className="space-y-1 text-xs">
                      {sub.gifts.map((gift) => (
                        <li
                          key={gift.id}
                          className="flex items-center justify-between gap-2 rounded bg-secondary/50 px-2.5 py-1.5"
                        >
                          <span className="[overflow-wrap:anywhere]">{gift.gift_name}</span>
                          <span className="shrink-0 font-semibold tabular-nums">
                            ×{gift.quantity}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {swapSuccess && (
        <Alert variant="success" role="status" className="mt-4">
          <AlertDescription>{swapSuccess}</AlertDescription>
        </Alert>
      )}

      <Dialog
        open={Boolean(swapSubscriptionId)}
        onOpenChange={(open) => {
          if (!open && !swapMutation.isPending) setSwapSubscriptionId(null);
        }}
      >
        <DialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] overflow-y-auto rounded-lg sm:max-w-xl">
          <DialogHeader className="text-left">
            <DialogTitle className="font-display text-xl">Yêu cầu đổi món</DialogTitle>
            <DialogDescription>
              Chọn ngày giao và suất ăn cần đổi. Yêu cầu sẽ được gửi để xác nhận.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            {deliveriesQuery.isPending ? (
              <p role="status" className="text-sm text-muted-foreground">
                Đang tải lịch giao…
              </p>
            ) : deliveriesQuery.isError ? (
              <div className="space-y-2">
                <p role="alert" className="text-sm text-destructive">
                  Không thể tải lịch giao.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11"
                  disabled={deliveriesQuery.isFetching}
                  onClick={() => void deliveriesQuery.refetch()}
                >
                  Thử lại
                </Button>
              </div>
            ) : deliveries.length === 0 ? (
              <p role="status" className="text-sm text-muted-foreground">
                Không có lịch giao sắp tới đủ điều kiện đổi món.
              </p>
            ) : (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="swap-delivery">Ngày giao</Label>
                  <Select
                    value={selectedDeliveryId}
                    onValueChange={(value) => {
                      setSelectedDeliveryId(value);
                      setSelectedSlotNumber("");
                      setReplacementMealId("");
                    }}
                  >
                    <SelectTrigger id="swap-delivery" className="min-h-11 w-full">
                      <SelectValue placeholder="Chọn ngày giao" />
                    </SelectTrigger>
                    <SelectContent>
                      {deliveries.map((delivery) => (
                        <SelectItem key={delivery.id} value={delivery.id} className="min-h-11">
                          {formatCalendarDate(delivery.delivery_date)}
                          {delivery.delivery_time_slot ? ` · ${delivery.delivery_time_slot}` : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="swap-slot">Suất ăn</Label>
                  <Select
                    value={selectedSlotNumber}
                    onValueChange={(value) => {
                      setSelectedSlotNumber(value);
                      setReplacementMealId("");
                    }}
                    disabled={!selectedDelivery || selectedDelivery.meals.length === 0}
                  >
                    <SelectTrigger id="swap-slot" className="min-h-11 w-full">
                      <SelectValue placeholder="Chọn suất ăn" />
                    </SelectTrigger>
                    <SelectContent>
                      {selectedDelivery?.meals.map((meal) => (
                        <SelectItem
                          key={meal.slot_number}
                          value={String(meal.slot_number)}
                          className="min-h-11"
                        >
                          Suất {meal.slot_number} · {meal.name}
                          {meal.pending_swap ? " · Đang chờ xử lý" : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {selectedSlot?.pending_swap ? (
                  <p role="status" className="text-sm text-muted-foreground">
                    Suất này đã có yêu cầu đổi sang {selectedSlot.pending_swap.replacement_name}
                    đang chờ xác nhận.
                  </p>
                ) : (
                  <>
                    <div className="space-y-1.5">
                      <Label htmlFor="swap-meal">Món thay thế</Label>
                      {mealsQuery.isPending ? (
                        <p role="status" className="text-sm text-muted-foreground">
                          Đang tải món ăn…
                        </p>
                      ) : mealsQuery.isError ? (
                        <div className="space-y-2">
                          <p role="alert" className="text-sm text-destructive">
                            Không thể tải món thay thế.
                          </p>
                          <Button
                            type="button"
                            variant="outline"
                            className="min-h-11"
                            disabled={mealsQuery.isFetching}
                            onClick={() => void mealsQuery.refetch()}
                          >
                            Thử lại
                          </Button>
                        </div>
                      ) : (
                        <Select
                          value={replacementMealId}
                          onValueChange={setReplacementMealId}
                          disabled={!selectedSlot || replacementMeals.length === 0}
                        >
                          <SelectTrigger id="swap-meal" className="min-h-11 w-full">
                            <SelectValue placeholder="Chọn món thay thế" />
                          </SelectTrigger>
                          <SelectContent>
                            {replacementMeals.map((meal) => (
                              <SelectItem key={meal.id} value={meal.id} className="min-h-11">
                                {meal.name} · {planNumber.format(meal.calories)} kcal ·{" "}
                                {planNumber.format(meal.protein_g)} g đạm
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                      {!mealsQuery.isPending &&
                        !mealsQuery.isError &&
                        selectedSlot &&
                        replacementMeals.length === 0 && (
                          <p className="text-sm text-muted-foreground">
                            Hiện không có món thay thế khả dụng.
                          </p>
                        )}
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="swap-reason">Lý do (không bắt buộc)</Label>
                      <Textarea
                        id="swap-reason"
                        rows={2}
                        maxLength={500}
                        value={swapReason}
                        onChange={(event) => setSwapReason(event.target.value)}
                      />
                    </div>
                  </>
                )}

                {swapMutation.isError && (
                  <p role="alert" className="text-sm text-destructive">
                    {mealSwapErrorMessage(swapMutation.error)}
                  </p>
                )}
              </>
            )}
          </div>

          <DialogFooter className="gap-2 sm:space-x-0">
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              disabled={swapMutation.isPending}
              onClick={() => setSwapSubscriptionId(null)}
            >
              Đóng
            </Button>
            {deliveries.length > 0 && !selectedSlot?.pending_swap && (
              <Button
                type="button"
                className="min-h-11"
                disabled={
                  deliveriesQuery.isPending ||
                  mealsQuery.isPending ||
                  !selectedDeliveryId ||
                  !selectedSlot ||
                  !selectedSlotNumber ||
                  !replacementMealId ||
                  swapMutation.isPending
                }
                onClick={() => swapMutation.mutate()}
              >
                {swapMutation.isPending ? "Đang gửi…" : "Gửi yêu cầu"}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}