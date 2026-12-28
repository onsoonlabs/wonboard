import { useId, useRef, useState, type SyntheticEvent } from "react";
import type { DocumentStyles, Locale } from "@wonboard/document";
import { translator } from "@wonboard/locales";

function StyleInput({ label, value, lineHeight = false, locale, change }: {
  label: string; value?: number; lineHeight?: boolean; locale: Locale; change(value?: number): void;
}) {
  const t = translator(locale);
  const errorId = useId();
  const [editing, setEditing] = useState<string>();
  const [invalid, setInvalid] = useState(false);
  // 숫자 칸의 화살표는 브라우저마다 inputType이 달라 누르는 동안만 바로 적용한다.
  const stepping = useRef(false);

  // Chromium과 WebKit은 '12x'의 x를 input 전에 버려 유효한 12만 남긴다.
  // 뒤에 숫자를 더 쳐도 같은 편집이므로, 칸을 비우거나 확정할 때까지 기억한다.
  const rejected = useRef(false);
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
    else if (valid && input.value !== "" && input.valueAsNumber !== value) change(input.valueAsNumber);
  }

  return <div className="post-style-row">
    <label>{label}
      <input type="number" min={lineHeight ? 1 : 12} max={lineHeight ? 3 : 96} step={lineHeight ? "any" : 1}
        inputMode={lineHeight ? "decimal" : "numeric"} placeholder={t("default")} value={editing ?? value ?? ""}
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
    <button type="button" aria-label={t("resetPostStyle", { label })} disabled={value === undefined && editing === undefined}
      onClick={() => { setInvalid(false); change(); }}>{t("default")}</button>
    {invalid && <p id={errorId} role="alert">{t(lineHeight ? "postSpacingError" : "postSizeError")}</p>}
  </div>;
}

export function PostStyles({ styles, locale, onChange }: {
  styles?: DocumentStyles; locale: Locale; onChange(styles?: DocumentStyles): void;
}) {
  const t = translator(locale);
  function update(group: keyof DocumentStyles, field: "fontSize" | "lineHeight", value?: number) {
    const next = { ...styles };
    const fields: NonNullable<DocumentStyles["body"]> = { ...next[group] };
    if (value === undefined) delete fields[field];
    else fields[field] = value;
    if (Object.keys(fields).length) next[group] = fields;
    else delete next[group];
    onChange(Object.keys(next).length ? next : undefined);
  }
  return <section className="post-styles">
    <h2>{t("postStyles")}</h2>
    <p>{t("postStyleHint")}</p>
    <StyleInput locale={locale} label={t("bodySize")} value={styles?.body?.fontSize}
      change={value => update("body", "fontSize", value)} />
    <StyleInput locale={locale} label={t("bodySpacing")} lineHeight value={styles?.body?.lineHeight}
      change={value => update("body", "lineHeight", value)} />
    {(["heading1", "heading2", "heading3"] as const).map((group, index) =>
      <StyleInput key={group} locale={locale} label={t("headingSize", { level: index + 1 })}
        value={styles?.[group]?.fontSize} change={value => update(group, "fontSize", value)} />)}
  </section>;
}
