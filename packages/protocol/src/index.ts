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
  global?: boolean; // a Payload global (GlobalConfig), not a collection
}

export interface IndexedFile {
  path: string;
  imports: string[];
  exports: string[];
  components: Component[];
  collections: Collection[];
  fetches: string[]; // "/api/..." literals passed to fetch
  collectionRefs: string[]; // `collection: "slug"` and `findGlobal({ slug })` (Payload local API)
  client: boolean; // starts with "use client"
  named: Record<string, string[]>; // per import specifier the names it takes: "default", "*" for a namespace
  byExport: Record<string, { fetches: string[]; collectionRefs: string[] }>; // data per exported function, when it has any
}

// Structure of a project (plan 0003). Components are referred to by `${file}#${name}`.
export interface StructureRoute extends Route {
  client: boolean;
  layouts: string[]; // layout files that wrap a page, outermost first
  components: string[]; // components imported directly by the page and its layouts
  apis: string[]; // API route paths fetched by the page, its layouts and their components
  collections: string[]; // collection slugs those reach, directly or through the API routes (for API routes: by the route file and its imports)
}

export interface StructureComponent extends Component {
  client: boolean;
  usedIn: string[]; // page route paths
  apis: string[];
  collections: string[];
}

export interface Structure {
  routes: StructureRoute[];
  components: StructureComponent[];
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
