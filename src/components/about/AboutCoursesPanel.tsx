"use client";

import Link from "next/link";
import { Badge } from "@/components/ui/Badge";
import { GlassPanel } from "@/components/ui/GlassPanel";
import { useCourses } from "@/hooks/useCourses";

/** The course API's largest page. */
const COURSE_LIMIT = 100;

/** The user's own classes, read from Courses (the only place they are edited) so nothing is typed twice. */
export function AboutCoursesPanel() {
  const { data, isError } = useCourses({ personId: "me", limit: COURSE_LIMIT });
  const courses = data?.rows ?? [];

  if (isError) return <p role="alert" className="text-sm text-status-urgent">Could not load your classes</p>;
  if (courses.length === 0) return null;

  return (
    <GlassPanel className="flex flex-col gap-2 p-4">
      <p className="font-mono text-xs uppercase tracking-wide text-text-eyebrow">Classes and grades, from Courses</p>
      <ul className="flex flex-col divide-y divide-panel-border">
        {courses.map((course) => (
          <li key={course.id} className="flex items-center justify-between gap-3 py-2">
            <Link href={`/courses/${course.id}`} className="min-w-0 text-sm text-text-primary hover:underline">
              <span className="block truncate">{course.name}</span>
              {(course.code || course.term) && (
                <span className="font-mono text-xs text-text-secondary">{[course.code, course.term].filter(Boolean).join(" · ")}</span>
              )}
            </Link>
            {course.grade ? <Badge tone="ok">{course.grade}</Badge> : <span className="shrink-0 text-xs text-text-secondary">No grade yet</span>}
          </li>
        ))}
      </ul>
    </GlassPanel>
  );
}
