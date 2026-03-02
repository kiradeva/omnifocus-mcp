/** Serialized representation of an OmniFocus task returned from JXA */
export interface OFTask {
  id: string;
  name: string;
  note: string;
  completed: boolean;
  completionDate: string | null;
  dueDate: string | null;
  deferDate: string | null;
  effectiveDueDate: string | null;
  effectiveDeferDate: string | null;
  flagged: boolean;
  effectiveFlagged: boolean;
  estimatedMinutes: number | null;
  sequential: boolean;
  completedByChildren: boolean;
  inInbox: boolean;
  hasChildren: boolean;
  taskStatus: string;
  projectId: string | null;
  projectName: string | null;
  parentTaskId: string | null;
  tags: OFTagRef[];
  added: string | null;
  modified: string | null;
  repetitionRule: { ruleString: string } | null;
  shouldUseFloatingTimeZone: boolean;
}

/** Serialized representation of an OmniFocus project */
export interface OFProject {
  id: string;
  name: string;
  note: string;
  status: string;
  completed: boolean;
  completionDate: string | null;
  dueDate: string | null;
  deferDate: string | null;
  effectiveDueDate: string | null;
  effectiveDeferDate: string | null;
  flagged: boolean;
  sequential: boolean;
  completedByChildren: boolean;
  containsSingletonActions: boolean;
  defaultSingletonActionHolder: boolean;
  taskCount: number;
  nextTaskId: string | null;
  nextTaskName: string | null;
  parentFolderId: string | null;
  parentFolderName: string | null;
  tags: OFTagRef[];
  added: string | null;
  modified: string | null;
  lastReviewDate: string | null;
  nextReviewDate: string | null;
  shouldUseFloatingTimeZone: boolean;
}

/** Serialized representation of an OmniFocus folder */
export interface OFFolder {
  id: string;
  name: string;
  status: string;
  parentFolderId: string | null;
  parentFolderName: string | null;
  projectCount: number;
  folderCount: number;
  added: string | null;
  modified: string | null;
}

/** Serialized representation of an OmniFocus tag */
export interface OFTag {
  id: string;
  name: string;
  status: string;
  allowsNextAction: boolean;
  parentTagId: string | null;
  parentTagName: string | null;
  childTagCount: number;
  taskCount: number;
  availableTaskCount: number;
  remainingTaskCount: number;
  added: string | null;
  modified: string | null;
}

/** Minimal tag reference (used in task/project tag lists) */
export interface OFTagRef {
  id: string;
  name: string;
}

/** Serialized perspective */
export interface OFPerspective {
  id: string;
  name: string;
  type: "builtin" | "custom";
}

/** Serialized forecast day */
export interface OFForecastDay {
  date: string;
  name: string;
  kind: string;
  badgeCount: number;
  deferredCount: number;
}

/** Standard paginated list result */
export interface OFListResult<T> {
  items: T[];
  totalCount: number;
  hasMore: boolean;
}
