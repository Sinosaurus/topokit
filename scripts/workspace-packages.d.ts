export interface WorkspacePackageInfo {
  name: string;
  dir: string;
  entry: string;
  private: boolean;
  dom: boolean;
  hasSpecImport: boolean;
  workspaceDeps: string[];
}

export const ROOT_DIR: string;
export const PACKAGE_SCOPE: string;

export function listLibraryPackages(): WorkspacePackageInfo[];
export function listPublishablePackages(): WorkspacePackageInfo[];
export function sourceAliases(options?: { includePrivate?: boolean; includeDom?: boolean }): Record<string, string>;
export function replImportMap(): Record<string, string>;
