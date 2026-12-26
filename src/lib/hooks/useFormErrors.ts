"use client";

import { useEffect, useRef, useState, type FocusEvent, type FormEvent } from "react";
import { BAD_INPUT, type FieldErrors, type FormValues } from "@/lib/validation/forms";

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

function controls(form: HTMLFormElement): Control[] {
  return [...form.elements].filter((el): el is Control => "name" in el && Boolean((el as Control).name) && "validity" in el);
}

function readValues(form: HTMLFormElement): FormValues {
  const values: FormValues = {};
  for (const el of controls(form)) {
    // A number box with letters in it reads as "", which looks like "empty".
    values[el.name] = el.validity.badInput ? BAD_INPUT : el.value;
  }
  return values;
}

/**
 * Friendly inline errors, shown at the right moment:
 *   - on submit: everything that's wrong, with the first field focused;
 *   - moving to the next field: only a field that was filled in wrongly;
 *   - while fixing it: the message goes away as soon as it's right.
 *
 * Fields are matched by `name`. Spread `formProps` on the <form>.
 */
export function useFormErrors(validate: (values: FormValues) => FieldErrors) {
  const formRef = useRef<HTMLFormElement>(null);
  const [errors, setErrors] = useState<FieldErrors>({});

  // Screen readers, and the red border in globals.css.
  useEffect(() => {
    if (!formRef.current) return;
    for (const el of controls(formRef.current)) {
      if (errors[el.name]) el.setAttribute("aria-invalid", "true");
      else el.removeAttribute("aria-invalid");
    }
  }, [errors]);

  /** Call on submit. False means: don't send. */
  const check = (form: HTMLFormElement): boolean => {
    const found = validate(readValues(form));
    setErrors(found);
    const first = controls(form).find((el) => found[el.name]);
    first?.focus();
    first?.scrollIntoView({ block: "center", behavior: "smooth" });
    return Object.keys(found).length === 0;
  };

  const onChange = (e: FormEvent<HTMLFormElement>) => {
    if (!Object.keys(errors).length) return;
    const found = validate(readValues(e.currentTarget));
    // Update or clear what is showing; don't bring up new ones mid-typing.
    setErrors(Object.fromEntries(Object.keys(errors).flatMap((k) => (found[k] ? [[k, found[k]]] : []))));
  };

  const onBlur = (e: FocusEvent<HTMLFormElement>) => {
    const el = e.target as unknown as Control;
    const next = e.relatedTarget as HTMLElement | null;
    // Only when moving on to another field. A message appearing while Save is
    // being pressed would move the button away from under the finger.
    if (!el.name || !next?.matches("input, select, textarea")) return;
    if (!el.value && !el.validity?.badInput) return;
    const message = validate(readValues(e.currentTarget))[el.name];
    if (message) setErrors((prev) => ({ ...prev, [el.name]: message }));
  };

  return { errors, check, formProps: { ref: formRef, noValidate: true, onChange, onBlur } };
}
