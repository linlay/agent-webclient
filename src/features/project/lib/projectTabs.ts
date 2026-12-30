export interface ProjectTabCloseResult {
  paths: string[];
  activePath: string;
}

export function openProjectTab(paths: string[], path: string): string[] {
  if (!path || paths.includes(path)) return paths;
  return [...paths, path];
}

export function closeProjectTab(
  paths: string[],
  activePath: string,
  closingPath: string,
): ProjectTabCloseResult {
  const closingIndex = paths.indexOf(closingPath);
  if (closingIndex < 0) return { paths, activePath };

  const nextPaths = paths.filter((path) => path !== closingPath);
  if (activePath !== closingPath) {
    return { paths: nextPaths, activePath };
  }

  return {
    paths: nextPaths,
    activePath: nextPaths[closingIndex] || nextPaths[closingIndex - 1] || "",
  };
}

export function closeProjectTabsToRight(
  paths: string[],
  activePath: string,
  anchorPath: string,
): ProjectTabCloseResult {
  const anchorIndex = paths.indexOf(anchorPath);
  if (anchorIndex < 0 || anchorIndex === paths.length - 1) {
    return { paths, activePath };
  }

  const nextPaths = paths.slice(0, anchorIndex + 1);
  return {
    paths: nextPaths,
    activePath: nextPaths.includes(activePath) ? activePath : anchorPath,
  };
}

export function closeOtherProjectTabs(
  paths: string[],
  activePath: string,
  keepPath: string,
): ProjectTabCloseResult {
  if (!paths.includes(keepPath)) {
    return { paths, activePath };
  }

  return {
    paths: [keepPath],
    activePath: keepPath,
  };
}

export function closeAllProjectTabs(): ProjectTabCloseResult {
  return {
    paths: [],
    activePath: "",
  };
}
