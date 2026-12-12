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

// Project index (plan 0002). Paths are relative to the project and use `/`.
export interface Component {
  name: string;
  file: string;
  exported: boolean;
  props: string[];
}

export interface Route {
  path: string;
  kind: "page" | "layout" | "api";
  file: string;
  methods?: string[];
}

export interface Collection {
  slug: string;
  file: string;
  fields: { name: string; type: string }[];
}

export interface IndexedFile {
  path: string;
  imports: string[];
  exports: string[];
  components: Component[];
  collections: Collection[];
}

export interface IndexSummary {
  files: number;
  routes: number;
  components: number;
  collections: number;
  indexedAt: number; // ms since epoch
}

// Sent by the sidecar as `index.changed` and returned by `index.status`.
export type IndexStatus =
  | { state: "indexing" }
  | { state: "ready"; summary: IndexSummary }
  | { state: "error"; message: string };
