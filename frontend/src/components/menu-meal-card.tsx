import { Link } from "@tanstack/react-router";
import { ArrowRight, Check, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ACCESS_TOKEN_KEY } from "@/lib/admin-api";
import type { Meal } from "@/lib/catalog-api";
import { useCartStore } from "@/stores/cart-store";
import { goalLabels, mealAmount, mealMacros, mealPrice } from "./menu/meal-display";
import { getLocalMealImage, MenuMealImage } from "./menu/meal-image";
import { PortionGramsControl } from "./menu/portion-grams-control";

const vietnameseMacroLabels = {
  calories: "Năng lượng",
  protein_g: "Đạm",
  carbs_g: "Tinh bột",
  fat_g: "Chất béo",
} as const;

export function MenuMealCard({
  meal,
  customizePortion = false,
  recommendationScore,
  selectedForTargets = false,
  onToggleTarget,
  language = "en",
}: {
  meal: Meal;
  customizePortion?: boolean;
  recommendationScore?: number;
  selectedForTargets?: boolean;
  onToggleTarget?: () => void;
  language?: "en" | "vi";
}) {
  const [added, setAdded] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [extraGrams, setExtraGrams] = useState(0);
  const [portionValid, setPortionValid] = useState(true);
  const signInLink = useRef<HTMLAnchorElement>(null);
  const addItem = useCartStore((state) => state.addItem);
  const isLoading = useCartStore((state) => state.isLoading);

  useEffect(() => {
    if (!added) return;
    const timer = window.setTimeout(() => setAdded(0), 1300);
    return () => window.clearTimeout(timer);
  }, [added]);

  useEffect(() => {
    if (needsSignIn) signInLink.current?.focus();
  }, [needsSignIn]);

  async function handleQuickAdd() {
    setError(null);
    if (!sessionStorage.getItem(ACCESS_TOKEN_KEY)) {
      setNeedsSignIn(true);
      return;
    }
    const success = await addItem(meal.id, [], extraGrams);
    if (success) {
      setAdded((count) => count + 1);
    } else {
      setError(
        language === "vi"
          ? "Không thể thêm món vào giỏ. Vui lòng thử lại."
          : (useCartStore.getState().error ?? "Could not add this meal."),
      );
    }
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
        {customizePortion && (
          <PortionGramsControl
            value={extraGrams}
            onChange={setExtraGrams}
            disabled={meal.is_available !== true || isLoading}
            onValidityChange={setPortionValid}
            language={language}
          />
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
            {language === "vi" ? "Xem món" : "View meal"}{" "}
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
              disabled={meal.is_available !== true || isLoading || !portionValid}
              onClick={() => void handleQuickAdd()}
              aria-label={`${added ? (language === "vi" ? "Đã thêm" : "Added") : language === "vi" ? "Thêm vào giỏ" : "Add to cart"}: ${meal.name}`}
            >
              {added ? (
                <Check className="size-4" aria-hidden />
              ) : (
                <Plus className="size-4" aria-hidden />
              )}
              {added ? (language === "vi" ? "Đã thêm" : "Added") : language === "vi" ? "Thêm vào giỏ" : "Add to cart"}
            </Button>
          )}
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </div>
    </article>
  );
}
