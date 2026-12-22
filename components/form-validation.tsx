"use client";

import { useEffect } from "react";
import {
  clearFieldError,
  isFormField,
  validateForm,
} from "@/lib/form-validation";

// One delegated listener also covers forms mounted later, including dialogs.
export function FormValidation() {
  useEffect(() => {
    const invalid = (event: Event) => {
      const field = event.target;
      if (!isFormField(field)) return;
      // Native required validation fires before the submit listener.
      if (field.validity.valueMissing && field.dataset.requiredMessage) {
        field.setCustomValidity(field.dataset.requiredMessage);
        field.dataset.fieldError = "custom";
      }
      field.dataset.fieldError ||= "native";
      field.setAttribute("aria-invalid", "true");
    };
    const edit = (event: Event) => {
      const field = event.target;
      if (!isFormField(field)) return;
      clearFieldError(field);
      if (field.form)
        for (const dependent of Array.from(field.form.elements)) {
          if (
            isFormField(dependent) &&
            (dependent.dataset.matchField === field.name ||
              dependent.dataset.revalidateWith?.split(",").includes(field.name) ||
              dependent.dataset.requiredWith?.split(",").includes(field.name))
          )
            clearFieldError(dependent);
        }
    };
    const submit = (event: Event) => {
      const form = event.target;
      if (!(form instanceof HTMLFormElement) || form.noValidate) return;
      const submitter = (event as SubmitEvent).submitter;
      if (
        (submitter instanceof HTMLButtonElement ||
          submitter instanceof HTMLInputElement) &&
        submitter.formNoValidate
      )
        return;
      if (!validateForm(form)) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    };
    document.addEventListener("invalid", invalid, true);
    document.addEventListener("input", edit, true);
    document.addEventListener("change", edit, true);
    document.addEventListener("submit", submit, true);
    return () => {
      document.removeEventListener("invalid", invalid, true);
      document.removeEventListener("input", edit, true);
      document.removeEventListener("change", edit, true);
      document.removeEventListener("submit", submit, true);
    };
  }, []);
  return null;
}
