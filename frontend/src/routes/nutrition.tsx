import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, LoaderCircle } from "lucide-react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { CustomerAccess } from "@/components/customer-access";
import { MenuMealCard } from "@/components/menu-meal-card";
import { StoreHeader } from "@/components/store-header";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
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
import type { Meal } from "@/lib/catalog-api";
import { nutritionApi, type NutritionProfile } from "@/lib/nutrition-api";

export const Route = createFileRoute("/nutrition")({ ssr: false, component: NutritionPage });

const defaults: NutritionProfile = {
  gender: "FEMALE",
  age: 30,
  height_cm: 165,
  weight_kg: 65,
  allergy_preferences: [],
  activity_level: "MODERATE",
  goal: "MAINTENANCE",
};
const groupLabels: Record<string, string> = {
  SINGLE: "Món lẻ",
  COMBO_7_DAYS: "Combo 7 ngày",
  TOPPING: "Món ăn kèm",
  OTHER: "Món khác",
};
const nutritionNumber = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 });

function NutritionPage() {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ["nutrition-profile"],
    queryFn: ({ signal }) => nutritionApi.getProfile(signal),
    retry: false,
  });
  const [form, setForm] = useState<NutritionProfile>(defaults);
  const [allergyInput, setAllergyInput] = useState("");
  const [formError, setFormError] = useState("");
  const [selectedMeals, setSelectedMeals] = useState<Map<string, Meal>>(() => new Map());
  useEffect(() => {
    if (query.data?.data) {
      setForm(query.data.data.profile);
      setAllergyInput(query.data.data.profile.allergy_preferences.join(", "));
    }
  }, [query.data]);
  const save = useMutation({
    mutationFn: nutritionApi.saveProfile,
    onSuccess: async (result) => {
      await client.setQueryData(["nutrition-profile"], result);
      setFormError("");
    },
    onError: (error) =>
      setFormError("Không thể lưu hồ sơ dinh dưỡng. Vui lòng kiểm tra thông tin và thử lại."),
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError("");
    save.mutate({ ...form, allergy_preferences: allergyInput.split(",").map((item) => item.trim()).filter(Boolean) });
  }
  function update<K extends keyof NutritionProfile>(key: K, value: NutritionProfile[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  const nutrition = query.data?.data;
  const recommendations = nutrition?.recommendations ?? {};
  const selectedTotals = [...selectedMeals.values()].reduce(
    (total, meal) => ({
      calories: total.calories + meal.calories,
      protein_g: total.protein_g + meal.protein_g,
      carbs_g: total.carbs_g + meal.carbs_g,
      fat_g: total.fat_g + meal.fat_g,
    }),
    { calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0 },
  );
  const targets = nutrition
    ? [
        {
          label: "Năng lượng",
          value: nutrition.targets.target_calories,
          selected: selectedTotals.calories,
          unit: "kcal",
        },
        {
          label: "Đạm",
          value: nutrition.targets.macros.protein_g,
          selected: selectedTotals.protein_g,
          unit: "g",
        },
        {
          label: "Tinh bột",
          value: nutrition.targets.macros.carbs_g,
          selected: selectedTotals.carbs_g,
          unit: "g",
        },
        {
          label: "Chất béo",
          value: nutrition.targets.macros.fat_g,
          selected: selectedTotals.fat_g,
          unit: "g",
        },
      ]
    : [];
  function toggleMeal(meal: Meal) {
    setSelectedMeals((current) => {
      const next = new Map(current);
      if (next.has(meal.id)) next.delete(meal.id);
      else next.set(meal.id, meal);
      return next;
    });
  }

  return (
    <CustomerAccess>
      <div className="min-h-screen bg-background text-foreground">
        <StoreHeader />
        <main className="mx-auto max-w-[1280px] px-5 pb-16 pt-8 sm:px-8 sm:pt-12 lg:px-12">
          <Link
            to="/"
            className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="size-4" /> Quay lại thực đơn
          </Link>
          <header className="mt-6 max-w-2xl">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-primary">
              Dinh dưỡng cá nhân
            </p>
            <h1 className="mt-2 font-display text-3xl font-bold sm:text-4xl">
              Chỉ tiêu phù hợp với bạn
            </h1>
            <p className="mt-3 text-muted-foreground">
              Nhập thông tin để ước tính chỉ tiêu dinh dưỡng mỗi ngày và tìm món ăn phù hợp trong
              thực đơn.
            </p>
          </header>

          <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:items-start">
            <form
              onSubmit={submit}
              className="space-y-5 rounded-lg border border-border bg-card p-5 sm:p-6"
            >
              <h2 className="font-display text-xl font-semibold">Thông tin của bạn</h2>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Giới tính" id="gender">
                  <Select
                    value={form.gender}
                    onValueChange={(v) => update("gender", v as NutritionProfile["gender"])}
                  >
                    <SelectTrigger id="gender" className="min-h-11">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="FEMALE">Nữ</SelectItem>
                      <SelectItem value="MALE">Nam</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Tuổi (năm)" id="age">
                  <Input
                    id="age"
                    required
                    className="min-h-11"
                    type="number"
                    min="18"
                    max="100"
                    step="1"
                    value={form.age}
                    onChange={(e) => update("age", Number(e.target.value))}
                  />
                </Field>
                <Field label="Chiều cao (cm)" id="height">
                  <Input
                    id="height"
                    required
                    className="min-h-11"
                    type="number"
                    min="130"
                    max="230"
                    step="0.1"
                    value={form.height_cm}
                    onChange={(e) => update("height_cm", Number(e.target.value))}
                  />
                </Field>
                <Field label="Cân nặng (kg)" id="weight">
                  <Input
                    id="weight"
                    required
                    className="min-h-11"
                    type="number"
                    min="35"
                    max="300"
                    step="0.1"
                    value={form.weight_kg}
                    onChange={(e) => update("weight_kg", Number(e.target.value))}
                  />
                </Field>
              </div>
              <Field label="Mức độ vận động" id="activity-level">
                <Select
                  value={form.activity_level}
                  onValueChange={(v) =>
                    update("activity_level", v as NutritionProfile["activity_level"])
                  }
                >
                  <SelectTrigger id="activity-level" className="min-h-11">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="SEDENTARY">Ít vận động</SelectItem>
                    <SelectItem value="LIGHT">Vận động nhẹ</SelectItem>
                    <SelectItem value="MODERATE">Vận động vừa</SelectItem>
                    <SelectItem value="ACTIVE">Năng động</SelectItem>
                    <SelectItem value="VERY_ACTIVE">Rất năng động</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Mục tiêu" id="goal">
                <Select
                  value={form.goal}
                  onValueChange={(v) => update("goal", v as NutritionProfile["goal"])}
                >
                  <SelectTrigger id="goal" className="min-h-11">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="FAT_LOSS">Giảm mỡ</SelectItem>
                    <SelectItem value="MAINTENANCE">Duy trì cân nặng</SelectItem>
                    <SelectItem value="MUSCLE_GAIN">Tăng cơ</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Dị ứng hoặc nguyên liệu cần tránh" id="allergies">
                <Input
                  id="allergies"
                  className="min-h-11"
                  value={allergyInput}
                  placeholder="Ví dụ: đậu phộng, tôm"
                  onChange={(event) => setAllergyInput(event.target.value)}
                  aria-describedby="allergies-help"
                />
                <p id="allergies-help" className="text-xs text-muted-foreground">
                  Phân tách bằng dấu phẩy; món có thông tin trùng sẽ bị loại khỏi gợi ý.
                </p>
              </Field>
              {formError && (
                <p className="text-sm text-destructive" role="alert">
                  {formError}
                </p>
              )}
              <Button
                type="submit"
                disabled={save.isPending || query.isPending || query.isError}
                className="min-h-11 w-full"
              >
                {save.isPending && <LoaderCircle className="mr-2 size-4 animate-spin" />}
                {nutrition ? "Cập nhật chỉ tiêu" : "Tạo kế hoạch dinh dưỡng"}
              </Button>
              {query.isError && (
                <div className="space-y-2">
                  <p className="text-sm text-destructive" role="alert">
                    Không thể tải hồ sơ dinh dưỡng.
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11 w-full"
                    disabled={query.isFetching}
                    onClick={() => void query.refetch()}
                  >
                    Thử tải lại
                  </Button>
                </div>
              )}
            </form>

            <section className="space-y-6">
              {query.isPending ? (
                <p role="status" className="py-8 text-muted-foreground">
                  Đang tải hồ sơ dinh dưỡng…
                </p>
              ) : query.isError ? (
                <p className="rounded-lg border border-border p-5 text-sm text-muted-foreground">
                  Tải lại hồ sơ để xem chỉ tiêu và món ăn được gợi ý.
                </p>
              ) : nutrition ? (
                <>
                  <div>
                    <h2 className="font-display text-xl font-semibold">Chỉ tiêu mỗi ngày</h2>
                    <p className="mt-1 text-sm text-muted-foreground">
                      Ước tính từ hồ sơ của bạn theo công thức Mifflin–St Jeor.
                    </p>
                    <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                      {targets.map((target) => (
                        <Target key={target.label} {...target} />
                      ))}
                    </div>
                    <p className="mt-3 text-sm text-muted-foreground">
                      Đã đánh dấu {selectedMeals.size} món gợi ý để so sánh hôm nay. Lựa chọn chỉ
                      được lưu trong phiên này.
                    </p>
                    <p className="mt-3 text-xs text-muted-foreground">
                      BMR {nutrition.targets.bmr.toLocaleString("vi-VN")} kcal · TDEE{" "}
                      {nutrition.targets.tdee.toLocaleString("vi-VN")} kcal
                    </p>
                    <Button asChild className="mt-4 min-h-11">
                      <Link to="/plans">
                        Xem gói ăn theo lịch phù hợp chỉ tiêu <span aria-hidden>→</span>
                      </Link>
                    </Button>
                  </div>
                  <div>
                    <h2 className="font-display text-xl font-semibold">Món ăn phù hợp mục tiêu</h2>
                    <p className="mt-1 text-sm text-muted-foreground">
                      Gợi ý được xếp theo độ lệch so với một phần ba chỉ tiêu mỗi ngày. Chỉ tiêu
                      theo dõi dựa trên suất tiêu chuẩn; phần gram tùy chỉnh dùng khi thêm món vào
                      giỏ.
                    </p>
                    {Object.keys(recommendations).length === 0 ? (
                      <p className="mt-4 rounded-lg border border-border p-5 text-sm text-muted-foreground">
                        Hiện chưa có món phù hợp để gợi ý. Vui lòng quay lại sau.
                      </p>
                    ) : (
                      Object.entries(recommendations).map(([type, meals]) => (
                        <div key={type} className="mt-6">
                          <h3 className="mb-3 text-base font-semibold">
                            {groupLabels[type] ?? type}
                          </h3>
                          <div className="grid gap-4 sm:grid-cols-2">
                            {meals.map((meal) => (
                              <div key={meal.id} className="space-y-2">
                                {meal.nutrition_match && (
                                  <Badge variant={meal.nutrition_match === "GOOD_MATCH" ? "success" : "warning"}>
                                    {meal.nutrition_match === "GOOD_MATCH" ? "Macro khớp tốt" : "Macro khớp một phần"}
                                  </Badge>
                                )}
                                <MenuMealCard
                                  meal={meal}
                                  customizePortion
                                  language="vi"
                                  recommendationScore={meal.recommendation_score}
                                  selectedForTargets={selectedMeals.has(meal.id)}
                                  onToggleTarget={() => toggleMeal(meal)}
                                />
                              </div>
                            ))}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </>
              ) : (
                <div className="rounded-lg border border-dashed border-border p-6 text-sm text-muted-foreground">
                  Nhập thông tin và lưu để xem chỉ tiêu ước tính cùng các món ăn được gợi ý.
                </div>
              )}
            </section>
          </div>
        </main>
      </div>
    </CustomerAccess>
  );
}

function Field({ label, id, children }: { label: string; id: string; children: ReactNode }) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}
function Target({
  label,
  value,
  selected,
  unit,
}: {
  label: string;
  value: number;
  selected: number;
  unit: string;
}) {
  const remaining = value - selected;
  return (
    <div className="space-y-2 border-b border-border pb-3 last:border-0 sm:rounded-lg sm:border sm:bg-card sm:p-4">
      <p className="text-sm font-medium">{label}</p>
      <p className="font-display text-xl font-bold tabular-nums">
        {nutritionNumber.format(value)}{" "}
        <span className="text-sm font-sans font-medium">{unit}</span>
      </p>
      <Progress
        value={value > 0 ? Math.min(100, (selected / value) * 100) : 0}
        aria-label={`${label}: ${nutritionNumber.format(selected)} ${unit} đã chọn trên ${nutritionNumber.format(value)} ${unit}`}
      />
      <p className="text-xs tabular-nums text-muted-foreground">
        Đã chọn {nutritionNumber.format(selected)} {unit} ·{" "}
        {remaining > 0
          ? `Còn thiếu ${nutritionNumber.format(remaining)} ${unit}`
          : remaining < 0
            ? `Vượt ${nutritionNumber.format(Math.abs(remaining))} ${unit}`
            : "Đạt chỉ tiêu"}
      </p>
    </div>
  );
}
