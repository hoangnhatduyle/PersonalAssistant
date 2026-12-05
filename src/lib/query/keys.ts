/** Centralized TanStack Query key factories, one per entity. */

export const courseKeys = {
  all: ["courses"] as const,
  list: (filters?: object) => [...courseKeys.all, "list", filters ?? {}] as const,
  detail: (id: string) => [...courseKeys.all, "detail", id] as const,
};

export const deadlineKeys = {
  all: ["deadlines"] as const,
  list: (filters?: object) => [...deadlineKeys.all, "list", filters ?? {}] as const,
  detail: (id: string) => [...deadlineKeys.all, "detail", id] as const,
};

export const taskKeys = {
  all: ["tasks"] as const,
  list: (filters?: object) => [...taskKeys.all, "list", filters ?? {}] as const,
  detail: (id: string) => [...taskKeys.all, "detail", id] as const,
  activity: () => [...taskKeys.all, "activity"] as const,
};

export const peopleKeys = {
  all: ["people"] as const,
  list: (filters?: object) => [...peopleKeys.all, "list", filters ?? {}] as const,
  detail: (id: string) => [...peopleKeys.all, "detail", id] as const,
};

export const noteKeys = {
  all: ["notes"] as const,
  list: (filters?: object) => [...noteKeys.all, "list", filters ?? {}] as const,
  detail: (id: string) => [...noteKeys.all, "detail", id] as const,
};

export const todoListKeys = {
  all: ["todo-lists"] as const,
  list: (filters?: object) => [...todoListKeys.all, "list", filters ?? {}] as const,
  detail: (id: string) => [...todoListKeys.all, "detail", id] as const,
};

export const checklistItemKeys = {
  all: ["checklist-items"] as const,
  list: (filters?: object) => [...checklistItemKeys.all, "list", filters ?? {}] as const,
  summary: () => [...checklistItemKeys.all, "summary"] as const,
};

export const labelKeys = {
  all: ["labels"] as const,
  list: (filters?: object) => [...labelKeys.all, "list", filters ?? {}] as const,
  detail: (id: string) => [...labelKeys.all, "detail", id] as const,
};

export const attachmentKeys = {
  all: ["task-attachments"] as const,
  list: (filters?: object) => [...attachmentKeys.all, "list", filters ?? {}] as const,
};

export const appointmentKeys = {
  all: ["appointments"] as const,
  list: (filters?: object) => [...appointmentKeys.all, "list", filters ?? {}] as const,
  detail: (id: string) => [...appointmentKeys.all, "detail", id] as const,
};

export const reminderKeys = {
  all: ["reminders"] as const,
  list: (filters?: object) => [...reminderKeys.all, "list", filters ?? {}] as const,
};

export const knowledgeKeys = {
  all: ["knowledge"] as const,
  list: (filters?: object) => [...knowledgeKeys.all, "list", filters ?? {}] as const,
  detail: (id: string) => [...knowledgeKeys.all, "detail", id] as const,
  content: (id: string) => [...knowledgeKeys.all, "content", id] as const,
  graph: (includeSimilar: boolean) => [...knowledgeKeys.all, "graph", includeSimilar] as const,
};

export const settingsKeys = {
  all: ["settings"] as const,
};

export const personalizationSuggestionKeys = {
  all: ["personalization-suggestions"] as const,
  list: (filters?: object) => [...personalizationSuggestionKeys.all, "list", filters ?? {}] as const,
};

export const mailKeys = {
  all: ["mail"] as const,
  accounts: () => [...mailKeys.all, "accounts"] as const,
  messages: (provider: string) => [...mailKeys.all, "messages", provider] as const,
  messageDetail: (provider: string, id: string) => [...mailKeys.all, "messageDetail", provider, id] as const,
  // Stored email-triage results (GET /api/mail/triage). `scope`: open items only, or all non-expired (mail-card badges).
  triage: (scope?: "open" | "all") => [...mailKeys.all, "triage", ...(scope ? [scope] : [])] as const,
};

export const aboutKeys = {
  all: ["about"] as const,
  entries: () => [...aboutKeys.all, "entries"] as const,
  followUps: () => [...aboutKeys.all, "followups"] as const,
};

export const libraryKeys = {
  all: ["library"] as const,
  posts: (filters?: object) => [...libraryKeys.all, "posts", filters ?? {}] as const,
  post: (id: string) => [...libraryKeys.all, "post", id] as const,
  tags: () => [...libraryKeys.all, "tags"] as const,
  employers: (filters?: object) => [...libraryKeys.all, "employers", filters ?? {}] as const,
  employer: (id: string) => [...libraryKeys.all, "employer", id] as const,
  applications: (filters?: object) => [...libraryKeys.all, "applications", filters ?? {}] as const,
  /** Prefix matching every applications list (the pipeline board's optimistic update patches all of them). */
  applicationsAll: () => [...libraryKeys.all, "applications"] as const,
  interviews: (applicationId: string) => [...libraryKeys.all, "interviews", applicationId] as const,
  timeline: (applicationId: string) => [...libraryKeys.all, "timeline", applicationId] as const,
  recommenders: () => [...libraryKeys.all, "recommenders"] as const,
};
