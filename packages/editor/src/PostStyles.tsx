import type { DocumentStyles, Locale } from "@wonboard/document";
import { translator } from "@wonboard/locales";
import { NumberInput } from "./NumberInput";

function StyleInput({ label, value, lineHeight = false, locale, change }: {
  label: string; value?: number; lineHeight?: boolean; locale: Locale; change(value?: number): void;
}) {
  const t = translator(locale);
  return <div className="post-style-row">
    <NumberInput label={label} value={value} min={lineHeight ? 1 : 12} max={lineHeight ? 3 : 96}
      step={lineHeight ? "any" : 1} error={t(lineHeight ? "postSpacingError" : "postSizeError")}
      change={next => { if (next !== value) change(next); }}
      reset={{ label: t("resetPostStyle", { label }), text: t("default"), run: () => change() }} />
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
