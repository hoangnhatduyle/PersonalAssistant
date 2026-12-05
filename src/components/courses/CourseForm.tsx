"use client";

import { Controller, FormProvider, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { coursePayloadSchema, type CoursePayload } from "@/lib/api/schemas";
import type { CourseRow } from "@/lib/api/entity-types";
import { usePeople } from "@/hooks/usePeople";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Checkbox } from "@/components/ui/Checkbox";
import { ReminderLeadInput } from "@/components/ui/ReminderLeadInput";
import { Button } from "@/components/ui/Button";
import { RecurrencePicker } from "@/components/recurrence/RecurrencePicker";
import { RecurrencePreview } from "@/components/recurrence/RecurrencePreview";
import { Textarea } from "@/components/ui/Textarea";
import { COURSE_GRADES, COURSE_REFLECTION_MAX_CHARS, type CourseGrade } from "@/lib/about/constants";

type Props = {
  course?: CourseRow;
  /** Seeds the first meeting block when creating from a Calendar empty-slot click (src/components/calendar/CreateEventDialog.tsx). Ignored when editing an existing course or when meeting_blocks is already populated. */
  defaultBlock?: { days: number[]; startMinutes: number; endMinutes: number };
  onSubmit: (values: CoursePayload) => Promise<void> | void;
  onCancel?: () => void;
  submitLabel?: string;
};

// coursePayloadSchema's optional text fields are `.min(1).optional()` — an
// omitted key is valid, but a plain uncontrolled input reports an untouched
// field as "" (not undefined), which fails that min(1) check. Normalize "" to
// undefined at submit time so leaving an optional field blank actually omits it.
const emptyToUndefined = (value: string) => (value === "" ? undefined : value);

// A blank grade or reflection means "clear it".
const blankToNull = (value: unknown) => (typeof value === "string" && value.trim() !== "" ? value : null);

// A brand-new course (or one whose meeting_blocks is still empty) starts
// with one blank block so the "01/ACTIVE DAYS" + "02/TIME WINDOW" sections
// are visible immediately, matching the mockup, instead of an empty state
// behind an "Add another time window" click.
const DEFAULT_BLOCK = { days: [] as number[], startMinutes: 9 * 60, endMinutes: 9 * 60 + 50 };

const validateCourse = zodResolver(coursePayloadSchema);

// A course need not meet at set times (online, or no schedule entered): when no
// time window has a day picked, it is saved with no meetings. A day-less window
// beside a filled-in one is still reported, so nothing is dropped by surprise.
const resolveCourse: typeof validateCourse = (values, context, options) => {
  const blocks = values.meeting_blocks ?? [];
  const hasNoDays = blocks.every((block) => block.days.length === 0);
  return validateCourse(hasNoDays ? { ...values, meeting_blocks: [] } : values, context, options);
};

export function CourseForm({ course, defaultBlock, onSubmit, onCancel, submitLabel = "Save" }: Props) {
  const { data: people } = usePeople();
  const form = useForm<CoursePayload>({
    resolver: resolveCourse,
    defaultValues: {
      code: course?.code ?? undefined,
      name: course?.name ?? "",
      term: course?.term ?? undefined,
      meeting_blocks: course?.meeting_blocks && course.meeting_blocks.length > 0 ? course.meeting_blocks : [defaultBlock ?? DEFAULT_BLOCK],
      recurrence_start_date: course?.recurrence_start_date ?? null,
      recurrence_end_date: course?.recurrence_end_date ?? null,
      location: course?.location ?? undefined,
      instructor: course?.instructor ?? undefined,
      reminders_enabled: course?.reminders_enabled ?? true,
      reminder_lead_minutes: course?.reminder_lead_minutes ?? 60,
      person_id: course?.person_id ?? undefined,
      grade: (course?.grade as CourseGrade | null | undefined) ?? null,
      reflection: course?.reflection ?? null,
    },
  });
  const {
    register,
    handleSubmit,
    watch,
    control,
    formState: { errors, isSubmitting },
  } = form;
  const remindersEnabled = watch("reminders_enabled");
  // Grades and reflections are about the account owner's own classes.
  const isOwnCourse = !watch("person_id");

  return (
    <FormProvider {...form}>
      <form onSubmit={handleSubmit(async (values) => onSubmit(values))} className="flex flex-col gap-4" noValidate>
        <FormField label="Name" htmlFor="name" error={errors.name?.message}>
          <Input id="name" invalid={Boolean(errors.name)} {...register("name")} />
        </FormField>

        <FormField label="For" htmlFor="person_id" error={errors.person_id?.message}>
          <Select id="person_id" invalid={Boolean(errors.person_id)} {...register("person_id", { setValueAs: emptyToUndefined })}>
            <option value="">Me</option>
            {(people?.rows ?? []).map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
              </option>
            ))}
          </Select>
        </FormField>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Code" htmlFor="code" error={errors.code?.message}>
            <Input id="code" invalid={Boolean(errors.code)} {...register("code", { setValueAs: emptyToUndefined })} />
          </FormField>
          <FormField label="Term" htmlFor="term" error={errors.term?.message}>
            <Input id="term" invalid={Boolean(errors.term)} {...register("term", { setValueAs: emptyToUndefined })} />
          </FormField>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <RecurrencePicker<CoursePayload> />
          <RecurrencePreview<CoursePayload> />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Location" htmlFor="location" error={errors.location?.message}>
            <Input id="location" invalid={Boolean(errors.location)} {...register("location", { setValueAs: emptyToUndefined })} />
          </FormField>
          <FormField label="Instructor" htmlFor="instructor" error={errors.instructor?.message}>
            <Input
              id="instructor"
              invalid={Boolean(errors.instructor)}
              {...register("instructor", { setValueAs: emptyToUndefined })}
            />
          </FormField>
        </div>

        {isOwnCourse && (
          <div className="grid gap-4 sm:grid-cols-[8rem_1fr]">
            <FormField label="Grade" htmlFor="grade" error={errors.grade?.message}>
              <Select id="grade" invalid={Boolean(errors.grade)} {...register("grade", { setValueAs: blankToNull })}>
                <option value="">None yet</option>
                {COURSE_GRADES.map((grade) => (
                  <option key={grade} value={grade}>
                    {grade}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="How it went" htmlFor="reflection" error={errors.reflection?.message}>
              <Textarea id="reflection" rows={3} maxLength={COURSE_REFLECTION_MAX_CHARS} invalid={Boolean(errors.reflection)} {...register("reflection", { setValueAs: blankToNull })} />
            </FormField>
          </div>
        )}

        <Checkbox label="Reminders enabled" {...register("reminders_enabled")} />

        {remindersEnabled && (
          <FormField label="Reminder lead time" htmlFor="reminder_lead_minutes" error={errors.reminder_lead_minutes?.message}>
            <Controller
              control={control}
              name="reminder_lead_minutes"
              render={({ field }) => (
                <ReminderLeadInput
                  id="reminder_lead_minutes"
                  value={field.value ?? 60}
                  onChange={field.onChange}
                  invalid={Boolean(errors.reminder_lead_minutes)}
                />
              )}
            />
          </FormField>
        )}

        <div className="flex justify-end gap-2">
          {onCancel && (
            <Button type="button" variant="secondary" onClick={onCancel} disabled={isSubmitting}>
              Cancel
            </Button>
          )}
          <Button type="submit" isLoading={isSubmitting}>
            {submitLabel}
          </Button>
        </div>
      </form>
    </FormProvider>
  );
}
