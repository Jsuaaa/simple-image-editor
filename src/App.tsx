import { useCallback } from "react";

import { Canvas } from "./components/editor/Canvas";
import { Inspector } from "./components/editor/Inspector";
import { StatusBar } from "./components/editor/StatusBar";
import { Titlebar } from "./components/editor/Titlebar";
import { Toolbar } from "./components/editor/Toolbar";
import { ToolRail } from "./components/editor/ToolRail";
import type { ToolId } from "./components/editor/types";
import { DialogsProvider } from "./state/DialogsContext";
import { EditorProvider, useEditor } from "./state/EditorContext";
import { ThemeProvider } from "./state/ThemeContext";
import { useToolActions } from "./state/ToolActions";

function EditorPro() {
  const { activeTool, setActiveTool, currentImage } = useEditor();
  const actions = useToolActions();

  const handleToolClick = useCallback(
    (id: ToolId) => {
      switch (id) {
        case "resize":
          void actions.resize();
          return;
        case "remove_bg":
          void actions.removeBackground();
          return;
        case "shape":
          void actions.applyShape();
          return;
        case "export":
          void actions.exportImage();
          return;
        case "crop":
        case "move":
        case "text":
        case "brush":
        case "adjust":
          setActiveTool(id);
          return;
      }
    },
    [actions, setActiveTool],
  );

  const handleOpen = useCallback(() => {
    void actions.openImage();
  }, [actions]);

  const handleExport = useCallback(() => {
    void actions.exportImage();
  }, [actions]);

  return (
    <div className="flex h-screen flex-col bg-window-bg font-sans text-text">
      <Titlebar title="simple-image-editor" />
      <Toolbar
        onOpen={handleOpen}
        onExport={handleExport}
        canExport={currentImage !== null}
      />
      <div className="flex flex-1 overflow-hidden">
        <ToolRail activeTool={activeTool} onSelect={handleToolClick} />
        <main className="relative flex flex-1 bg-surface-alt">
          <Canvas onOpen={handleOpen} />
        </main>
        <Inspector />
      </div>
      <StatusBar />
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <EditorProvider>
        <DialogsProvider>
          <EditorPro />
        </DialogsProvider>
      </EditorProvider>
    </ThemeProvider>
  );
}
