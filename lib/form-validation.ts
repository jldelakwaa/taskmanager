export type FormField =
  | HTMLInputElement
  | HTMLSelectElement
  | HTMLTextAreaElement;

export function isFormField(value: unknown): value is FormField {
  return (
    value instanceof HTMLInputElement ||
    value instanceof HTMLSelectElement ||
    value instanceof HTMLTextAreaElement
  );
}

export function namedField(
  form: HTMLFormElement,
  name: string,
): FormField | null {
  const field = form.elements.namedItem(name);
  return isFormField(field) ? field : null;
}

export function clearFieldError(field: FormField) {
  if (!field.hasAttribute("data-field-error")) return;
  if (field.dataset.fieldError === "custom") field.setCustomValidity("");
  delete field.dataset.fieldError;
  field.removeAttribute("aria-invalid");
}

export function reportFieldError(field: FormField | null, message: string) {
  if (!field || !field.willValidate) return false;
  field.dataset.fieldError = "custom";
  field.setCustomValidity(message);
  field.setAttribute("aria-invalid", "true");
  field.scrollIntoView({ block: "center", inline: "nearest" });
  field.focus({ preventScroll: true });
  field.reportValidity();
  return false;
}

// HTML constraints cover required, type, length, pattern and range. Additional
// declarative rules share the same browser popup, with no layout element added.
export function validateForm(form: HTMLFormElement) {
  for (const field of Array.from(form.elements)) {
    if (!isFormField(field) || !field.willValidate) continue;
    if (field.required && !field.value.trim())
      return reportFieldError(
        field,
        field.dataset.requiredMessage || "Complete this required field.",
      );
    const requiredWith = field.dataset.requiredWith?.split(",") || [];
    if (
      !field.value &&
      requiredWith.some((name) => namedField(form, name)?.value)
    )
      return reportFieldError(
        field,
        field.dataset.requiredMessage ||
          "Complete this field for the selected schedule.",
      );
    const match =
      field.dataset.matchField && namedField(form, field.dataset.matchField);
    if (match && field.value !== match.value)
      return reportFieldError(
        field,
        field.dataset.matchMessage || "These values must match.",
      );
    if (!field.validity.valid) {
      field.scrollIntoView({ block: "center", inline: "nearest" });
      field.focus({ preventScroll: true });
      field.reportValidity();
      return false;
    }
  }
  return true;
}
