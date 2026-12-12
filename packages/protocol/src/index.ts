// Version of the Rigora API described by this package.
export const version = "0.0.0";

export type Framework = "nextjs" | "unknown";

// A local project folder, as returned by the sidecar's `project.open`.
export interface Project {
  name: string;
  path: string;
  framework: Framework;
  payload: boolean;
  fileCount: number;
}
