import { useId, useImperativeHandle, useRef, useState, type Ref, type SyntheticEvent } from "react";

export type NumberInputHandle = { discard(): void };

export function NumberInput({ ref, label, value, min, max, step = 1, error, change, reset }: {
  ref?: Ref<NumberInputHandle>;
  label: string;
  value?: number;
  min: number;
  max: number;
  step?: 1 | "any";
  error: string;
  change(value: number, source: "step" | "typing"): void;
  reset?: { label: string; text: string; run(): void };
}) {
  const errorId = useId();
  const [editing, setEditing] = useState<string>();
  const [invalid, setInvalid] = useState(false);
  // 숫자 칸의 화살표는 브라우저마다 inputType이 달라 누르는 동안만 바로 적용한다.
  const stepping = useRef(false);

  // Chromium과 WebKit은 '12x'의 x를 input 전에 버려 유효한 12만 남긴다.
  // 뒤에 숫자를 더 쳐도 같은 편집이므로, 칸을 비우거나 확정할 때까지 기억한다.
  const rejected = useRef(false);
  useImperativeHandle(ref, () => ({
    discard() {
      rejected.current = false;
      setEditing(undefined);
      setInvalid(false);
    },
  }), []);

  function checkText(text: string, event: SyntheticEvent) {
    if (/[^0-9eE+.,-]/.test(text)) {
      event.preventDefault();
      rejected.current = true;
      setInvalid(false);
    }
  }

  function commit(input: HTMLInputElement) {
    const valid = !rejected.current && input.validity.valid;
    rejected.current = false;
    setEditing(undefined);
    setInvalid(!valid);
    // 'e' 같은 미완성 숫자는 value가 이미 빈 문자열이어도 화면에 남는다.
    if (input.validity.badInput) input.value = "";
    else if (valid && input.value !== "") change(input.valueAsNumber, stepping.current ? "step" : "typing");
  }

  return <>
    <label>{label}
      <input type="number" min={min} max={max} step={step}
        inputMode={step === "any" ? "decimal" : "numeric"} placeholder={reset?.text} value={editing ?? value ?? ""}
        aria-invalid={invalid} aria-describedby={invalid ? errorId : undefined}
        onMouseDown={event => { stepping.current = event.button === 0; }}
        onMouseUp={() => { stepping.current = false; }}
        onKeyDown={event => {
          stepping.current = event.key === "ArrowUp" || event.key === "ArrowDown";
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Enter") event.currentTarget.blur();
          if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) checkText(event.key, event);
        }}
        onKeyUp={() => { stepping.current = false; }}
        onPaste={event => checkText(event.clipboardData.getData("text").trim(), event)}
        onInput={event => {
          const input = event.currentTarget;
          if (stepping.current || (input.value === "" && !input.validity.badInput)) rejected.current = false;
          if (stepping.current) commit(input);
          else {
            setInvalid(false);
            setEditing(input.value);
          }
        }}
        onBlur={event => {
          stepping.current = false;
          if (editing !== undefined || rejected.current) commit(event.currentTarget);
        }} />
    </label>
    {reset && <button type="button" aria-label={reset.label} disabled={value === undefined && editing === undefined}
      onClick={() => { setInvalid(false); reset.run(); }}>{reset.text}</button>}
    {invalid && <p id={errorId} role="alert">{error}</p>}
  </>;
}
