import type { Project } from "@rigora/protocol";
import { Button, Panel, PanelSkeleton, PanelState, Sidebar, TopBar, type NavItem } from "@rigora/ui";
import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useState } from "react";
import { addRecent, loadRecent } from "./recent.ts";
import { call } from "./sidecar.ts";

type State =
  | { status: "none" }
  | { status: "loading"; path: string }
  | { status: "ready"; project: Project }
  | { status: "error"; path: string; message: string };

const nav: NavItem[] = [
  {
    id: "issues",
    label: "Issues",
    icon: (
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M10 3.2 17.4 16H2.6z" />
        <path d="M10 8v3.4M10 13.6v.1" />
      </svg>
    ),
  },
];

const stack = (p: Project) => (p.framework === "nextjs" ? "Next.js" : "Onbekend framework") + (p.payload ? " · Payload" : "");

export function App() {
  const [recent, setRecent] = useState(loadRecent);
  const [state, setState] = useState<State>({ status: "none" });
  const [user, setUser] = useState<string>();

  async function openProject(path: string) {
    setState({ status: "loading", path });
    try {
      const project = await call<Project>("project.open", { path });
      setRecent((list) => addRecent(list, { path: project.path, name: project.name }));
      setState({ status: "ready", project });
    } catch (error) {
      setState({ status: "error", path, message: (error as Error).message });
    }
  }

  async function pickFolder() {
    const path = await open({ directory: true, title: "Project openen" });
    if (typeof path === "string") await openProject(path);
  }

  useEffect(() => {
    if (recent[0]) openProject(recent[0].path);
    call<{ name?: string }>("user.get").then((u) => setUser(u.name), () => {});
  }, []);

  const project = state.status === "ready" ? state.project : undefined;

  return (
    <div className="flex h-full gap-4 p-3">
      <Sidebar
        project={project && { name: project.name, detail: stack(project) }}
        recent={recent.filter((r) => r.path !== project?.path)}
        onOpenProject={pickFolder}
        onSwitchProject={openProject}
        nav={nav}
        active="issues"
        onNavigate={() => {}}
        user={user}
      />
      <main className="flex min-w-0 flex-1 flex-col gap-4 pr-2 pb-2">
        <TopBar crumbs={project ? [project.name, "Issues"] : ["Issues"]} />
        <Panel title="Issues">
          {state.status === "none" && (
            <PanelState title="Nog geen project geopend" text="Open de map van je web-app om te beginnen.">
              <Button variant="primary" onPress={pickFolder}>
                Project openen
              </Button>
            </PanelState>
          )}
          {state.status === "loading" && <PanelSkeleton />}
          {state.status === "error" && (
            <PanelState error title="Project kon niet worden geopend" text={state.message}>
              <Button onPress={() => openProject(state.path)}>Opnieuw</Button>
              <Button variant="primary" onPress={pickFolder}>
                Andere map kiezen
              </Button>
            </PanelState>
          )}
          {state.status === "ready" && <PanelState title="Nog geen issues" text={`Na de eerste controle staan hier de problemen van ${state.project.name}.`} />}
        </Panel>
      </main>
    </div>
  );
}
