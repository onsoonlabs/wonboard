import { useState } from "react";
import type { DocumentStyles, Locale } from "@wonboard/document";
import { translator } from "@wonboard/locales";

function StyleInput({ label, value, lineHeight = false, locale, change }: {
  label: string; value?: number; lineHeight?: boolean; locale: Locale; change(value?: number): void;
}) {
  const t = translator(locale);
  // 한 자리씩 쓰는 동안에는 범위 밖의 중간값을 입력칸에만 둔다.
  const [editing, setEditing] = useState<string>();
  return <div className="post-style-row">
    <label>{label}
      <input type="number" min={lineHeight ? 1 : 12} max={lineHeight ? 3 : 96} step={lineHeight ? "any" : 1}
        inputMode={lineHeight ? "decimal" : "numeric"} placeholder={t("default")} value={editing ?? value ?? ""}
        onChange={event => {
          const input = event.currentTarget;
          setEditing(input.value);
          if (input.validity.valid && input.value !== "") change(input.valueAsNumber);
        }}
        onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }}
        onBlur={() => setEditing(undefined)} />
    </label>
    <button type="button" aria-label={t("resetPostStyle", { label })} disabled={value === undefined}
      onClick={() => change()}>{t("default")}</button>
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
