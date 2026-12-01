import { Minus, Plus } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EXTRA_GRAMS_STEP, MAX_EXTRA_GRAMS } from "@/lib/portion-grams";

export function PortionGramsControl({
  value,
  onChange,
  disabled = false,
  onValidityChange,
  language = "en",
}: {
  value: number;
  onChange: (value: number) => void;
  disabled?: boolean;
  onValidityChange?: (valid: boolean) => void;
  language?: "en" | "vi";
}) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const [inputValue, setInputValue] = useState(String(value));
  const [valid, setValid] = useState(true);
  const copy =
    language === "vi"
      ? {
          label: "Khẩu phần thêm (g)",
          decrease: "Giảm khẩu phần thêm",
          increase: "Tăng khẩu phần thêm",
          hint: `Có thể thêm tối đa ${MAX_EXTRA_GRAMS} g, mỗi bước ${EXTRA_GRAMS_STEP} g.`,
          error: `Nhập bội số của ${EXTRA_GRAMS_STEP} từ 0 đến ${MAX_EXTRA_GRAMS} g.`,
        }
      : {
          label: "Extra portion (g)",
          decrease: `Decrease extra portion by ${EXTRA_GRAMS_STEP} grams`,
          increase: `Increase extra portion by ${EXTRA_GRAMS_STEP} grams`,
          hint: `Add up to ${MAX_EXTRA_GRAMS} g in ${EXTRA_GRAMS_STEP} g steps.`,
          error: `Enter a multiple of ${EXTRA_GRAMS_STEP} from 0 to ${MAX_EXTRA_GRAMS} g.`,
        };

  useEffect(() => {
    setInputValue(String(value));
  }, [value]);

  function reportValidity(nextValid: boolean) {
    setValid(nextValid);
    onValidityChange?.(nextValid);
  }

  function handleInput(nextValue: string) {
    setInputValue(nextValue);
    const grams = Number(nextValue);
    const isValid =
      nextValue.trim() !== "" &&
      Number.isInteger(grams) &&
      grams >= 0 &&
      grams <= MAX_EXTRA_GRAMS &&
      grams % EXTRA_GRAMS_STEP === 0;
    reportValidity(isValid);
    if (isValid) onChange(grams);
  }

  function stepBy(amount: number) {
    const nextValue = Math.min(MAX_EXTRA_GRAMS, Math.max(0, value + amount));
    setInputValue(String(nextValue));
    reportValidity(true);
    onChange(nextValue);
  }

  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{copy.label}</Label>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="size-11 shrink-0"
          disabled={disabled || value <= 0}
          aria-label={language === "vi" ? `${copy.decrease} ${EXTRA_GRAMS_STEP} g` : copy.decrease}
          onClick={() => stepBy(-EXTRA_GRAMS_STEP)}
        >
          <Minus aria-hidden />
        </Button>
        <Input
          id={id}
          type="number"
          min={0}
          max={MAX_EXTRA_GRAMS}
          step={EXTRA_GRAMS_STEP}
          value={inputValue}
          disabled={disabled}
          className="h-11 text-center tabular-nums"
          aria-invalid={!valid}
          aria-describedby={valid ? hintId : `${hintId} ${errorId}`}
          onChange={(event) => handleInput(event.target.value)}
        />
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="size-11 shrink-0"
          disabled={disabled || value >= MAX_EXTRA_GRAMS}
          aria-label={language === "vi" ? `${copy.increase} ${EXTRA_GRAMS_STEP} g` : copy.increase}
          onClick={() => stepBy(EXTRA_GRAMS_STEP)}
        >
          <Plus aria-hidden />
        </Button>
      </div>
      <p id={hintId} className="text-sm text-muted-foreground">
        {copy.hint}
      </p>
      {!valid && (
        <p id={errorId} role="alert" className="text-sm text-destructive">
          {copy.error}
        </p>
      )}
    </div>
  );
}
