"use client";

import { useState, type FormEvent } from "react";
import { EntityMultiSelect } from "@/components/library/EntityMultiSelect";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { DatePicker } from "@/components/ui/DatePicker";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";
import { useTasks } from "@/hooks/useTasks";
import {
  ABOUT_CATEGORIES,
  ABOUT_CATEGORY_LABELS,
  ABOUT_DETAILS_MAX_CHARS,
  ABOUT_STATUSES,
  ABOUT_STATUS_LABELS,
  aboutEntryPayloadSchema,
  type AboutCategory,
  type AboutEntryPayload,
  type AboutStatus,
} from "@/lib/about/schemas";
import type { AboutEntry } from "@/lib/about/types";

/** The task API's largest page. */
const TASK_OPTION_LIMIT = 100;

type Props = {
  entry?: AboutEntry;
  /** What a new entry starts as. */
  defaults?: { category: AboutCategory; status: AboutStatus };
  onSubmit: (values: AboutEntryPayload) => Promise<void>;
  onCancel: () => void;
};

export function AboutEntryForm({ entry, defaults = { category: "education", status: "current" }, onSubmit, onCancel }: Props) {
  const [values, setValues] = useState(() => ({
    category: entry?.category ?? defaults.category,
    status: entry?.status ?? defaults.status,
    title: entry?.title ?? "",
    details: entry?.details ?? "",
    startDate: entry?.start_date ?? "",
    endDate: entry?.end_date ?? "",
    gpa: entry?.gpa?.toString() ?? "",
    useInAssistant: entry?.use_in_assistant ?? true,
    taskIds: entry?.tasks.map((task) => task.id) ?? [],
  }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSaving, setIsSaving] = useState(false);
  const tasks = useTasks({ personId: "me", limit: TASK_OPTION_LIMIT });
  const set = <K extends keyof typeof values>(key: K, value: (typeof values)[K]) => setValues((current) => ({ ...current, [key]: value }));

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = aboutEntryPayloadSchema.safeParse({
      category: values.category,
      status: values.status,
      title: values.title,
      details: values.details,
      start_date: values.startDate || null,
      end_date: values.endDate || null,
      gpa: values.category === "education" && values.gpa.trim() !== "" ? Number(values.gpa) : null,
      use_in_assistant: values.useInAssistant,
      task_ids: values.taskIds,
    });
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((issue) => [String(issue.path[0] ?? "form"), issue.message])));
      return;
    }
    setErrors({});
    setIsSaving(true);
    try {
      await onSubmit(parsed.data);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Category" htmlFor="about-category">
          <Select id="about-category" value={values.category} onChange={(event) => set("category", event.target.value as AboutCategory)}>
            {ABOUT_CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {ABOUT_CATEGORY_LABELS[category]}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField label="When" htmlFor="about-status">
          <Select id="about-status" value={values.status} onChange={(event) => set("status", event.target.value as AboutStatus)}>
            {ABOUT_STATUSES.map((status) => (
              <option key={status} value={status}>
                {ABOUT_STATUS_LABELS[status]}
              </option>
            ))}
          </Select>
        </FormField>
      </div>

      <FormField label="Title" htmlFor="about-title" error={errors.title}>
        <Input id="about-title" value={values.title} invalid={Boolean(errors.title)} onChange={(event) => set("title", event.target.value)} />
      </FormField>

      <FormField label="In your own words" htmlFor="about-details" error={errors.details}>
        <Textarea
          id="about-details"
          rows={5}
          maxLength={ABOUT_DETAILS_MAX_CHARS}
          value={values.details}
          invalid={Boolean(errors.details)}
          onChange={(event) => set("details", event.target.value)}
        />
      </FormField>

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Start date" htmlFor="about-start" error={errors.start_date}>
          <DatePicker id="about-start" value={values.startDate} onChange={(value) => set("startDate", value)} />
        </FormField>
        <FormField label={values.status === "planned" ? "Target date" : "End date"} htmlFor="about-end" error={errors.end_date}>
          <DatePicker id="about-end" value={values.endDate} onChange={(value) => set("endDate", value)} />
        </FormField>
      </div>

      {values.category === "education" && (
        <FormField label="GPA (optional)" htmlFor="about-gpa" error={errors.gpa}>
          <Input id="about-gpa" inputMode="decimal" value={values.gpa} invalid={Boolean(errors.gpa)} onChange={(event) => set("gpa", event.target.value)} />
        </FormField>
      )}

      {values.category === "plan" && (
        <EntityMultiSelect
          legend="Linked tasks"
          options={(tasks.data?.rows ?? []).map((task) => ({ id: task.id, label: task.title }))}
          value={values.taskIds}
          onChange={(ids) => set("taskIds", ids)}
          isLoading={tasks.isLoading}
          emptyText="No tasks to link yet"
        />
      )}

      <Checkbox id="about-use" label="Arthur can use this" checked={values.useInAssistant} onChange={(event) => set("useInAssistant", event.target.checked)} />

      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onCancel} disabled={isSaving}>
          Cancel
        </Button>
        <Button type="submit" isLoading={isSaving}>
          Save
        </Button>
      </div>
    </form>
  );
}
