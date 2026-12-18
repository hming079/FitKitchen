import { Link } from "@tanstack/react-router";
import { ArrowRight, Check, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { ACCESS_TOKEN_KEY } from "@/lib/admin-api";
import type { Meal, MealOption } from "@/lib/catalog-api";
import { useCartStore } from "@/stores/cart-store";
import { goalLabels, mealAmount, mealMacros, mealPrice } from "./menu/meal-display";
import { getLocalMealImage, MenuMealImage } from "./menu/meal-image";

const vietnameseMacroLabels = {
  calories: "Năng lượng",
  protein_g: "Đạm",
  carbs_g: "Tinh bột",
  fat_g: "Chất béo",
} as const;

function addToCartErrorMessage(message: string | null, language: "en" | "vi") {
  if (language !== "vi") return message ?? "Could not add this meal.";
  if (message?.startsWith("The server returned an unexpected response.")) {
    const detail = message.match(/\((.*)\)$/)?.[1];
    return detail
      ? `Dữ liệu giỏ hàng không đúng định dạng: ${detail}`
      : "Dữ liệu giỏ hàng không đúng định dạng. Vui lòng tải lại trang.";
  }
  const vietnameseMessages: Record<string, string> = {
    "Sign in to add meals and view your cart.": "Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.",
    "A customer account is required to use the cart.": "Cần đăng nhập bằng tài khoản khách hàng để thêm món vào giỏ.",
    "You do not have access to this area": "Phiên hiện tại không có quyền dùng giỏ hàng. Hãy đăng nhập bằng tài khoản khách hàng.",
    "A valid session is required": "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.",
    "Your session is invalid or expired": "Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.",
    "Could not reach the server. Please try again.": "Không kết nối được máy chủ. Vui lòng thử lại.",
    "One or more selected options are no longer available": "Một tùy chọn vừa chọn không còn khả dụng. Vui lòng tải lại trang.",
    "This meal is no longer available": "Món ăn này hiện không còn khả dụng.",
    "The server returned an unexpected response. Please try again.": "Máy chủ trả về phản hồi không hợp lệ. Vui lòng thử lại.",
  };
  return message ? (vietnameseMessages[message] ?? message) : "Không thể thêm món vào giỏ. Vui lòng thử lại.";
}

export function MenuMealCard({
  meal,
  recommendationScore,
  selectedForTargets = false,
  onToggleTarget,
  language = "en",
}: {
  meal: Meal;
  recommendationScore?: number;
  selectedForTargets?: boolean;
  onToggleTarget?: () => void;
  language?: "en" | "vi";
}) {
  const [added, setAdded] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [customizationOpen, setCustomizationOpen] = useState(false);
  const [selectedOptionIds, setSelectedOptionIds] = useState<Set<string>>(() => new Set());
  const signInLink = useRef<HTMLAnchorElement>(null);
  const addItem = useCartStore((state) => state.addItem);
  const isLoading = useCartStore((state) => state.isLoading);
  const customizationOptions = (meal.customization_options ?? []).filter(
    (option) => option.is_available === true,
  );
  const selectedOptions = customizationOptions.filter((option) => selectedOptionIds.has(option.id));

  function adjustedAmount(key: "price" | "calories" | "protein_g" | "carbs_g" | "fat_g") {
    const adjustmentKey = `${key}_adjustment` as keyof Pick<
      MealOption,
      | "price_adjustment"
      | "calories_adjustment"
      | "protein_g_adjustment"
      | "carbs_g_adjustment"
      | "fat_g_adjustment"
    >;
    return Math.max(
      0,
      meal[key] + selectedOptions.reduce((sum, option) => sum + Number(option[adjustmentKey] ?? 0), 0),
    );
  }

  useEffect(() => {
    if (!added) return;
    const timer = window.setTimeout(() => setAdded(0), 1300);
    return () => window.clearTimeout(timer);
  }, [added]);

  useEffect(() => {
    if (needsSignIn) signInLink.current?.focus();
  }, [needsSignIn]);

  async function addConfiguredMeal(optionIds: string[] = []) {
    setError(null);
    if (!sessionStorage.getItem(ACCESS_TOKEN_KEY)) {
      setNeedsSignIn(true);
      return;
    }
    const success = await addItem(meal.id, optionIds, 0);
    if (success) {
      setAdded((count) => count + 1);
      setCustomizationOpen(false);
      setSelectedOptionIds(new Set());
    } else {
      setError(addToCartErrorMessage(useCartStore.getState().error, language));
    }
  }

  function handleQuickAdd() {
    setError(null);
    if (customizationOptions.length > 0) {
      setCustomizationOpen(true);
      return;
    }
    void addConfiguredMeal();
  }

  return (
    <article className="flex flex-col overflow-hidden rounded-lg border border-border bg-card text-card-foreground">
      <MenuMealImage
        key={meal.image_url}
        url={meal.image_url}
        fallbackUrl={getLocalMealImage(meal.name)}
        name={meal.name}
        lazy
      />
      <div className="flex flex-1 flex-col gap-3 p-4">
        {meal.goal_type && (
          <Badge variant="secondary" className="self-start">
            {language === "vi"
              ? { BULK: "Tăng cơ", CUT: "Giảm mỡ", MAINTAIN: "Duy trì" }[meal.goal_type]
              : goalLabels[meal.goal_type]}
          </Badge>
        )}
        <h3 className="font-display text-lg font-semibold leading-tight [overflow-wrap:anywhere]">
          {meal.name}
        </h3>
        {customizationOptions.length > 0 && (
          <p className="text-xs leading-relaxed text-muted-foreground">
            {language === "vi" ? "Tùy chỉnh thêm: " : "Add-ons: "}
            {customizationOptions.slice(0, 2).map((option) => option.name).join(", ")}
            {customizationOptions.length > 2 &&
              `, +${customizationOptions.length - 2} ${language === "vi" ? "tùy chọn thêm" : "more options"}`}
          </p>
        )}
        <p className="font-semibold tabular-nums">{mealPrice.format(meal.price)}</p>
        <dl className="mt-auto grid grid-cols-4 gap-2 border-t border-border pt-3">
          {mealMacros.map(({ key, label, unit }) => (
            <div key={key}>
              <dt className="text-xs text-muted-foreground">
                {language === "vi" ? vietnameseMacroLabels[key] : label}
              </dt>
              <dd className="text-sm font-medium tabular-nums [overflow-wrap:anywhere]">
                {mealAmount.format(meal[key])} {unit}
              </dd>
            </div>
          ))}
        </dl>
        {recommendationScore !== undefined && (
          <p className="text-sm text-muted-foreground">
            Độ lệch mục tiêu/bữa:{" "}
            <strong className="tabular-nums text-foreground">
              {mealAmount.format(recommendationScore)}
            </strong>{" "}
            <span>(càng thấp càng khớp)</span>
          </p>
        )}
        {onToggleTarget && (
          <Button
            type="button"
            variant={selectedForTargets ? "secondary" : "outline"}
            className="min-h-11"
            aria-pressed={selectedForTargets}
            onClick={onToggleTarget}
          >
            {selectedForTargets ? "Bỏ khỏi mục tiêu hôm nay" : "Chọn vào mục tiêu hôm nay"}
          </Button>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link
            to="/meal/$id"
            params={{ id: meal.id }}
            aria-label={
              language === "vi"
                ? `Xem chi tiết món ${meal.name}`
                : `View meal details for ${meal.name}`
            }
            className="inline-flex min-h-11 items-center gap-2 rounded-md text-sm font-semibold text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            {language === "vi" ? "Chi tiết món" : "View meal"}{" "}
            <ArrowRight className="size-4" aria-hidden />
          </Link>
          {needsSignIn ? (
            <Button asChild size="sm" className="min-h-11 px-3">
              <Link
                ref={signInLink}
                to="/login"
                aria-label={`${language === "vi" ? "Đăng nhập để thêm" : "Sign in to add"}: ${meal.name}`}
              >
                {language === "vi" ? "Đăng nhập để thêm" : "Sign in to add"}
              </Link>
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              className="min-h-11 gap-1.5 px-3"
              disabled={meal.is_available !== true || isLoading}
              onClick={() => void handleQuickAdd()}
              aria-label={`${added ? (language === "vi" ? "Đã thêm" : "Added") : language === "vi" ? "+ Thêm vào giỏ" : "Add to cart"}: ${meal.name}`}
            >
              {added ? (
                <Check className="size-4" aria-hidden />
              ) : (
                <Plus className="size-4" aria-hidden />
              )}
              {added ? (language === "vi" ? "Đã thêm" : "Added") : language === "vi" ? "+ Thêm vào giỏ" : "Add to cart"}
            </Button>
          )}
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </div>
      <Dialog open={customizationOpen} onOpenChange={setCustomizationOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Tùy chỉnh {meal.name}</DialogTitle>
            <DialogDescription>
              Chọn tùy chọn thêm. Giá và dinh dưỡng được cập nhật theo lựa chọn.
            </DialogDescription>
          </DialogHeader>
          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm font-semibold">Tùy chọn thêm</legend>
            {customizationOptions.map((option) => (
              <label
                key={option.id}
                className="flex min-h-12 cursor-pointer items-start gap-3 rounded-md border border-border p-3"
              >
                <Checkbox
                  checked={selectedOptionIds.has(option.id)}
                  onCheckedChange={(checked) =>
                    setSelectedOptionIds((current) => {
                      const next = new Set(current);
                      if (checked === true) next.add(option.id);
                      else next.delete(option.id);
                      return next;
                    })
                  }
                  aria-label={option.name}
                />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{option.name}</span>
                  {option.description && (
                    <span className="block text-sm text-muted-foreground">
                      {option.description}
                    </span>
                  )}
                  <span className="block text-xs text-muted-foreground">
                    {option.price_adjustment >= 0 ? "+" : ""}
                    {mealPrice.format(option.price_adjustment)} · {option.calories_adjustment >= 0 ? "+" : ""}
                    {mealAmount.format(option.calories_adjustment)} kcal
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
          <dl className="grid grid-cols-2 gap-3 rounded-md border border-border p-3 sm:grid-cols-4">
            {mealMacros.map(({ key, unit }) => (
              <div key={key}>
                <dt className="text-xs text-muted-foreground">{vietnameseMacroLabels[key]}</dt>
                <dd className="font-semibold tabular-nums">
                  {mealAmount.format(adjustedAmount(key))} {unit}
                </dd>
              </div>
            ))}
          </dl>
          <p className="text-right font-semibold tabular-nums">
            Tổng giá: {mealPrice.format(adjustedAmount("price"))}
          </p>
          {needsSignIn && (
            <p className="text-sm text-muted-foreground">
              Vui lòng <Link to="/login" className="underline">đăng nhập</Link> để thêm món vào giỏ.
            </p>
          )}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" className="min-h-11" onClick={() => setCustomizationOpen(false)}>
              Hủy
            </Button>
            <Button
              type="button"
              className="min-h-11"
              disabled={isLoading || meal.is_available !== true}
              onClick={() => void addConfiguredMeal(selectedOptions.map((option) => option.id))}
            >
              + Thêm vào giỏ
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </article>
  );
}
