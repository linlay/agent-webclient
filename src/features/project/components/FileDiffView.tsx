import React, { useCallback, useMemo } from "react";
import { t } from "@/shared/i18n";
import { MultiFileDiff } from "@pierre/diffs/react";
import type { FileContents } from "@pierre/diffs";
import {
  canUseDesktopFileSystemBridge,
  openDesktopPath,
} from "@/shared/data/desktop/desktopFileSystem";
import { useOptionalAppContext } from "@/app/state/AppContext";
import { parentDirectory } from "@/features/project/lib/filePathDirectory";
import { UiButton } from "@/shared/ui/UiButton";
import { MaterialIcon } from "@/shared/ui/MaterialIcon";

const FILE_DIFF_EMPTY_CLASS_NAME =
  "right-sidebar-file-diff-empty tw:flex tw:min-h-10 tw:items-center tw:justify-center tw:gap-2 tw:p-2.5 tw:text-xs tw:text-ink-muted";
const FILE_DIFF_PATH_ROW_CLASS_NAME =
  "right-sidebar-file-diff-path-row tw:flex tw:items-center tw:gap-1 tw:px-[10px] tw:pb-[6px]";
const FILE_DIFF_PATH_TEXT_CLASS_NAME =
  "tw:min-w-0 tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap tw:text-xs tw:text-ink-muted tw:font-medium";
const FILE_DIFF_PATH_CLICKABLE_CLASS_NAME =
  "tw:hover:underline tw:cursor-pointer";
// 库的滚动条在 shadow root 里，默认透明、hover 才显色，与全局 overlay 拇指不一致。
const FILE_DIFF_SCROLLBAR_CSS = `
[data-code]::-webkit-scrollbar {
  height: var(--app-scrollbar-size, 6px);
}
[data-code]::-webkit-scrollbar-track {
  background: transparent;
}
[data-code]::-webkit-scrollbar-thumb {
  background-color: var(--app-scrollbar-thumb, rgba(148, 163, 184, 0.45));
  background-clip: border-box;
  border: 0;
  border-radius: 999px;
}
[data-code]::-webkit-scrollbar-thumb:hover {
  background-color: rgba(148, 163, 184, 0.7);
}
`;

export const FileDiffView: React.FC<{
  filePath: string;
  original: string;
  current: string;
}> = ({ filePath, original, current }) => {
  const appContext = useOptionalAppContext();
  const canOpen = canUseDesktopFileSystemBridge();
  const dirPath = useMemo(() => parentDirectory(filePath), [filePath]);

  const appendDebug = useCallback(
    (line: string) => {
      appContext?.dispatch({ type: "APPEND_DEBUG", line });
    },
    [appContext],
  );

  const handleClickFilePath = useCallback(() => {
    void openDesktopPath(filePath)
      .then((opened) => {
        if (!opened) {
          appendDebug(
            `[file diff] ${t("rightSidebar.overview.fileChanges.openFileUnavailable")}: ${filePath}`,
          );
        }
      })
      .catch((error) => {
        appendDebug(`[file diff open error] ${(error as Error).message}`);
      });
  }, [appendDebug, filePath]);

  const handleOpenFolder = useCallback(() => {
    void openDesktopPath(dirPath)
      .then((opened) => {
        if (!opened) {
          appendDebug(
            `[file diff] ${t("rightSidebar.overview.fileChanges.openFolderUnavailable")}: ${dirPath}`,
          );
        }
      })
      .catch((error) => {
        appendDebug(
          `[file diff open folder error] ${(error as Error).message}`,
        );
      });
  }, [appendDebug, dirPath]);

  const oldFile: FileContents = {
    name: filePath,
    contents: original,
  };
  const newFile: FileContents = {
    name: filePath,
    contents: current,
  };

  if (!original && !current) {
    return (
      <div className={FILE_DIFF_EMPTY_CLASS_NAME}>
        {t("rightSidebar.overview.fileChanges.diffEmpty")}
      </div>
    );
  }

  return (
    <>
      <div className={FILE_DIFF_PATH_ROW_CLASS_NAME}>
        <span
          className={
            canOpen
              ? `${FILE_DIFF_PATH_TEXT_CLASS_NAME} ${FILE_DIFF_PATH_CLICKABLE_CLASS_NAME}`
              : FILE_DIFF_PATH_TEXT_CLASS_NAME
          }
          onClick={canOpen ? handleClickFilePath : undefined}
          title={
            canOpen
              ? t("rightSidebar.overview.fileChanges.openFile")
              : undefined
          }
        >
          {filePath}
        </span>
        {canOpen && dirPath && (
          <UiButton
            className="right-sidebar-file-diff-open-folder ui-icon-hover-20"
            size="mini"
            variant="ghost"
            iconOnly
            onClick={handleOpenFolder}
            aria-label={t("rightSidebar.overview.fileChanges.openFolder")}
            title={t("rightSidebar.overview.fileChanges.openFolder")}
          >
            <MaterialIcon name="folder_open" />
          </UiButton>
        )}
      </div>
      <MultiFileDiff
        oldFile={oldFile}
        newFile={newFile}
        options={{
          diffStyle: "unified",
          disableFileHeader: true,
          unsafeCSS: FILE_DIFF_SCROLLBAR_CSS,
        }}
        style={
          {
            "--diffs-gap-fallback": 0,
            "--diffs-font-size": "12px",
          } as any
        }
      />
    </>
  );
};
