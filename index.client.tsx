import type {
  PluginClientContext,
  PluginSidebarItemProps,
} from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { Kanban } from "./client/board";
function Item({ currentScreen, openScreen }: PluginSidebarItemProps) {
  return (
    <SidebarRow
      icon="Columns3"
      active={currentScreen?.screenId === "board"}
      onPress={() => openScreen({ screenId: "board" })}
    />
  );
}
export default function contribute(client: PluginClientContext) {
  client.addScreen({ id: "board", title: "工作看板", Component: Kanban });
  client.addSidebarHeaderItem({
    id: "kanban",
    title: "工作看板",
    Component: Item,
  });
  client.addWorkspacePanel({
    id: "board",
    title: "工作看板",
    context: "workspace",
    icon: {
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M3 4h5v12H3zm7 0h5v16h-5zm7 0h4v8h-4z" fill="currentColor"/></svg>',
    },
    locations: ["workspace", "explorer"],
    Component: Kanban,
  });
  return () => {};
}
